-- When someone joins a sold-out waitlist, add a notification row so it shows in the bell
-- and survives a refresh. Only written when the person is newly added to the list.

create or replace function public.join_waitlist(p_event_id uuid, p_tier_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ev record;
  tier jsonb;
  tier_limit integer;
  sold integer;
  added integer;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into ev from public.events where id = p_event_id and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'This event is not available.'); end if;
  if ev.starts_at is not null and ev.starts_at < now() then return jsonb_build_object('ok', false, 'error', 'This event has ended.'); end if;
  if jsonb_typeof(ev.tiers) = 'array' then
    select t into tier from jsonb_array_elements(ev.tiers) t where btrim(t->>'name') = btrim(coalesce(p_tier_name, '')) limit 1;
  end if;
  if tier is null then return jsonb_build_object('ok', false, 'error', 'Ticket type not found.'); end if;
  tier_limit := nullif(tier->>'limit', '')::integer;
  if tier_limit is null then return jsonb_build_object('ok', false, 'error', 'This ticket type is not sold out.'); end if;
  select count(*) into sold from public.tickets
    where event_id = p_event_id and tier_name = tier->>'name' and status in ('valid','used','pending_payment');
  if sold < tier_limit then return jsonb_build_object('ok', false, 'error', 'This ticket type is not sold out.'); end if;

  insert into public.event_waitlist (event_id, tier_name, profile_id) values (p_event_id, tier->>'name', uid)
    on conflict do nothing;
  get diagnostics added = row_count;

  if added > 0 then
    insert into public.notifications (profile_id, kind, title, body, link)
    values (
      uid,
      'waitlist',
      'On the waitlist',
      left(coalesce(ev.name, 'This event') || ' · ' || (tier->>'name') || '. We will tell you if a pass is released.', 300),
      'event.html?id=' || p_event_id::text
    );
  end if;

  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.join_waitlist(uuid, text) from public, anon;
grant execute on function public.join_waitlist(uuid, text) to authenticated;
