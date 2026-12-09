-- Free events: the organizer pays a listing fee (NGN 5,000) through Paystack before the event
-- is created. The event row is only written after the payment is confirmed (paystack-webhook).

create table if not exists public.event_listing_payments (
  reference text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  draft jsonb not null,
  amount_kobo integer not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'needs_review')),
  event_id uuid references public.events(id) on delete set null,
  paid_at timestamptz,
  refund_status text,
  refund_reference text,
  refund_requested_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.event_listing_payments enable row level security;
revoke all on public.event_listing_payments from anon, authenticated;

alter table public.events
  add column if not exists listing_fee_reference text unique,
  add column if not exists listing_fee_refunded_at timestamptz;

-- True when the event has at least one ticket type and every ticket type is free.
create or replace function public.is_free_event(p_tiers jsonb)
returns boolean
language sql
immutable
as $$
  select jsonb_typeof(p_tiers) = 'array'
    and jsonb_array_length(p_tiers) > 0
    and not exists (
      select 1 from jsonb_array_elements(p_tiers) t
      where coalesce((t->>'price')::numeric, 0) > 0
    );
$$;

-- Organizers insert pending events only. Free events must come through start-free-event,
-- which charges the listing fee, so they cannot be inserted here. Approval is an admin step.
drop policy if exists events_insert_organizers on public.events;
create policy events_insert_organizers on public.events
  for insert to authenticated
  with check (
    submitted_by = (select auth.uid())
    and (organizer_id is null or organizer_id = (select auth.uid()))
    and status = 'pending'
    and listing_fee_reference is null
    and not coalesce(public.is_free_event(tiers), false)
    and private.is_approved_organizer()
  );
