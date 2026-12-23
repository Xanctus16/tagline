-- Item 6: evaluate auth.uid() once per query, not per row. Logic unchanged.
drop policy if exists awards_insert_owner on public.awards;
create policy awards_insert_owner on public.awards for insert to authenticated
  with check (created_by = (select auth.uid()) and ((private.owns_event(event_id) and exists (select 1 from events e where e.id = awards.event_id and e.category = 'Pageantry & Award Night' and e.voting_enabled)) or private.is_admin()));

drop policy if exists contestants_insert_owner on public.contestants;
create policy contestants_insert_owner on public.contestants for insert to authenticated
  with check (created_by = (select auth.uid()) and ((private.owns_event(event_id) and exists (select 1 from events e where e.id = contestants.event_id and e.category = 'Pageantry & Award Night' and e.voting_enabled)) or private.is_admin()));

drop policy if exists notifications_mark_read_own on public.notifications;
create policy notifications_mark_read_own on public.notifications for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications for select to authenticated
  using (profile_id = (select auth.uid()));

-- Item 7: indexes for unindexed foreign keys.
create index if not exists awards_created_by_idx on public.awards (created_by);
create index if not exists contestants_created_by_idx on public.contestants (created_by);
create index if not exists contestants_event_id_idx on public.contestants (event_id);
create index if not exists votes_award_id_idx on public.votes (award_id);
create index if not exists votes_contestant_id_idx on public.votes (contestant_id);
create index if not exists votes_voter_id_idx on public.votes (voter_id);
