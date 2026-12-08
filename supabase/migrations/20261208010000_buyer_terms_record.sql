-- Record the Terms and Privacy Policy version a ticket buyer agreed to, on the payment and the ticket.
alter table public.payments
  add column if not exists terms_version text,
  add column if not exists terms_accepted_at timestamptz;
alter table public.tickets
  add column if not exists terms_version text,
  add column if not exists terms_accepted_at timestamptz;
