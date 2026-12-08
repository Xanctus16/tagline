-- Refund tracking on payments. Refunds are off until PAYSTACK_REFUNDS_ENABLED is "true".
alter table public.payments
  add column if not exists refund_status text,
  add column if not exists refund_amount_kobo integer,
  add column if not exists refund_requested_at timestamptz,
  add column if not exists refund_reference text,
  add column if not exists refund_due_at timestamptz;
