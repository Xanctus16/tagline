-- Table bookings: a leader reserves a table tier for named Tag Line members. Each named member
-- pays their own share through their own link, and gets their own pass labelled with the table
-- and seat. Seats stay held for 24 hours until paid. Tiers without table_size are unaffected.

-- 1. Tables and their seats (server-side writes only; each person may read their own rows).
create table if not exists public.ticket_tables (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  tier_name text not null,
  leader_id uuid not null,
  seats integer not null check (seats between 2 and 10),
  total_kobo integer not null check (total_kobo > 0),
  status text not null default 'open' check (status in ('open', 'complete', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists ticket_tables_event_tier_idx on public.ticket_tables (event_id, tier_name, status);

create table if not exists public.ticket_table_members (
  table_id uuid not null references public.ticket_tables (id) on delete cascade,
  seat_no integer not null check (seat_no >= 1),
  profile_id uuid not null,
  display_name text not null default '',
  share_kobo integer not null check (share_kobo > 0),
  paid_at timestamptz,
  ticket_id text,
  primary key (table_id, seat_no),
  unique (table_id, profile_id)
);
create index if not exists ticket_table_members_profile_idx on public.ticket_table_members (profile_id);

alter table public.ticket_tables enable row level security;
alter table public.ticket_table_members enable row level security;

drop policy if exists ticket_tables_read on public.ticket_tables;
create policy ticket_tables_read on public.ticket_tables
  for select to authenticated using (leader_id = (select auth.uid()));

drop policy if exists ticket_table_members_read on public.ticket_table_members;
create policy ticket_table_members_read on public.ticket_table_members
  for select to authenticated using (profile_id = (select auth.uid()));

-- 2. Payments and tickets remember which table seat they belong to.
alter table public.payments add column if not exists table_id uuid;
alter table public.payments add column if not exists table_seat_no integer;
alter table public.tickets add column if not exists table_id uuid;
alter table public.tickets add column if not exists seat_no integer;

-- 3. Seats held: live waitlist offers, plus unpaid seats of open, unexpired tables.
--    Paid seats are counted as tickets, so nothing is counted twice. A member whose payment is
--    pending counts as pending and as held for other buyers. That overcounts by one seat until
--    the payment resolves, which is the safe direction.
create or replace function public.held_seats(p_event uuid, p_tier text, p_except uuid)
returns integer
language sql stable security definer set search_path to 'public'
as $$
  select
    (select count(*)::int from public.event_waitlist
      where event_id = p_event and tier_name = p_tier
        and offered_until > now()
        and (p_except is null or profile_id <> p_except))
    +
    (select count(*)::int from public.ticket_table_members m
      join public.ticket_tables t on t.id = m.table_id
      where t.event_id = p_event and t.tier_name = p_tier
        and t.status = 'open' and t.expires_at > now()
        and m.paid_at is null
        and (p_except is null or m.profile_id <> p_except));
$$;
revoke execute on function public.held_seats(uuid, text, uuid) from public, anon, authenticated;

-- 4. Close tables that are fully paid, and expire tables nobody finished paying for.
--    Runs from the hourly job. Unpaid seats of expired tables stop being held automatically.
create or replace function public.expire_ticket_tables()
returns integer
language plpgsql security definer set search_path to 'public'
as $$
declare
  n integer;
begin
  update public.ticket_tables t set status = 'complete'
    where t.status = 'open'
      and not exists (select 1 from public.ticket_table_members m where m.table_id = t.id and m.paid_at is null);

  update public.ticket_tables set status = 'expired'
    where status = 'open' and expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.expire_ticket_tables() from public, anon, authenticated;

-- 5. The leader books a table. Each name is a Tag Line email or nickname. There must be exactly
--    table_size distinct people, and the leader must be one of them. The tier total is split
--    equally in whole naira, and the leader covers any remainder.
create or replace function public.create_ticket_table(p_event uuid, p_tier text, p_identifiers text[])
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  ev_status text;
  ev_tiers jsonb;
  tier_cfg jsonb;
  seats_n integer;
  price_naira integer;
  limit_n integer;
  sold integer;
  pending integer;
  held integer;
  per_share integer;
  leader_share integer;
  idents text[];
  ident text;
  matches uuid[];
  resolved uuid[] := '{}';
  member uuid;
  new_table uuid;
  new_expiry timestamptz := now() + interval '24 hours';
begin
  if uid is null then raise exception 'Please sign in first.' using errcode = '28000'; end if;

  if not public.rate_limit_hit('table:create:' || uid::text, 20, 3600) then
    raise exception 'Too many attempts. Try again later.';
  end if;

  select status, tiers into ev_status, ev_tiers from public.events where id = p_event;
  if ev_status is distinct from 'approved' then raise exception 'This event is not available.'; end if;

  select t into tier_cfg
  from jsonb_array_elements(coalesce(ev_tiers, '[]'::jsonb)) t
  where btrim(t->>'name') = btrim(coalesce(p_tier, ''))
  limit 1;
  if tier_cfg is null then raise exception 'Ticket type not found.'; end if;

  seats_n := nullif(tier_cfg->>'table_size', '')::integer;
  if seats_n is null then raise exception 'This ticket type is not a table.'; end if;
  if seats_n < 2 or seats_n > 10 then raise exception 'Table size must be between 2 and 10.'; end if;
  price_naira := round(nullif(tier_cfg->>'price', '')::numeric)::integer;
  if coalesce(price_naira, 0) <= 0 then raise exception 'Table tickets must be paid.'; end if;
  limit_n := nullif(tier_cfg->>'limit', '')::integer;

  -- Exactly table_size distinct names.
  select coalesce(array_agg(distinct lower(btrim(x))), '{}') into idents
  from unnest(coalesce(p_identifiers, '{}'::text[])) x
  where btrim(x) <> '';
  if coalesce(array_length(idents, 1), 0) <> seats_n then
    raise exception 'Enter exactly % names for this table.', seats_n;
  end if;

  -- Each name must match exactly one account. Every failure gets the same message, so this
  -- cannot be used to find out who has an account.
  foreach ident in array idents loop
    select array_agg(p.id) into matches
    from public.profiles p
    left join auth.users u on u.id = p.id
    where lower(coalesce(u.email, '')) = ident or lower(coalesce(p.nickname, '')) = ident;
    if coalesce(array_length(matches, 1), 0) <> 1 then
      raise exception 'One of the names could not be added. Check each name or email and try again.';
    end if;
    resolved := resolved || matches[1];
  end loop;

  if not (uid = any(resolved)) then raise exception 'Include yourself in the names.'; end if;

  -- No one may already hold a pass for this event, or a seat at another open table.
  foreach member in array resolved loop
    if exists (
      select 1 from public.tickets
      where event_id = p_event and user_id = member and status in ('valid', 'used', 'pending_payment')
    ) or exists (
      select 1 from public.ticket_table_members m
      join public.ticket_tables t on t.id = m.table_id
      where t.event_id = p_event and t.status = 'open' and t.expires_at > now()
        and m.profile_id = member and m.paid_at is null
    ) then
      raise exception 'One of the names could not be added. Check each name or email and try again.';
    end if;
  end loop;

  -- Seats must be free: sold, in progress, and held seats all count against the limit.
  if limit_n is not null then
    select count(*) into sold from public.tickets
      where event_id = p_event and tier_name = p_tier and status in ('valid', 'used', 'pending_payment');
    select count(*) into pending from public.payments
      where event_id = p_event and tier_name = p_tier and status = 'pending';
    held := public.held_seats(p_event, p_tier, null);
    if sold + pending + held + seats_n > limit_n then
      raise exception 'There are not enough seats left for this table.';
    end if;
  end if;

  per_share := price_naira / seats_n;
  leader_share := price_naira - per_share * (seats_n - 1);

  insert into public.ticket_tables (event_id, tier_name, leader_id, seats, total_kobo, expires_at)
  values (p_event, p_tier, uid, seats_n, price_naira * 100, new_expiry)
  returning id into new_table;

  -- Leader takes seat 1. The other names take seats 2 onwards in the order given.
  insert into public.ticket_table_members (table_id, seat_no, profile_id, display_name, share_kobo)
  select new_table,
         row_number() over (order by case when r.id = uid then 0 else 1 end, r.ord),
         r.id,
         coalesce(nullif(p.name, ''), nullif(p.nickname, ''), 'Attendee'),
         case when r.id = uid then leader_share * 100 else per_share * 100 end
  from unnest(resolved) with ordinality as r(id, ord)
  join public.profiles p on p.id = r.id;

  return jsonb_build_object(
    'table_id', new_table,
    'seats', seats_n,
    'share_naira', per_share,
    'leader_share_naira', leader_share,
    'expires_at', new_expiry
  );
end $$;
revoke execute on function public.create_ticket_table(uuid, text, text[]) from public, anon;
grant execute on function public.create_ticket_table(uuid, text, text[]) to authenticated;
