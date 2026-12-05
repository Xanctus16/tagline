-- Applied to project ylbqwgigsvdrglgjcpyu on 2026-12-05 (event approval + admin role)

-- Admin check used by the triggers below
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Only admins can change an event's status; approved_at is stamped on approval
create or replace function public.guard_event_status() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status and auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can approve or reject events';
  end if;
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_at := now();
  end if;
  return new;
end $$;

drop trigger if exists events_guard_status on public.events;
create trigger events_guard_status before update on public.events for each row execute function public.guard_event_status();

-- Only admins can change roles or verification flags
create or replace function public.guard_profile_privileges() returns trigger language plpgsql set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.verified is distinct from old.verified) and auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can change roles or verification';
  end if;
  return new;
end $$;

drop trigger if exists profiles_guard_privileges on public.profiles;
create trigger profiles_guard_privileges before update on public.profiles for each row execute function public.guard_profile_privileges();

-- Browser role needs UPDATE on events; row policy "Owners can update own events" (which includes admins) limits which rows
grant update on public.events to authenticated;

-- Admin account (XANCTUS, chrisanctusjames@gmail.com)
update public.profiles set role = 'admin' where id = 'c81e0317-51fc-4430-b389-e0a94293fa63';
