-- Merge the two SELECT policies on awards and contestants into one per table.
-- Same rules as before: anyone can read awards and contestants of approved events, the event owner
-- and admins can read them for any event. Two permissive policies for the same action made Postgres
-- check both on every row; one policy does the same job in one check.

drop policy if exists awards_read_owner on public.awards;
drop policy if exists awards_read_public on public.awards;
create policy awards_read on public.awards
  for select to anon, authenticated
  using (
    private.owns_event(event_id)
    or private.is_admin()
    or exists (select 1 from public.events e where e.id = awards.event_id and e.status = 'approved')
  );

drop policy if exists contestants_read_owner on public.contestants;
drop policy if exists contestants_read_public on public.contestants;
create policy contestants_read on public.contestants
  for select to anon, authenticated
  using (
    private.owns_event(event_id)
    or private.is_admin()
    or exists (select 1 from public.events e where e.id = contestants.event_id and e.status = 'approved')
  );
