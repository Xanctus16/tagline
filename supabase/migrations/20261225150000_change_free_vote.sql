-- Free votes can be changed: casting again in the same award moves that account's one free vote
-- to the new contestant while voting is open. Paid votes are not affected.
-- Idempotent.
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

  -- Move the account's existing free vote in this award, if there is one.
  update public.votes set contestant_id = r.contestant_id
   where award_id = r.award_id and voter_id = uid and status = 'free';
  if not found then
    insert into public.votes (contestant_id, award_id, event_id, voter_id, votes_count, amount_ngn, status)
    values (r.contestant_id, r.award_id, r.event_id, uid, 1, 0, 'free');
  end if;
end;
$$;
