-- Approved scanners and the scan page tools.
-- An organizer invites scanners by email and approves them. Approved scanners get the same
-- scan page as the organizer (camera, check-in graph, ticket-type counts, find a ticket).
-- All reads and check-ins go through security definer functions, so scanners do not need
-- direct access to the tickets table.

create table if not exists public.event_scanners (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  email text not null check (char_length(email) between 5 and 254),
  profile_id uuid references public.profiles(id) on delete set null,
  status text not null default 'invited' check (status in ('invited', 'accepted', 'approved', 'revoked')),
  invited_by uuid references auth.users(id) on delete set null,
  invited_at timestamptz not null default now(),
  approved_at timestamptz,
  unique (event_id, email)
);

alter table public.event_scanners enable row level security;

-- Organizers of an event manage its scanners. A scanner can read their own row.
drop policy if exists event_scanners_organizer_all on public.event_scanners;
create policy event_scanners_organizer_all on public.event_scanners
  for all to authenticated
  using (exists (select 1 from public.events e where e.id = event_scanners.event_id
    and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))))
  with check (exists (select 1 from public.events e where e.id = event_scanners.event_id
    and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))));

drop policy if exists event_scanners_self_read on public.event_scanners;
create policy event_scanners_self_read on public.event_scanners
  for select to authenticated
  using (profile_id = (select auth.uid()));

-- True when the caller is the event's organizer or an approved scanner for it.
create or replace function public.can_scan_event(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.events e
    where e.id = p_event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid())))
  or exists (select 1 from public.event_scanners s
    where s.event_id = p_event_id
      and s.profile_id = (select auth.uid())
      and s.status = 'approved');
$$;

-- Events the caller can scan: their own events and events they are approved to scan.
create or replace function public.my_scan_events()
returns table (id uuid, name text, starts_at timestamptz, date text, role text)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, coalesce(e.name, e.title), e.starts_at, e.date,
         case when e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid())
              then 'organizer' else 'scanner' end
  from public.events e
  where e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid())
     or exists (select 1 from public.event_scanners s
        where s.event_id = e.id and s.profile_id = (select auth.uid()) and s.status = 'approved')
  order by coalesce(e.starts_at, now()) desc;
$$;

-- Counts for the scan page: totals, checked in / not checked in, per ticket type, and check-ins over time.
create or replace function public.scan_event_stats(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.can_scan_event(p_event_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total', count(*) filter (where t.status in ('valid', 'used')),
    'checked_in', count(*) filter (where t.status = 'used'),
    'not_checked_in', count(*) filter (where t.status = 'valid'),
    'tiers', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'total', x.total, 'checked_in', x.checked_in) order by x.name)
      from (
        select coalesce(t2.tier_name, 'Regular') as name,
               count(*) filter (where t2.status in ('valid', 'used')) as total,
               count(*) filter (where t2.status = 'used') as checked_in
        from public.tickets t2
        where t2.event_id = p_event_id and t2.status in ('valid', 'used')
        group by coalesce(t2.tier_name, 'Regular')
      ) x
    ), '[]'::jsonb),
    'timeline', coalesce((
      select jsonb_agg(jsonb_build_object('at', b.bucket, 'count', b.n) order by b.bucket)
      from (
        select date_trunc('hour', coalesce(t3.verified_at, t3.updated_at))
               + floor(extract(minute from coalesce(t3.verified_at, t3.updated_at)) / 30) * interval '30 minutes' as bucket,
               count(*) as n
        from public.tickets t3
        where t3.event_id = p_event_id and t3.status = 'used'
        group by 1
      ) b
    ), '[]'::jsonb)
  )
  into result
  from public.tickets t
  where t.event_id = p_event_id;

  return coalesce(result, '{"total":0,"checked_in":0,"not_checked_in":0,"tiers":[],"timeline":[]}'::jsonb);
end;
$$;

-- Find a ticket by ticket ID, name, nickname or username, for the event's scanners.
create or replace function public.scan_find_tickets(p_event_id uuid, p_query text)
returns table (id text, user_name text, nickname text, username text, tier_name text, status text)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.user_name, p.nickname, p.name, coalesce(t.tier_name, 'Regular'), t.status
  from public.tickets t
  left join public.profiles p on p.id = t.user_id
  where public.can_scan_event(p_event_id)
    and t.event_id = p_event_id
    and t.status in ('valid', 'used')
    and length(trim(coalesce(p_query, ''))) >= 2
    and (
      t.id ilike '%' || trim(p_query) || '%'
      or t.user_name ilike '%' || trim(p_query) || '%'
      or p.nickname ilike '%' || trim(p_query) || '%'
      or p.name ilike '%' || trim(p_query) || '%'
    )
  order by t.user_name nulls last
  limit 20;
$$;

-- Check a ticket in. Returns ok, already_used, not_valid, not_found or forbidden.
create or replace function public.scan_check_in(p_ticket_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tickets%rowtype;
begin
  select * into t from public.tickets where id = p_ticket_id;
  if not found then
    return 'not_found';
  end if;
  if not public.can_scan_event(t.event_id) then
    return 'forbidden';
  end if;
  if t.status = 'used' then
    return 'already_used';
  end if;
  if t.status <> 'valid' then
    return 'not_valid';
  end if;
  update public.tickets
    set status = 'used', verified_at = now(), verified_by = (select auth.uid())::text, updated_at = now()
    where id = p_ticket_id and status = 'valid';
  return 'ok';
end;
$$;

revoke all on function public.can_scan_event(uuid) from public, anon;
revoke all on function public.my_scan_events() from public, anon;
revoke all on function public.scan_event_stats(uuid) from public, anon;
revoke all on function public.scan_find_tickets(uuid, text) from public, anon;
revoke all on function public.scan_check_in(text) from public, anon;
grant execute on function public.can_scan_event(uuid) to authenticated;
grant execute on function public.my_scan_events() to authenticated;
grant execute on function public.scan_event_stats(uuid) to authenticated;
grant execute on function public.scan_find_tickets(uuid, text) to authenticated;
grant execute on function public.scan_check_in(text) to authenticated;
