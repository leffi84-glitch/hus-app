-- Hus-appen: databaseoppsett for Supabase.
-- Lim inn hele fila i SQL Editor i Supabase og trykk Run. Kan kjøres flere ganger.
--
-- Modell: én generell tabell "items" der hver rad er én post i en samling
-- (recipes, weeks, shopping, settings, og senere f.eks. calendar, receipts).
-- Alt tilhører en husstand, og bare medlemmer av husstanden ser dataene.

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Hjemme',
  invite_code text not null unique default upper(substr(md5(random()::text), 1, 6)),
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'adult' check (role in ('adult', 'child')),
  display_name text,
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.items (
  household_id uuid not null references public.households(id) on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at bigint not null,          -- millisekunder, satt av klienten (siste endring vinner)
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now(),
  primary key (household_id, collection, id)
);
create index if not exists items_sync_idx on public.items (household_id, server_updated_at);

-- Server-tidspunkt brukes til "hva er nytt siden sist", uavhengig av klokka på telefonen.
create or replace function public.touch_item() returns trigger language plpgsql as $$
begin
  -- En eldre endring (f.eks. fra en telefon som har vært uten nett) skal ikke
  -- overskrive en nyere.
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
  for each row execute function public.touch_item();

-- Hjelpefunksjon for tilgangsregler.
create or replace function public.my_households() returns setof uuid
language sql stable security definer set search_path = public as $$
  select household_id from members where user_id = auth.uid()
$$;

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.items enable row level security;

drop policy if exists "se egen husstand" on public.households;
create policy "se egen husstand" on public.households
  for select using (id in (select public.my_households()));

drop policy if exists "se medlemmer" on public.members;
create policy "se medlemmer" on public.members
  for select using (household_id in (select public.my_households()));

drop policy if exists "lese data" on public.items;
create policy "lese data" on public.items
  for select using (household_id in (select public.my_households()));
drop policy if exists "skrive data" on public.items;
create policy "skrive data" on public.items
  for insert with check (household_id in (select public.my_households()));
drop policy if exists "endre data" on public.items;
create policy "endre data" on public.items
  for update using (household_id in (select public.my_households()))
  with check (household_id in (select public.my_households()));
-- Ingen sletting: appen markerer poster som slettet (deleted = true), slik at
-- telefoner som har vært uten nett også får med seg slettingen.

-- Opprett ny husstand. Den som oppretter blir voksen-medlem.
create or replace function public.create_household(p_name text default 'Hjemme')
returns public.households language plpgsql security definer set search_path = public as $$
declare h households;
begin
  if auth.uid() is null then raise exception 'Ikke innlogget'; end if;
  insert into households(name) values (coalesce(nullif(p_name, ''), 'Hjemme')) returning * into h;
  insert into members(household_id, user_id, role) values (h.id, auth.uid(), 'adult');
  return h;
end $$;

-- Bli med i en husstand med invitasjonskoden (6 tegn).
create or replace function public.join_household(p_code text, p_role text default 'adult')
returns public.households language plpgsql security definer set search_path = public as $$
declare h households;
begin
  if auth.uid() is null then raise exception 'Ikke innlogget'; end if;
  select * into h from households where invite_code = upper(trim(p_code));
  if h.id is null then raise exception 'Fant ingen husstand med den koden'; end if;
  insert into members(household_id, user_id, role)
    values (h.id, auth.uid(), case when p_role = 'child' then 'child' else 'adult' end)
    on conflict do nothing;
  return h;
end $$;

revoke all on function public.create_household(text) from public, anon;
revoke all on function public.join_household(text, text) from public, anon;
grant execute on function public.create_household(text) to authenticated;
grant execute on function public.join_household(text, text) to authenticated;
-- Prosjektet gir ikke API-tilgang automatisk, så alt gis eksplisitt her,
-- og bare til innloggede brukere (ikke anon).
grant usage on schema public to authenticated;
grant execute on function public.my_households() to authenticated;
revoke all on function public.my_households() from anon;
grant select on public.households, public.members to authenticated;
grant select, insert, update on public.items to authenticated;

