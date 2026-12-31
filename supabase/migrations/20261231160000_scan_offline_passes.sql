-- ===== Scanner: approved volunteers can download an event's passes for offline check-in =====
-- Not applied yet. Needs approval before it runs on the live project.
-- Tickets are readable by the owner and organizer only (RLS). A scanner who can scan the event
-- gets just the fields offline check-in needs, and nothing for events they cannot scan.

create or replace function public.scan_offline_passes(p_event_id uuid)
returns table (
  id text,
  status text,
  tier_name text,
  user_name text,
  price numeric,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.status, t.tier_name, t.user_name, t.price, t.updated_at
  from public.tickets t
  where t.event_id = p_event_id
    and public.can_scan_event(p_event_id);
$$;

revoke all on function public.scan_offline_passes(uuid) from public, anon;
grant execute on function public.scan_offline_passes(uuid) to authenticated;
