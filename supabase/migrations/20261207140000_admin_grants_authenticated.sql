-- Signed-in users need to run the helper functions used by row-level security rules.
-- Who can see or change what is still decided by the policies themselves.
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_approved_organizer() to authenticated;

-- Admins review applications from the browser. Row-level security limits rows to
-- the applicant's own application and to admins.
grant select, update on public.organizer_applications to authenticated;
