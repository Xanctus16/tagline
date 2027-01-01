-- Payout rules on one Paystack account (no per-organizer subaccount).
-- Tag Line keeps 3% of each ticket; the organizer is owed 97% (organizer_net_earnings).
-- A refunded pass leaves earnings, so its 97% share is taken back.
-- Withdrawals: at most 90% of earnings while any approved event is still inside its refund window
-- (3 days before the event, or 1 day for events listed at short notice). After that, 100%.
-- Negative balance blocks withdrawals. No minimum amount.
-- The 4-digit PIN is stored hashed in organizer_payouts.pin_hash (set by paystack-save-payout).

alter table public.organizer_payouts
  add column if not exists recipient_code text,
  add column if not exists pin_hash text,
  add column if not exists pin_failed_attempts integer not null default 0,
  add column if not exists pin_locked_until timestamptz;

alter table public.payout_requests
  add column if not exists transfer_reference text,
  add column if not exists transfer_code text,
  add column if not exists failure_reason text;

-- processing: sent to Paystack, waiting for the transfer result. failed: money stays in the balance.
alter table public.payout_requests drop constraint if exists payout_requests_status_check;
alter table public.payout_requests
  add constraint payout_requests_status_check check (status in ('pending', 'processing', 'paid', 'failed'));

-- One place for the numbers. Internal only: not callable by clients, so one organizer can't read another's.
create or replace function public.payout_summary(p_profile uuid)
returns table (earned numeric, withdrawn numeric, balance numeric, cap_active boolean, available numeric, reserve numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_earned numeric;
  v_withdrawn numeric;
  v_balance numeric;
  v_cap boolean;
  v_allowed numeric;
  v_available numeric;
begin
  v_earned := public.organizer_net_earnings(p_profile);
  select coalesce(sum(r.amount), 0) into v_withdrawn
  from public.payout_requests r
  where r.profile_id = p_profile and r.status in ('pending', 'processing', 'paid');
  v_balance := v_earned - v_withdrawn;

  v_cap := exists (
    select 1 from public.events e
    where (e.organizer_id = p_profile or e.submitted_by = p_profile)
      and e.status = 'approved'
      and e.starts_at is not null
      and now() < (e.starts_at - case
        when e.created_at > e.starts_at - interval '3 days' then interval '1 day'
        else interval '3 days' end)
  );

  v_allowed := case when v_cap then floor(v_earned * 0.9) else floor(v_earned) end;
  v_available := case
    when v_balance <= 0 then 0
    else greatest(0, least(floor(v_balance), v_allowed - v_withdrawn))
  end;

  return query select v_earned, v_withdrawn, v_balance, v_cap, v_available, greatest(0, v_balance - v_available);
end;
$$;

revoke all on function public.payout_summary(uuid) from public, anon, authenticated;

-- What the signed-in organizer can withdraw now. The dashboard reads this.
create or replace function public.my_payout_balance()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select available from public.payout_summary(auth.uid());
$$;

revoke all on function public.my_payout_balance() from public, anon;
grant execute on function public.my_payout_balance() to authenticated;

-- Called by the withdrawal edge function only (service role), after the PIN is checked.
-- Reserves the amount as 'processing' under a per-organizer lock, so two requests can't both take it.
create or replace function public.reserve_withdrawal(p_profile uuid, p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s record;
  bank record;
  new_id uuid;
begin
  if p_amount is null or p_amount < 1 then
    raise exception 'Enter an amount of at least ₦1';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_profile::text));

  select op.bank_name, op.account_number, op.account_name into bank
  from public.organizer_payouts op where op.profile_id = p_profile;
  if not found or bank.account_number is null then
    raise exception 'Add your bank account first';
  end if;

  select * into s from public.payout_summary(p_profile);
  if s.balance < 0 then
    raise exception 'Your balance is negative, so withdrawals are paused. It clears once refunds are settled.';
  end if;
  if p_amount > s.available then
    raise exception 'That is more than your available balance';
  end if;

  insert into public.payout_requests (profile_id, amount, status, bank_name, account_number, account_name)
  values (p_profile, p_amount, 'processing', bank.bank_name, bank.account_number, bank.account_name)
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.reserve_withdrawal(uuid, numeric) from public, anon, authenticated;

-- The old manual request is replaced by the PIN-checked withdrawal function.
revoke all on function public.request_payout(numeric) from public, anon, authenticated;
