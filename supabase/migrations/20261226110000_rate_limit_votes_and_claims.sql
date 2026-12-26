-- Rate limits on free votes and free pass claims, so one account cannot run them in a loop.
-- Uses the existing rate_limit_hit() counter (same pattern as ticket transfers).
-- Each function is restated in full with the check added; its grants are kept by create or replace.

create or replace function public.cast_free_vote(p_contestant uuid)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  r record;
begin
  if uid is null then raise exception 'Sign in to vote.'; end if;

  -- At most 30 free vote changes per account per hour
  if not public.rate_limit_hit('vote:free:' || uid::text, 30, 3600) then
    raise exception 'You are voting too fast. Try again in a few minutes.';
  end if;

  select ct.id as contestant_id, ct.award_id, ct.event_id, aw.price_ngn,
         ev.status as event_status, ev.voting_enabled, ev.voting_starts_at, ev.voting_ends_at
    into r
    from public.contestants ct
    join public.awards aw on aw.id = ct.award_id
    join public.events ev on ev.id = ct.event_id
   where ct.id = p_contestant;
  if not found then raise exception 'This contestant could not be found.'; end if;
  if r.event_status <> 'approved' or not r.voting_enabled then raise exception 'Voting is not open for this event.'; end if;
  if r.voting_starts_at is not null and now() < r.voting_starts_at then raise exception 'Voting has not started yet.'; end if;
  if r.voting_ends_at is not null and now() > r.voting_ends_at then raise exception 'Voting has ended.'; end if;
  if r.price_ngn is not null then raise exception 'This award is paid. Paid voting opens when payments are live.'; end if;

  -- Move the account's existing free vote in this award, if there is one.
  update public.votes set contestant_id = r.contestant_id
   where award_id = r.award_id and voter_id = uid and status = 'free';
  if not found then
    insert into public.votes (contestant_id, award_id, event_id, voter_id, votes_count, amount_ngn, status)
    values (r.contestant_id, r.award_id, r.event_id, uid, 1, 0, 'free');
  end if;
end;
$$;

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

  -- At most 10 free pass claims per account per hour
  if not public.rate_limit_hit('claim:free:' || uid::text, 10, 3600) then
    return jsonb_build_object('ok', false, 'error', 'Too many requests. Try again later.');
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
