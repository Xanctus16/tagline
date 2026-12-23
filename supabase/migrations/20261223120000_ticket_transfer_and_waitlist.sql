-- ===== Ticket transfer =====
create table if not exists public.ticket_transfers (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null references public.tickets(id) on delete cascade,
  from_user uuid not null,
  to_user uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists ticket_transfers_one_pending_idx on public.ticket_transfers (ticket_id) where status = 'pending';
create index if not exists ticket_transfers_from_idx on public.ticket_transfers (from_user);
create index if not exists ticket_transfers_to_idx on public.ticket_transfers (to_user);
alter table public.ticket_transfers enable row level security;
drop policy if exists ticket_transfers_read_party on public.ticket_transfers;
create policy ticket_transfers_read_party on public.ticket_transfers for select to authenticated
  using (from_user = (select auth.uid()) or to_user = (select auth.uid()));

create or replace function public.request_ticket_transfer(p_ticket_id text, p_recipient text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  tk record;
  ev record;
  rcpt uuid;
  tr_id uuid;
  sender_name text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into tk from public.tickets where id = p_ticket_id and user_id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'Pass not found.'); end if;
  if tk.status <> 'valid' then return jsonb_build_object('ok', false, 'error', 'Only valid passes can be transferred.'); end if;
  select starts_at, id into ev from public.events where id = tk.event_id;
  if ev.starts_at is not null and ev.starts_at < now() + interval '2 hours' then
    return jsonb_build_object('ok', false, 'error', 'Transfers close 2 hours before the event.');
  end if;

  select u.id into rcpt from auth.users u where lower(u.email) = lower(btrim(p_recipient)) limit 1;
  if rcpt is null then
    select p.id into rcpt from public.profiles p where lower(p.nickname) = lower(btrim(p_recipient)) limit 1;
  end if;
  if rcpt is null then return jsonb_build_object('ok', false, 'error', 'No Tag Line account found for that email or nickname.'); end if;
  if rcpt = uid then return jsonb_build_object('ok', false, 'error', 'You cannot transfer a pass to yourself.'); end if;
  if exists (select 1 from public.tickets where event_id = tk.event_id and user_id = rcpt and status = 'valid') then
    return jsonb_build_object('ok', false, 'error', 'That person already has a pass for this event.');
  end if;

  begin
    insert into public.ticket_transfers (ticket_id, from_user, to_user) values (tk.id, uid, rcpt) returning id into tr_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'This pass already has a transfer waiting.');
  end;

  select coalesce(nullif(btrim(name), ''), nullif(btrim(nickname), ''), 'Someone') into sender_name from public.profiles where id = uid;
  insert into public.notifications (profile_id, kind, title, body, link)
  values (rcpt, 'transfer_request', 'Pass transfer request',
          sender_name || ' wants to send you a pass.', 'ticket.html?transfer=' || tr_id::text);
  return jsonb_build_object('ok', true, 'transfer_id', tr_id);
end $$;

