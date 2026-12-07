-- When the ticket email (with the QR code) was sent. Stops duplicate emails on retries.
alter table public.tickets add column if not exists email_sent_at timestamptz;
