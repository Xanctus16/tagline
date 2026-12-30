-- Promo codes: count a use when checkout starts, so two buyers can't both take the last use.
-- A checkout counts while it is paid, or still pending and started in the last 10 minutes.
-- Abandoned or failed checkouts stop counting on their own, so nothing needs releasing.

create or replace function public.reserve_promo_use(p_promo_id uuid, p_reference text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max integer;
  v_me timestamptz;
  v_count integer;
begin
  -- Lock the code so concurrent checkouts take turns.
  select max_uses into v_max from public.promo_codes where id = p_promo_id for update;
  if not found then return false; end if;

  select created_at into v_me from public.payments where reference = p_reference;
  if v_me is null then return false; end if;
  if v_max is null then return true; end if;

  -- Only checkouts that started before this one count against the limit.
  select count(*) into v_count
    from public.payments p
   where p.promo_code_id = p_promo_id
     and p.reference <> p_reference
     and (p.created_at, p.reference) < (v_me, p_reference)
     and (p.status = 'paid' or (p.status = 'pending' and p.created_at > now() - interval '10 minutes'));

  if v_count >= v_max then
    update public.payments set status = 'failed' where reference = p_reference;
    return false;
  end if;
  return true;
end;
$$;

revoke all on function public.reserve_promo_use(uuid, text) from public, anon, authenticated;
