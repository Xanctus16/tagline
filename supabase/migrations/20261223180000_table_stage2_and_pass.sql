-- Table bookings, stage 2 follow-up (already applied to the live project as separate migrations).
-- Idempotent, so it is safe to run again.

-- Members see their own seats, and the leader of a table sees its members. One SELECT policy.
drop policy if exists ticket_table_members_leader_read on public.ticket_table_members;
drop policy if exists ticket_table_members_read on public.ticket_table_members;
create policy ticket_table_members_read on public.ticket_table_members
  for select to authenticated using (
    profile_id = (select auth.uid())
    or exists (select 1 from public.ticket_tables t where t.id = ticket_table_members.table_id and t.leader_id = (select auth.uid()))
  );

-- A member's unpaid seats, for the tickets page. Returns only the caller's rows.
create or replace function public.my_unpaid_table_seats()
returns table (
  table_id uuid, event_id uuid, seat_no integer, share_kobo integer,
  tier_name text, seats integer, expires_at timestamptz, event_name text
)
language sql stable security definer set search_path to 'public'
as $$
  select t.id, t.event_id, m.seat_no, m.share_kobo, t.tier_name, t.seats, t.expires_at,
         coalesce(e.name, e.title, 'Event')
  from public.ticket_table_members m
  join public.ticket_tables t on t.id = m.table_id
  left join public.events e on e.id = t.event_id
  where m.profile_id = (select auth.uid())
    and m.paid_at is null
    and t.status = 'open'
    and t.expires_at > now()
  order by t.created_at;
$$;
revoke execute on function public.my_unpaid_table_seats() from public, anon;
grant execute on function public.my_unpaid_table_seats() to authenticated;

-- Pass shows "Seat N of M".
alter table public.tickets add column if not exists table_seats integer;

-- Sold counts also include seats held for table members and live waitlist offers.
create or replace function public.tier_sold_counts()
returns table(ev_id uuid, tier text, sold_count bigint)
language sql stable security definer set search_path to 'public'
as $$
  select x.ev_id, x.tier, sum(x.n)::bigint
  from (
    select t.event_id as ev_id, t.tier_name as tier, count(*) as n
    from public.tickets t
    group by t.event_id, t.tier_name
    union all
    select p.event_id, p.tier_name, count(*)
    from public.payments p
    where p.status = 'pending'
    group by p.event_id, p.tier_name
    union all
    select t.event_id, t.tier_name, count(*)
    from public.ticket_table_members m
    join public.ticket_tables t on t.id = m.table_id
    where m.paid_at is null and t.status = 'open' and t.expires_at > now()
    group by t.event_id, t.tier_name
    union all
    select w.event_id, w.tier_name, count(*)
    from public.event_waitlist w
    where w.offered_until > now()
    group by w.event_id, w.tier_name
  ) x
  group by x.ev_id, x.tier;
$$;
