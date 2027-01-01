-- Money views for the organizer dashboard and the admin money page.
-- Organizer: their own figures only. Admin: totals across all events, checked against is_admin.

create or replace function public.my_payout_summary()
returns table (earned numeric, withdrawn numeric, balance numeric, cap_active boolean, available numeric, reserve numeric)
language sql
stable
security definer
set search_path = public
as $$
  select * from public.payout_summary(auth.uid());
$$;

revoke all on function public.my_payout_summary() from public, anon;
grant execute on function public.my_payout_summary() to authenticated;

create or replace function public.admin_money_overview()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result json;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true) then
    raise exception 'Admins only';
  end if;

  with sales as (
    select coalesce(sum(t.price) filter (where t.status in ('valid', 'used')), 0) as gross_paid,
           coalesce(sum(t.price) filter (where t.status = 'refunded'), 0) as gross_refunded
    from public.tickets t
  ),
  orgs as (
    select distinct coalesce(e.organizer_id, e.submitted_by) as profile_id
    from public.events e
    where coalesce(e.organizer_id, e.submitted_by) is not null
  ),
  per_org as (
    select o.profile_id, s.* from orgs o cross join lateral public.payout_summary(o.profile_id) s
  ),
  payouts as (
    select
      coalesce(sum(r.amount) filter (where r.status = 'paid'), 0) as sent,
      coalesce(sum(r.amount) filter (where r.status = 'processing'), 0) as processing,
      count(*) filter (where r.status = 'failed') as failed_count
    from public.payout_requests r
  )
  select json_build_object(
    'gross_sales', (select gross_paid from sales),
    'tag_fee_3pct', round((select gross_paid from sales) * 0.03),
    'refunds_paid_out', round((select gross_refunded from sales) * 0.95),
    'refund_income_5pct', round((select gross_refunded from sales) * 0.05),
    'payouts_sent', (select sent from payouts),
    'payouts_processing', (select processing from payouts),
    'failed_transfers', (select failed_count from payouts),
    'reserve_held', (select coalesce(sum(reserve), 0) from per_org),
    'negative_balance_organizers', (select count(*) from per_org where balance < 0),
    'failed_list', coalesce((
      select json_agg(f) from (
        select r.id, r.amount, r.account_name, r.bank_name, r.failure_reason, r.created_at
        from public.payout_requests r where r.status = 'failed'
        order by r.created_at desc limit 50
      ) f
    ), '[]'::json),
    'negative_list', coalesce((
      select json_agg(n) from (
        select po.profile_id, po.account_name, p.nickname, round(pos.balance) as balance
        from per_org pos
        join public.organizer_payouts po on po.profile_id = pos.profile_id
        left join public.profiles p on p.id = pos.profile_id
        where pos.balance < 0
        order by pos.balance asc limit 50
      ) n
    ), '[]'::json)
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_money_overview() from public, anon;
grant execute on function public.admin_money_overview() to authenticated;
