-- Early bird: a lower price on one paid pass of an event, until a date, a number of passes,
-- or whichever comes first. One discount per pass: promo codes do not stack with it.

create table if not exists public.event_early_bird (
  event_id uuid primary key references public.events(id) on delete cascade,
  tier_name text not null,
  price integer not null check (price > 0),
  ends_at timestamptz,
  max_passes integer check (max_passes is null or max_passes > 0),
  updated_at timestamptz not null default now(),
  check (ends_at is not null or max_passes is not null)
);
-- No policies: the table is read and written only through the functions below.
alter table public.event_early_bird enable row level security;

alter table public.payments add column if not exists early_bird boolean not null default false;

-- Passes taken at the early bird price: paid ones, plus checkouts started in the last 10 minutes.
create or replace function public.early_bird_used(p_event_id uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select count(*) from public.payments p
  where p.event_id = p_event_id and p.early_bird
    and (p.status = 'paid' or (p.status = 'pending' and p.created_at > now() - interval '10 minutes'));
$$;

-- Public: what buyers see. Totals only, approved events (organizers also see their own).
create or replace function public.early_bird_status()
returns table (ev_id uuid, tier text, price integer, ends_at timestamptz, max_passes integer, used bigint, open boolean)
language sql
stable
security definer
set search_path = public
as $$
  select b.event_id, b.tier_name, b.price, b.ends_at, b.max_passes, u.n,
         (b.ends_at is null or b.ends_at > now()) and (b.max_passes is null or u.n < b.max_passes)
  from public.event_early_bird b
  join public.events e on e.id = b.event_id
  cross join lateral (select public.early_bird_used(b.event_id) as n) u
  where e.status = 'approved'
     or e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid());
$$;

-- Organizer: set or change. p_price null switches early bird off.
create or replace function public.set_early_bird(
  p_event_id uuid, p_tier_name text, p_price integer, p_ends_at timestamptz, p_max_passes integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev public.events%rowtype;
  regular numeric;
begin
  select * into ev from public.events e
   where e.id = p_event_id
     and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()));
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_price is null then
    delete from public.event_early_bird where event_id = p_event_id;
    return;
  end if;
  select (t->>'price')::numeric into regular
    from jsonb_array_elements(to_jsonb(ev.tiers)) t
   where trim(t->>'name') = trim(p_tier_name) and t->>'table_size' is null
   limit 1;
  if regular is null then
    raise exception 'Choose a paid pass for early bird (tables are not included)' using errcode = '22023';
  end if;
  if p_price <= 0 or p_price >= regular then
    raise exception 'The early bird price must be below the regular price' using errcode = '22023';
  end if;
  if p_ends_at is null and p_max_passes is null then
    raise exception 'Set an end date, a number of passes, or both' using errcode = '22023';
  end if;
  insert into public.event_early_bird (event_id, tier_name, price, ends_at, max_passes)
  values (p_event_id, trim(p_tier_name), p_price, p_ends_at, p_max_passes)
  on conflict (event_id) do update
    set tier_name = excluded.tier_name, price = excluded.price, ends_at = excluded.ends_at,
        max_passes = excluded.max_passes, updated_at = now();
end;
$$;

revoke all on function public.early_bird_used(uuid) from public, anon, authenticated;
grant execute on function public.early_bird_used(uuid) to service_role;
revoke all on function public.early_bird_status() from public;
grant execute on function public.early_bird_status() to anon, authenticated, service_role;
revoke all on function public.set_early_bird(uuid, text, integer, timestamptz, integer) from public, anon;
grant execute on function public.set_early_bird(uuid, text, integer, timestamptz, integer) to authenticated;
