-- Scanner invites: an organizer invites a person by email, the person accepts by signing in
-- with that email, and the organizer approves them. Only approved scanners see the scan page.

-- Accept any invites waiting for the signed-in user's email.
create or replace function public.claim_scanner_invites()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update public.event_scanners
     set profile_id = (select auth.uid()), status = 'accepted'
   where status = 'invited'
     and profile_id is null
     and lower(email) = lower(coalesce((select auth.email()), ''));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Organizer: list the scanners for one of their events.
create or replace function public.list_event_scanners(p_event_id uuid)
returns table (id uuid, email text, status text, invited_at timestamptz, approved_at timestamptz, nickname text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.events e
    where e.id = p_event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.id, s.email, s.status, s.invited_at, s.approved_at, p.nickname
    from public.event_scanners s
    left join public.profiles p on p.id = s.profile_id
    where s.event_id = p_event_id
    order by s.invited_at desc;
end;
$$;

-- Organizer: invite a person by email. Returns the invite id.
create or replace function public.invite_event_scanner(p_event_id uuid, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text := lower(trim(coalesce(p_email, '')));
  new_id uuid;
begin
  if not exists (select 1 from public.events e
    where e.id = p_event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if clean !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = '22023';
  end if;
  insert into public.event_scanners (event_id, email, invited_by, status)
  values (p_event_id, clean, (select auth.uid()), 'invited')
  on conflict (event_id, email) do update set
    status = case
      when public.event_scanners.status <> 'revoked' then public.event_scanners.status
      when public.event_scanners.profile_id is not null then 'accepted'
      else 'invited' end
  returning id into new_id;
  return new_id;
end;
$$;

-- Organizer: approve a scanner who has accepted their invite.
create or replace function public.approve_event_scanner(p_scanner_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.event_scanners%rowtype;
begin
  select * into s from public.event_scanners where id = p_scanner_id;
  if not found then return 'not_found'; end if;
  if not exists (select 1 from public.events e
    where e.id = s.event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if s.profile_id is null then return 'not_accepted'; end if;
  update public.event_scanners set status = 'approved', approved_at = now() where id = p_scanner_id;
  return 'ok';
end;
$$;

-- Organizer: remove a scanner's access (or cancel an invite that was never accepted).
create or replace function public.revoke_event_scanner(p_scanner_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.event_scanners%rowtype;
begin
  select * into s from public.event_scanners where id = p_scanner_id;
  if not found then return 'not_found'; end if;
  if not exists (select 1 from public.events e
    where e.id = s.event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.event_scanners set status = 'revoked', approved_at = null where id = p_scanner_id;
  return 'ok';
end;
$$;

revoke all on function public.claim_scanner_invites() from public, anon;
revoke all on function public.list_event_scanners(uuid) from public, anon;
revoke all on function public.invite_event_scanner(uuid, text) from public, anon;
revoke all on function public.approve_event_scanner(uuid) from public, anon;
revoke all on function public.revoke_event_scanner(uuid) from public, anon;
grant execute on function public.claim_scanner_invites() to authenticated;
grant execute on function public.list_event_scanners(uuid) to authenticated;
grant execute on function public.invite_event_scanner(uuid, text) to authenticated;
grant execute on function public.approve_event_scanner(uuid) to authenticated;
grant execute on function public.revoke_event_scanner(uuid) to authenticated;
