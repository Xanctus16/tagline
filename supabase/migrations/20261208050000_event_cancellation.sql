-- Event cancellation: an organizer requests it, an admin verifies it.
alter table public.events
  add column if not exists cancel_requested_at timestamptz,
  add column if not exists cancel_reason text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid;
