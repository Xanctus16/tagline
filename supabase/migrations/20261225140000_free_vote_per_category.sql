-- Free votes: one per account per award (category), not one per event.
-- Each award is a category (for example Mr SDU or Miss SDU), so an account can vote once in each.
-- Idempotent.
drop index if exists public.votes_one_free_per_account;
create unique index if not exists votes_one_free_per_award
  on public.votes (award_id, voter_id) where status = 'free';

create or replace function public.cast_free_vote(p_contestant uuid)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  r record;
begin
  if uid is null then raise exception 'Sign in to vote.'; end if;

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

  begin
    insert into public.votes (contestant_id, award_id, event_id, voter_id, votes_count, amount_ngn, status)
    values (r.contestant_id, r.award_id, r.event_id, uid, 1, 0, 'free');
  exception when unique_violation then
    raise exception 'You have already used your free vote for this award.';
  end;
end;
$$;

-- The free vote used in each award of an event, for the signed-in account.
create or replace function public.my_free_votes(p_event uuid)
returns table (contestant_id uuid, award_id uuid)
language sql stable security definer set search_path to 'public'
as $$
  select v.contestant_id, v.award_id from public.votes v
   where v.event_id = p_event and v.voter_id = auth.uid() and v.status = 'free';
$$;
revoke execute on function public.my_free_votes(uuid) from public, anon;
grant execute on function public.my_free_votes(uuid) to authenticated;
