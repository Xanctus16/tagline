-- Free passes are issued only through claim_free_pass. The database now enforces the rules the
-- browser used to check: the event is approved and not ended, the ticket type exists and is free,
-- the ticket type's limit is not reached, and each signed-in user holds one free pass per event.
-- Browsers can no longer insert tickets directly, so a free pass cannot be issued for a paid tier.

drop policy if exists tickets_insert_own on public.tickets;

-- Not a unique index: older free passes already break the one-per-user rule (QA and test data),
-- so the function enforces it under an advisory lock instead.
create or replace function public.claim_free_pass(p_event_id uuid, p_tier_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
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

  -- Serialise claims for one event so the limit and the one-per-user rule hold under concurrency.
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
    if sold >= tier_limit then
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

revoke all on function public.claim_free_pass(uuid, text) from public, anon;
grant execute on function public.claim_free_pass(uuid, text) to authenticated;