create or replace function public.accept_ticket_transfer(p_transfer_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  tr record;
  tk record;
  ev record;
  my_name text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into tr from public.ticket_transfers where id = p_transfer_id and to_user = uid and status = 'pending';
  if not found then return jsonb_build_object('ok', false, 'error', 'This transfer is no longer open.'); end if;
  select * into tk from public.tickets where id = tr.ticket_id for update;
  if not found or tk.user_id <> tr.from_user or tk.status <> 'valid' then
    update public.ticket_transfers set status = 'cancelled', resolved_at = now() where id = tr.id;
    return jsonb_build_object('ok', false, 'error', 'This pass can no longer be transferred.');
  end if;
  select starts_at into ev from public.events where id = tk.event_id;
  if ev.starts_at is not null and ev.starts_at < now() + interval '2 hours' then
    return jsonb_build_object('ok', false, 'error', 'Transfers close 2 hours before the event.');
  end if;
  select coalesce(nullif(btrim(name), ''), nullif(btrim(nickname), ''), 'Attendee') into my_name from public.profiles where id = uid;
  update public.tickets set user_id = uid, user_name = left(my_name, 120) where id = tk.id;
  update public.ticket_transfers set status = 'accepted', resolved_at = now() where id = tr.id;
  insert into public.notifications (profile_id, kind, title, body, link)
  values (tr.from_user, 'transfer_accepted', 'Pass transfer accepted', my_name || ' accepted your pass.', 'ticket.html');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.resolve_ticket_transfer(p_transfer_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  tr record;
  new_status text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into tr from public.ticket_transfers where id = p_transfer_id and status = 'pending'
    and (from_user = uid or to_user = uid);
  if not found then return jsonb_build_object('ok', false, 'error', 'This transfer is no longer open.'); end if;
  if p_action = 'cancel' and tr.from_user = uid then new_status := 'cancelled';
  elsif p_action = 'decline' and tr.to_user = uid then new_status := 'declined';
  else return jsonb_build_object('ok', false, 'error', 'Not allowed.'); end if;
  update public.ticket_transfers set status = new_status, resolved_at = now() where id = tr.id;
  if new_status = 'declined' then
    insert into public.notifications (profile_id, kind, title, body, link)
    values (tr.from_user, 'transfer_declined', 'Pass transfer declined', 'Your transfer was not accepted. Your pass still works.', 'ticket.html');
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.request_ticket_transfer(text, text) from public, anon;
revoke execute on function public.accept_ticket_transfer(uuid) from public, anon;
revoke execute on function public.resolve_ticket_transfer(uuid, text) from public, anon;
grant execute on function public.request_ticket_transfer(text, text) to authenticated;
grant execute on function public.accept_ticket_transfer(uuid) to authenticated;
grant execute on function public.resolve_ticket_transfer(uuid, text) to authenticated;

-- ===== Waitlist =====
create table if not exists public.event_waitlist (
  event_id uuid not null references public.events(id) on delete cascade,
  tier_name text not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  primary key (event_id, tier_name, profile_id)
);
create index if not exists event_waitlist_profile_idx on public.event_waitlist (profile_id);
alter table public.event_waitlist enable row level security;
drop policy if exists event_waitlist_read_own on public.event_waitlist;
create policy event_waitlist_read_own on public.event_waitlist for select to authenticated
  using (profile_id = (select auth.uid()));
drop policy if exists event_waitlist_delete_own on public.event_waitlist;
create policy event_waitlist_delete_own on public.event_waitlist for delete to authenticated
  using (profile_id = (select auth.uid()));

create or replace function public.join_waitlist(p_event_id uuid, p_tier_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ev record;
  tier jsonb;
  tier_limit integer;
  sold integer;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into ev from public.events where id = p_event_id and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'This event is not available.'); end if;
  if ev.starts_at is not null and ev.starts_at < now() then return jsonb_build_object('ok', false, 'error', 'This event has ended.'); end if;
  if jsonb_typeof(ev.tiers) = 'array' then
    select t into tier from jsonb_array_elements(ev.tiers) t where btrim(t->>'name') = btrim(coalesce(p_tier_name, '')) limit 1;
  end if;
  if tier is null then return jsonb_build_object('ok', false, 'error', 'Ticket type not found.'); end if;
  tier_limit := nullif(tier->>'limit', '')::integer;
  if tier_limit is null then return jsonb_build_object('ok', false, 'error', 'This ticket type is not sold out.'); end if;
  select count(*) into sold from public.tickets
    where event_id = p_event_id and tier_name = tier->>'name' and status in ('valid','used','pending_payment');
  if sold < tier_limit then return jsonb_build_object('ok', false, 'error', 'This ticket type is not sold out.'); end if;
  insert into public.event_waitlist (event_id, tier_name, profile_id) values (p_event_id, tier->>'name', uid)
    on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.leave_waitlist(p_event_id uuid, p_tier_name text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  delete from public.event_waitlist where event_id = p_event_id and tier_name = p_tier_name and profile_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.join_waitlist(uuid, text) from public, anon;
revoke execute on function public.leave_waitlist(uuid, text) from public, anon;
grant execute on function public.join_waitlist(uuid, text) to authenticated;
grant execute on function public.leave_waitlist(uuid, text) to authenticated;

-- When a paid or free pass stops counting (refunded or cancelled), tell the first person waiting for that tier.
create or replace function public.notify_waitlist_on_release()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  w record;
  ev_name text;
begin
  if old.status in ('valid','pending_payment') and new.status in ('refunded','cancelled') and new.event_id is not null then
    select * into w from public.event_waitlist
      where event_id = new.event_id and tier_name = new.tier_name and notified_at is null
      order by created_at limit 1 for update skip locked;
    if found then
      update public.event_waitlist set notified_at = now()
        where event_id = w.event_id and tier_name = w.tier_name and profile_id = w.profile_id;
      select coalesce(name, title, 'an event') into ev_name from public.events where id = new.event_id;
      insert into public.notifications (profile_id, kind, title, body, link)
      values (w.profile_id, 'waitlist_open', 'A pass is available',
              new.tier_name || ' pass for ' || ev_name || ' is available. Claim it now.', 'index.html');
    end if;
  end if;
  return new;
end $$;

drop trigger if exists tickets_waitlist_release on public.tickets;
create trigger tickets_waitlist_release after update of status on public.tickets
  for each row execute function public.notify_waitlist_on_release();

revoke execute on function public.notify_waitlist_on_release() from public, anon, authenticated;
