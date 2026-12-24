-- Paid votes: each payment is recorded before Paystack, and votes are added after it is confirmed.
-- Idempotent. Already applied to the live project as migration paid_votes_payments.
create table if not exists public.vote_payments (
  reference text primary key,
  event_id uuid not null,
  award_id uuid not null,
  contestant_id uuid not null,
  voter_id uuid not null,
  votes_count integer not null check (votes_count between 1 and 100),
  amount_kobo integer not null check (amount_kobo > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'needs_review')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists vote_payments_voter_idx on public.vote_payments (voter_id);

alter table public.vote_payments enable row level security;
drop policy if exists vote_payments_read_own on public.vote_payments;
create policy vote_payments_read_own on public.vote_payments
  for select to authenticated using (voter_id = (select auth.uid()));

create or replace function public.vote_payment_status(p_reference text)
returns text
language sql stable security definer set search_path to 'public'
as $$
  select vp.status from public.vote_payments vp
  where vp.reference = p_reference and vp.voter_id = (select auth.uid());
$$;
revoke execute on function public.vote_payment_status(text) from public, anon;
grant execute on function public.vote_payment_status(text) to authenticated;
