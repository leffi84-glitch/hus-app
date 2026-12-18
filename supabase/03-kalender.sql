-- Kalender (v0.6): barnet kan se alt og legge inn egne avtaler, men ikke endre
-- eller slette avtaler andre har lagt inn. Voksne kan alt.
-- Lim inn hele fila i SQL Editor i Supabase og trykk Run. Kan kjøres flere ganger.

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
