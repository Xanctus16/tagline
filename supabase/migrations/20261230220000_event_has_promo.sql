-- Lets the event page show the promo box only when the organizer has an active code.
-- Returns yes or no only: it never shows the codes themselves.
create or replace function public.event_has_promo(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.promo_codes
     where event_id = p_event_id
       and active
       and (ends_at is null or ends_at > now())
       and (max_uses is null or used_count < max_uses)
  );
$$;

grant execute on function public.event_has_promo(uuid) to anon, authenticated;
