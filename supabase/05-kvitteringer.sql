-- Kvitteringer (v0.8): bare voksne ser og endrer kvitteringer. Det gjelder både dataene
-- (samling «receipts») og bildene i bilder/<husstand>/kvitteringer/. Barnet ser dem ikke,
-- heller ikke om noen prøver å hente dem direkte fra databasen.
-- Lim inn hele fila i SQL Editor i Supabase og trykk Run. Kan kjøres flere ganger.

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
