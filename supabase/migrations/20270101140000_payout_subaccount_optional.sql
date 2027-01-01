-- Payouts no longer use a per-organizer subaccount (one Paystack account now). Saving bank details
-- does not create one, so the column must be allowed to be empty. Existing values are kept.
alter table public.organizer_payouts alter column subaccount_code drop not null;
