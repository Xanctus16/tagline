-- Merge the two overlapping read policies into one, and wrap auth.uid() so it runs once per query
-- (found by the Supabase performance advisor). Who can read or submit applications is unchanged.
drop policy if exists "admins read applications" on public.organizer_applications;
drop policy if exists "applicant reads own application" on public.organizer_applications;
create policy "admins or applicant read applications" on public.organizer_applications
  for select to authenticated
  using (private.is_admin() or user_id = (select auth.uid()));

drop policy if exists "applicant submits own application" on public.organizer_applications;
create policy "applicant submits own application" on public.organizer_applications
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_at is null and reviewed_by is null);
