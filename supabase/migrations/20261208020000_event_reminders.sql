-- Marks when the one-day-before reminder was sent for a ticket.
alter table public.tickets add column if not exists reminder_sent_at timestamptz;
