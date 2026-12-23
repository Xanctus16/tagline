alter table public.event_waitlist add column if not exists email_sent_at timestamptz;
create index if not exists event_waitlist_email_pending_idx on public.event_waitlist (notified_at) where notified_at is not null and email_sent_at is null;
