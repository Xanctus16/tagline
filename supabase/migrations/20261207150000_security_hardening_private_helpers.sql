-- 1. Server-only tables: an explicit policy that denies the API roles.
-- The service role bypasses row-level security, so the server keeps working.
create policy organizer_document_access_no_api on public.organizer_document_access
  for all to anon, authenticated using (false) with check (false);
create policy password_resets_no_api on public.password_resets
  for all to anon, authenticated using (false) with check (false);

-- 2. Move the admin check helpers out of the API schema, so they can't be called over the API.
create schema if not exists private;
grant usage on schema private to authenticated;
alter function public.is_admin() set schema private;
alter function public.is_approved_organizer() set schema private;
revoke execute on function private.is_admin() from public, anon;
revoke execute on function private.is_approved_organizer() from public, anon;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_approved_organizer() to authenticated;

-- 3. Triggers that called the old helper now use the new location.
create or replace function public.guard_event_status()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if new.status is distinct from old.status and auth.uid() is not null and not private.is_admin() then
    raise exception 'Only admins can approve or reject events';
  end if;
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_at := now();
  end if;
  return new;
end $function$;

create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  if (new.role is distinct from old.role
      or new.verified is distinct from old.verified
      or new.is_admin is distinct from old.is_admin
      or new.organizer_status is distinct from old.organizer_status)
     and auth.uid() is not null and not private.is_admin() then
    raise exception 'Only admins can change roles, verification, admin access or organizer status';
  end if;
  return new;
end $function$;
