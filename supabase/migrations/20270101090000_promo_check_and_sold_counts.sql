-- Records two changes that were applied directly to the live database.
-- Both use CREATE OR REPLACE, so re-running this file is safe.

-- 1. Promo code check: rate-limited for signed-in browsers, generic error for every failure.
CREATE OR REPLACE FUNCTION public.check_promo_code(p_event_id uuid, p_code text, p_price_naira numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p public.promo_codes%rowtype;
  clean text := upper(regexp_replace(trim(coalesce(p_code, '')), '\s+', '', 'g'));
  discount numeric;
  not_valid constant text := 'This code is not valid for this event.';
  is_server boolean := coalesce(auth.role(), '') = 'service_role';
begin
  -- Browsers: signed-in buyers only, with a limited number of checks, so codes cannot be guessed in bulk.
  -- Checkout runs on the server with the service role, and is already limited by its own payment flow.
  if not is_server then
    if auth.uid() is null then
      return jsonb_build_object('valid', false, 'reason', not_valid);
    end if;
    if not public.rate_limit_hit('promo-check:' || auth.uid()::text, 20, 900) then
      return jsonb_build_object('valid', false, 'reason', 'Too many code checks. Wait a few minutes and try again.');
    end if;
  end if;
  if p_price_naira is null or p_price_naira <= 0 then
    return jsonb_build_object('valid', false, 'reason', 'This ticket is free, so no code is needed.');
  end if;
  select * into p from public.promo_codes where event_id = p_event_id and code = clean;
  -- Every reason a code can fail gives the same message, so a guesser learns nothing about the code.
  if not found or not p.active
     or (p.ends_at is not null and p.ends_at < now())
     or (p.max_uses is not null and p.used_count >= p.max_uses)
     or not exists (select 1 from public.events e where e.id = p_event_id and e.status = 'approved') then
    return jsonb_build_object('valid', false, 'reason', not_valid);
  end if;
  discount := case when p.kind = 'percent' then round(p_price_naira * p.amount / 100.0)
                   else least(p.amount, p_price_naira) end;
  return jsonb_build_object(
    'valid', true,
    'code', p.code,
    'discount', discount,
    'final_price', p_price_naira - discount
  );
end;
$function$;

-- 2. Sold counts: only approved events are counted or listed.
CREATE OR REPLACE FUNCTION public.tier_sold_counts()
 RETURNS TABLE(ev_id uuid, tier text, sold_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  where x.ev_id in (select e.id from public.events e where e.status = 'approved')
  group by x.ev_id, x.tier;
$function$;
