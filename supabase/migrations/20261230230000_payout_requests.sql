-- Organizer payout requests. An organizer asks for money from their available balance;
-- an admin pays it by hand and marks it paid. Balances are worked out on the server,
-- so a request can't be larger than what the organizer has earned.

create table if not exists public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  bank_name text,
  account_number text,
  account_name text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table public.payout_requests enable row level security;

drop policy if exists payout_requests_own_read on public.payout_requests;
create policy payout_requests_own_read on public.payout_requests
  for select to authenticated using (profile_id = auth.uid());

drop policy if exists payout_requests_admin_read on public.payout_requests;
create policy payout_requests_admin_read on public.payout_requests
  for select to authenticated using (
    exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true)
  );

-- Net earnings for one organizer, worked out the same way the dashboard does:
-- paid passes (valid or used), each event's gross less a 3% fee rounded per event.
-- Internal only: not granted to clients, so one organizer can't read another's figures.
create or replace function public.organizer_net_earnings(p_profile uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(g.gross - round(g.gross * 0.03)), 0)
  from (
    select e.id, sum(coalesce(t.price, e.price, 0)) as gross
    from public.events e
    join public.tickets t on t.event_id = e.id and t.status in ('valid', 'used')
    where e.submitted_by = p_profile or e.organizer_id = p_profile
    group by e.id
  ) g;
$$;

revoke all on function public.organizer_net_earnings(uuid) from public, anon, authenticated;

-- What the signed-in organizer can still request.
create or replace function public.my_payout_balance()
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select public.organizer_net_earnings(auth.uid())
    - coalesce((select sum(r.amount) from public.payout_requests r
                where r.profile_id = auth.uid() and r.status in ('pending', 'paid')), 0);
$$;

-- Ask for a payout. Copies the bank details on file so later bank changes don't alter past requests.
create or replace function public.request_payout(p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  bank record;
  avail numeric;
  new_id uuid;
begin
  if uid is null then
    raise exception 'Sign in first';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount above zero';
  end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));

  select op.bank_name, op.account_number, op.account_name into bank
  from public.organizer_payouts op where op.profile_id = uid;
  if not found or bank.account_number is null then
    raise exception 'Add your bank account first';
  end if;

  avail := public.my_payout_balance();
  if p_amount > avail then
    raise exception 'That is more than your available balance';
  end if;

  insert into public.payout_requests (profile_id, amount, bank_name, account_number, account_name)
  values (uid, p_amount, bank.bank_name, bank.account_number, bank.account_name)
  returning id into new_id;
  return new_id;
end;
$$;

-- Admin marks a pending request as paid, after sending the money by hand.
create or replace function public.mark_payout_paid(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true) then
    raise exception 'Admins only';
  end if;
  update public.payout_requests
  set status = 'paid', paid_at = now()
  where id = p_id and status = 'pending';
  return found;
end;
$$;

revoke all on function public.my_payout_balance() from public, anon;
revoke all on function public.request_payout(numeric) from public, anon;
revoke all on function public.mark_payout_paid(uuid) from public, anon;
grant execute on function public.my_payout_balance() to authenticated;
grant execute on function public.request_payout(numeric) to authenticated;
grant execute on function public.mark_payout_paid(uuid) to authenticated;
