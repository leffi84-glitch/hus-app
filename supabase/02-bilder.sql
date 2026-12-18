-- Kjøres i SQL Editor i Supabase (én gang). Gir appen en privat plass til bilder.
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
