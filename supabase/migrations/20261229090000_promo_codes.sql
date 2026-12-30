-- Promo codes for paid events. An organizer creates a code for one event: a percentage or a fixed
-- amount off the ticket price, with an optional maximum number of uses and an optional end date.
-- Tag Line's 3% platform fee is taken from the discounted amount actually paid.

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  code text not null check (code = upper(code) and char_length(code) between 3 and 20 and code ~ '^[A-Z0-9_-]+$'),
  kind text not null check (kind in ('percent', 'fixed')),
  amount integer not null check (amount > 0),
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  ends_at timestamptz,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (event_id, code),
  check (kind <> 'percent' or amount between 1 and 100)
);

alter table public.promo_codes enable row level security;

-- Organizers see and manage codes for their own events. Nobody else reads the table directly.
drop policy if exists promo_codes_organizer_all on public.promo_codes;
create policy promo_codes_organizer_all on public.promo_codes
  for all to authenticated
  using (exists (select 1 from public.events e where e.id = promo_codes.event_id
    and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))))
  with check (exists (select 1 from public.events e where e.id = promo_codes.event_id
    and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))));

-- Organizer: list codes for an event.
create or replace function public.list_promo_codes(p_event_id uuid)
returns table (id uuid, code text, kind text, amount integer, max_uses integer, used_count integer, ends_at timestamptz, active boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.events e
    where e.id = p_event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select p.id, p.code, p.kind, p.amount, p.max_uses, p.used_count, p.ends_at, p.active
    from public.promo_codes p
    where p.event_id = p_event_id
    order by p.created_at desc;
end;
$$;

-- Organizer: create a code. Codes are stored in capitals.
create or replace function public.create_promo_code(
  p_event_id uuid, p_code text, p_kind text, p_amount integer, p_max_uses integer, p_ends_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text := upper(regexp_replace(trim(coalesce(p_code, '')), '\s+', '', 'g'));
  new_id uuid;
begin
  if not exists (select 1 from public.events e
    where e.id = p_event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if clean !~ '^[A-Z0-9_-]{3,20}$' then
    raise exception 'Codes use 3 to 20 letters, numbers, - or _' using errcode = '22023';
  end if;
  insert into public.promo_codes (event_id, code, kind, amount, max_uses, ends_at, created_by)
  values (p_event_id, clean, p_kind, p_amount, p_max_uses, p_ends_at, (select auth.uid()))
  returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'That code already exists for this event' using errcode = '23505';
end;
$$;

-- Organizer: switch a code on or off.
create or replace function public.set_promo_code_active(p_promo_id uuid, p_active boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.promo_codes%rowtype;
begin
  select * into p from public.promo_codes where id = p_promo_id;
  if not found then return 'not_found'; end if;
  if not exists (select 1 from public.events e
    where e.id = p.event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid()))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.promo_codes set active = p_active where id = p_promo_id;
  return 'ok';
end;
$$;

-- Checkout: check a code against a ticket price. Does not use up the code.
-- Returns valid, the discount, the price to pay, and a reason when not valid.
create or replace function public.check_promo_code(p_event_id uuid, p_code text, p_price_naira numeric)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  p public.promo_codes%rowtype;
  clean text := upper(regexp_replace(trim(coalesce(p_code, '')), '\s+', '', 'g'));
  discount numeric;
begin
  select * into p from public.promo_codes where event_id = p_event_id and code = clean;
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'This code is not valid for this event.');
  end if;
  if not p.active then
    return jsonb_build_object('valid', false, 'reason', 'This code is no longer active.');
  end if;
  if p.ends_at is not null and p.ends_at < now() then
    return jsonb_build_object('valid', false, 'reason', 'This code has expired.');
  end if;
  if p.max_uses is not null and p.used_count >= p.max_uses then
    return jsonb_build_object('valid', false, 'reason', 'This code has been fully used.');
  end if;
  if p_price_naira is null or p_price_naira <= 0 then
    return jsonb_build_object('valid', false, 'reason', 'This ticket is free, so no code is needed.');
  end if;
  discount := case when p.kind = 'percent' then round(p_price_naira * p.amount / 100.0)
                   else least(p.amount, p_price_naira) end;
  return jsonb_build_object(
    'valid', true,
    'code', p.code,
    'discount', discount,
    'final_price', p_price_naira - discount
  );
end;
$$;

revoke all on function public.list_promo_codes(uuid) from public, anon;
revoke all on function public.create_promo_code(uuid, text, text, integer, integer, timestamptz) from public, anon;
revoke all on function public.set_promo_code_active(uuid, boolean) from public, anon;
revoke all on function public.check_promo_code(uuid, text, numeric) from public, anon;
grant execute on function public.list_promo_codes(uuid) to authenticated;
grant execute on function public.create_promo_code(uuid, text, text, integer, integer, timestamptz) to authenticated;
grant execute on function public.set_promo_code_active(uuid, boolean) to authenticated;
grant execute on function public.check_promo_code(uuid, text, numeric) to authenticated;
