-- Event ratings: a checked-in attendee gives 1 to 5 stars once per event.
-- Individual ratings are private to the attendee; organizers and everyone else see only the
-- average and the count, through event_rating_summary().

create table if not exists public.event_ratings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, user_id)
);

alter table public.event_ratings enable row level security;

-- An attendee can read only their own rating. Nobody can write rows directly; rate_event does.
drop policy if exists "read own event rating" on public.event_ratings;
create policy "read own event rating" on public.event_ratings
  for select to authenticated
  using (user_id = auth.uid());

revoke all on public.event_ratings from anon, authenticated;
grant select on public.event_ratings to authenticated;

-- Saves or changes the caller's rating. Only a checked-in pass for that event counts.
create or replace function public.rate_event(p_event_id uuid, p_stars integer)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to rate this event.'; end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Choose between 1 and 5 stars.'; end if;

  -- At most 20 rating changes per account per hour
  if not public.rate_limit_hit('rate:event:' || uid::text, 20, 3600) then
    raise exception 'You are rating too fast. Try again in a few minutes.';
  end if;

  if not exists (
    select 1 from public.tickets t
     where t.event_id = p_event_id and t.user_id = uid and t.status = 'used'
  ) then
    raise exception 'Only attendees who were checked in can rate this event.';
  end if;

  insert into public.event_ratings (event_id, user_id, stars)
  values (p_event_id, uid, p_stars)
  on conflict (event_id, user_id)
  do update set stars = excluded.stars, updated_at = now();

  return jsonb_build_object('ok', true, 'stars', p_stars);
end;
$$;

-- Average and count per event. Returns no individual ratings.
create or replace function public.event_rating_summary(p_event_ids uuid[])
returns table (event_id uuid, average numeric, rating_count integer)
language sql stable security definer set search_path to 'public'
as $$
  select r.event_id,
         round(avg(r.stars)::numeric, 1) as average,
         count(*)::integer as rating_count
    from public.event_ratings r
   where r.event_id = any (p_event_ids)
   group by r.event_id;
$$;

grant execute on function public.rate_event(uuid, integer) to authenticated;
grant execute on function public.event_rating_summary(uuid[]) to anon, authenticated;
