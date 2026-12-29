-- Promo codes at checkout.
-- A payment records which code (if any) it used and the discount in kobo.
-- The code's used_count goes up only after Paystack confirms the payment (called from the webhook).

alter table public.payments
  add column if not exists promo_code_id uuid references public.promo_codes(id) on delete set null,
  add column if not exists discount_kobo integer not null default 0;

-- Counts one use of a code, only while it still has uses left. Called by the webhook after a paid charge.
create or replace function public.redeem_promo_code(p_promo_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  update public.promo_codes
     set used_count = used_count + 1
   where id = p_promo_id
     and (max_uses is null or used_count < max_uses)
  returning true;
$$;

revoke all on function public.redeem_promo_code(uuid) from public, anon, authenticated;