-- ---------------------------------------------------------------------------
-- Bilder (v0.4): privat bøtte «bilder». Filene ligger i en mappe per husstand,
-- f.eks. <husstand-id>/oppskrifter/<oppskrift>.jpg, og bare medlemmer får se dem.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('bilder', 'bilder', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;

drop policy if exists "bilder lese" on storage.objects;
create policy "bilder lese" on storage.objects for select to authenticated
  using (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households()));
drop policy if exists "bilder laste opp" on storage.objects;
create policy "bilder laste opp" on storage.objects for insert to authenticated
  with check (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households()));
drop policy if exists "bilder erstatte" on storage.objects;
create policy "bilder erstatte" on storage.objects for update to authenticated
  using (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households()));
drop policy if exists "bilder slette" on storage.objects;
create policy "bilder slette" on storage.objects for delete to authenticated
  using (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households()));

-- ---------------------------------------------------------------------------
-- Kalender (v0.6): se 03-kalender.sql (barnet kan ikke endre/slette andres avtaler).

-- Er innlogget bruker voksen i denne husstanden?
create or replace function public.is_adult(p_household uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where household_id = p_household and user_id = auth.uid() and role = 'adult')
$$;
revoke all on function public.is_adult(uuid) from public, anon;
grant execute on function public.is_adult(uuid) to authenticated;

-- Endringer (også «slett», som er en endring med deleted = true):
-- voksne alt; barnet alt utenom kalenderoppføringer som andre har lagt inn.
drop policy if exists "endre data" on public.items;
create policy "endre data" on public.items
  for update using (
    household_id in (select public.my_households())
    and (collection <> 'calendar' or public.is_adult(household_id) or data->>'createdBy' = auth.uid()::text)
  )
  with check (household_id in (select public.my_households()));

-- ---------------------------------------------------------------------------
-- Kalenderlenke (v0.7): se 04-kalender-feed.sql. Funksjonen «kalender-feed» leser med service-nøkkelen.
grant usage on schema public to service_role;
grant select on public.items to service_role;

-- ---------------------------------------------------------------------------
-- Kvitteringer (v0.8): se 05-kvitteringer.sql. Erstatter reglene over for data og bilder,
-- slik at bare voksne ser samlingen «receipts» og mappa bilder/<husstand>/kvitteringer/.

-- Data: lese, legge til og endre.
drop policy if exists "lese data" on public.items;
create policy "lese data" on public.items
  for select using (
    household_id in (select public.my_households())
    and (collection <> 'receipts' or public.is_adult(household_id))
  );
drop policy if exists "skrive data" on public.items;
create policy "skrive data" on public.items
  for insert with check (
    household_id in (select public.my_households())
    and (collection <> 'receipts' or public.is_adult(household_id))
  );
drop policy if exists "endre data" on public.items;
create policy "endre data" on public.items
  for update using (
    household_id in (select public.my_households())
    and (collection <> 'calendar' or public.is_adult(household_id) or data->>'createdBy' = auth.uid()::text)
    and (collection <> 'receipts' or public.is_adult(household_id))
  )
  with check (household_id in (select public.my_households()));

-- Bilder: mappa «kvitteringer» er bare for voksne. Andre mapper som før.
drop policy if exists "bilder lese" on storage.objects;
create policy "bilder lese" on storage.objects for select to authenticated
  using (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households())
    and ((storage.foldername(name))[2] is distinct from 'kvitteringer' or public.is_adult((storage.foldername(name))[1]::uuid)));
drop policy if exists "bilder laste opp" on storage.objects;
create policy "bilder laste opp" on storage.objects for insert to authenticated
  with check (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households())
    and ((storage.foldername(name))[2] is distinct from 'kvitteringer' or public.is_adult((storage.foldername(name))[1]::uuid)));
drop policy if exists "bilder erstatte" on storage.objects;
create policy "bilder erstatte" on storage.objects for update to authenticated
  using (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households())
    and ((storage.foldername(name))[2] is distinct from 'kvitteringer' or public.is_adult((storage.foldername(name))[1]::uuid)));
drop policy if exists "bilder slette" on storage.objects;
create policy "bilder slette" on storage.objects for delete to authenticated
  using (bucket_id = 'bilder' and (storage.foldername(name))[1]::uuid in (select public.my_households())
    and ((storage.foldername(name))[2] is distinct from 'kvitteringer' or public.is_adult((storage.foldername(name))[1]::uuid)));
