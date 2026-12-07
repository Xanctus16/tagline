-- Public counts of sold passes per event and ticket type, used for "Sold out" labels.
-- Returns only totals (no names, emails or ticket codes). Counts match the ticket limit rules:
-- issued tickets plus payments still in progress.
create or replace function public.tier_sold_counts()
returns table(ev_id uuid, tier text, sold_count bigint)
language sql
stable
security definer
set search_path = public
as $$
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
  ) x
  group by x.ev_id, x.tier;
$$;
revoke execute on function public.tier_sold_counts() from public;
grant execute on function public.tier_sold_counts() to anon, authenticated;
