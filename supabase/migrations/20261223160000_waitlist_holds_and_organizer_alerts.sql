-- Waitlist offers hold a released seat for 24 hours, and organizer alerts for nearly sold-out tiers
-- and check-ins starting soon. Purchases (paid and free) respect the holds.

alter table public.event_waitlist add column if not exists offered_until timestamptz;

-- Sent alerts, so each one goes out once. Server-side jobs only (no policies).
create table if not exists public.organizer_alerts_sent (
  event_id uuid not null,
  kind text not null,
  tier_name text not null default '',
  sent_at timestamptz not null default now(),
  primary key (event_id, kind, tier_name)
);
alter table public.organizer_alerts_sent enable row level security;

-- Seats held for waitlisted people with a live offer, not counting the person named in p_except.
create or replace function public.held_seats(p_event uuid, p_tier text, p_except uuid)
returns integer
language sql stable security definer set search_path to 'public'
as $$
  select count(*)::int from public.event_waitlist
  where event_id = p_event and tier_name = p_tier
    and offered_until > now()
    and (p_except is null or profile_id <> p_except);
$$;
revoke execute on function public.held_seats(uuid, text, uuid) from public, anon, authenticated;

-- Offer one free seat on a tier to the first waiter who has not been offered one yet.
create or replace function public.offer_waitlist_seat(p_event uuid, p_tier text)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  limit_n integer;
  sold integer;
  pending integer;
  w record;
  tiers_list jsonb;
  ev_name text;
begin
  select coalesce(name, title, 'an event'), tiers into ev_name, tiers_list from public.events where id = p_event;
  select nullif(t->>'limit', '')::integer into limit_n
  from jsonb_array_elements(coalesce(tiers_list, '[]'::jsonb)) t
  where btrim(t->>'name') = btrim(coalesce(p_tier, ''))
  limit 1;
  if limit_n is null then return; end if;

  select count(*) into sold from public.tickets
    where event_id = p_event and tier_name = p_tier and status in ('valid', 'used', 'pending_payment');
  select count(*) into pending from public.payments
    where event_id = p_event and tier_name = p_tier and status = 'pending';
  if sold + pending + public.held_seats(p_event, p_tier, null) >= limit_n then return; end if;

  select * into w from public.event_waitlist
    where event_id = p_event and tier_name = p_tier and notified_at is null and offered_until is null
    order by created_at limit 1 for update skip locked;
  if not found then return; end if;

  update public.event_waitlist set offered_until = now() + interval '24 hours', notified_at = now()
    where event_id = w.event_id and tier_name = w.tier_name and profile_id = w.profile_id;
  insert into public.notifications (profile_id, kind, title, body, link)
  values (w.profile_id, 'waitlist_open', 'Your spot is open',
          p_tier || ' pass for ' || ev_name || ' was released. Claim within 24 hours.', 'index.html');
end $$;
revoke execute on function public.offer_waitlist_seat(uuid, text) from public, anon, authenticated;

-- A released pass (refunded or cancelled) offers its seat to the waitlist.
create or replace function public.notify_waitlist_on_release()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
begin
  if old.status in ('valid', 'pending_payment') and new.status in ('refunded', 'cancelled') and new.event_id is not null then
    perform public.offer_waitlist_seat(new.event_id, new.tier_name);
  end if;
  return new;
end $$;

-- Offers that ran out unclaimed are removed, and the seat goes to the next person.
create or replace function public.expire_waitlist_offers()
returns integer
language plpgsql security definer set search_path to 'public'
as $$
declare
  r record;
  removed integer := 0;
  n integer;
begin
  for r in select distinct event_id, tier_name from public.event_waitlist where offered_until < now() loop
    delete from public.event_waitlist
      where event_id = r.event_id and tier_name = r.tier_name and offered_until < now();
    get diagnostics n = row_count;
    removed := removed + n;
    perform public.offer_waitlist_seat(r.event_id, r.tier_name);
  end loop;
  return removed;
end $$;
revoke execute on function public.expire_waitlist_offers() from public, anon, authenticated;

-- Once someone has a pass for the tier, they leave the waitlist.
create or replace function public.clear_waitlist_on_ticket()
returns trigger
language plpgsql security definer set search_path to 'public'
as $$
begin
  if new.event_id is not null and new.user_id is not null then
    delete from public.event_waitlist
      where event_id = new.event_id and tier_name = new.tier_name and profile_id = new.user_id;
  end if;
  return new;
end $$;
drop trigger if exists tickets_clear_waitlist on public.tickets;
create trigger tickets_clear_waitlist after insert on public.tickets
  for each row execute function public.clear_waitlist_on_ticket();

-- Organizer alerts: check-in starting within 2 hours, and a tier at 90% sold. Each alert goes out once.
create or replace function public.run_organizer_alerts()
returns integer
language plpgsql security definer set search_path to 'public'
as $$
declare
  ev record;
  t record;
  sold integer;
  ready integer;
  owner uuid;
  ev_name text;
  n integer := 0;
