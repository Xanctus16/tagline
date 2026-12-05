-- Applied 2026-12-05: separate admin flag so an organizer account can also be admin

alter table public.profiles add column if not exists is_admin boolean not null default false;
update public.profiles set is_admin = (id = '3f360160-af01-4b0b-860b-dbbf1197b0fb');   -- chrisanctusoberiko@gmail.com
update public.profiles set role = 'user' where id = 'c81e0317-51fc-4430-b389-e0a94293fa63';  -- XANCTUS back to regular user

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.guard_profile_privileges() returns trigger language plpgsql set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.verified is distinct from old.verified or new.is_admin is distinct from old.is_admin)
     and auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can change roles, verification or admin access';
  end if;
  return new;
end $$;

alter policy "Authenticated can read accessible events" on public.events using (
  (status = 'approved' and (starts_at is null or starts_at + interval '24 hours' >= now()))
  or (select auth.uid()) = submitted_by
  or (select auth.uid()) = organizer_id
  or public.is_admin()
);
alter policy "Owners can update own events" on public.events
  using ((select auth.uid()) = submitted_by or (select auth.uid()) = organizer_id or public.is_admin())
  with check ((select auth.uid()) = submitted_by or (select auth.uid()) = organizer_id or public.is_admin());
