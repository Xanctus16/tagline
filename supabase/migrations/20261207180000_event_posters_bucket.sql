-- Event posters: public images shown on Discover. Only approved organizers can upload,
-- and only into their own folder. Images are limited to 5 MB and common image types.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-posters', 'event-posters', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "approved organizers upload posters" on storage.objects;
create policy "approved organizers upload posters" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'event-posters'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.is_approved_organizer()
  );

drop policy if exists "organizers delete own posters" on storage.objects;
create policy "organizers delete own posters" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'event-posters'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