begin
  for ev in
    select id, coalesce(name, title, 'Your event') as nm, coalesce(organizer_id, submitted_by) as owner
    from public.events
    where status = 'approved' and starts_at > now() and starts_at <= now() + interval '2 hours'
  loop
    continue when ev.owner is null;
    if exists (select 1 from public.organizer_alerts_sent where event_id = ev.id and kind = 'checkin_soon' and tier_name = '') then
      continue;
    end if;
    select count(*) into ready from public.tickets where event_id = ev.id and status = 'valid';
    insert into public.organizer_alerts_sent (event_id, kind, tier_name) values (ev.id, 'checkin_soon', '');
    insert into public.notifications (profile_id, kind, title, body, link)
    values (ev.owner, 'organizer_checkin', 'Check-in starts soon',
            ev.nm || ' starts in 2 hours. ' || ready || ' passes are ready to scan.', 'verify.html');
    n := n + 1;
  end loop;

  for ev in
    select id, coalesce(name, title, 'Your event') as nm, coalesce(organizer_id, submitted_by) as owner, tiers
    from public.events
    where status = 'approved' and (starts_at is null or starts_at > now())
  loop
    continue when ev.owner is null or jsonb_typeof(ev.tiers) <> 'array';
    for t in
      select btrim(x->>'name') as tname, nullif(x->>'limit', '')::integer as lim
      from jsonb_array_elements(ev.tiers) x
    loop
      continue when t.lim is null or t.lim < 1;
      select count(*) into sold from public.tickets
        where event_id = ev.id and tier_name = t.tname and status in ('valid', 'used', 'pending_payment');
      continue when sold * 10 < t.lim * 9;
      if exists (select 1 from public.organizer_alerts_sent where event_id = ev.id and kind = 'sold_90' and tier_name = t.tname) then
        continue;
      end if;
      insert into public.organizer_alerts_sent (event_id, kind, tier_name) values (ev.id, 'sold_90', t.tname);
      insert into public.notifications (profile_id, kind, title, body, link)
      values (ev.owner, 'organizer_sold', 'Almost sold out',
              ev.nm || ': ' || t.tname || ' has ' || greatest(t.lim - sold, 0) || ' left of ' || t.lim || '.',
              'organizer_dashboard.html');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.run_organizer_alerts() from public, anon, authenticated;

-- Free passes respect held seats too.
create or replace function public.claim_free_pass(p_event_id uuid, p_tier_name text)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  ev record;
  tiers_list jsonb;
  tier jsonb;
  tier_price numeric;
  tier_limit integer;
  sold integer;
  existing_id text;
  display_name text;
  new_id text;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'Please sign in first.');
  end if;

  select * into ev from public.events where id = p_event_id;
  if not found or ev.status <> 'approved' then
    return jsonb_build_object('ok', false, 'error', 'This event is not available.');
  end if;
  if ev.starts_at is not null and ev.starts_at + interval '24 hours' < now() then
    return jsonb_build_object('ok', false, 'error', 'This event has ended.');
  end if;

  if jsonb_typeof(ev.tiers) = 'array' and jsonb_array_length(ev.tiers) > 0 then
    tiers_list := ev.tiers;
  else
    tiers_list := jsonb_build_array(jsonb_build_object('name', 'Regular Pass', 'price', ev.ticket_price_ngn));
  end if;

  select t into tier
  from jsonb_array_elements(tiers_list) t
  where btrim(t->>'name') = btrim(coalesce(p_tier_name, ''))
  limit 1;
  if tier is null then
    return jsonb_build_object('ok', false, 'error', 'Ticket type not found.');
  end if;

  tier_price := coalesce((tier->>'price')::numeric, 0);
  if tier_price > 0 then
    return jsonb_build_object('ok', false, 'error', 'This ticket type is paid. Use checkout.');
  end if;
  tier_limit := nullif(tier->>'limit', '')::integer;

  perform pg_advisory_xact_lock(hashtext(p_event_id::text));

  select id into existing_id
  from public.tickets
  where event_id = p_event_id and user_id = uid
    and coalesce(price, 0) = 0 and status in ('valid', 'used')
  limit 1;
  if existing_id is not null then
    return jsonb_build_object('ok', false, 'error', 'You already have a free pass for this event.', 'ticket_id', existing_id);
  end if;

  if tier_limit is not null then
    select count(*) into sold
    from public.tickets
    where event_id = p_event_id and tier_name = tier->>'name'
      and status in ('valid', 'used', 'pending_payment');
    if sold + public.held_seats(p_event_id, tier->>'name', uid) >= tier_limit then
      return jsonb_build_object('ok', false, 'error', 'Sorry, this ticket type is sold out.');
    end if;
  end if;

  select coalesce(nullif(btrim(name), ''), nullif(btrim(nickname), '')) into display_name
  from public.profiles where id = uid;

  new_id := 'TL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  insert into public.tickets (id, event_id, user_id, user_name, tier_name, price, status)
  values (new_id, p_event_id, uid, left(coalesce(display_name, 'Attendee'), 120), tier->>'name', 0, 'valid');

  return jsonb_build_object('ok', true, 'ticket_id', new_id);
end;
$$;
