-- ===== Table passes: buyer holds every seat, then splits passes to friends who accept =====
-- Not applied yet. Needs approval before it runs on the live project.

alter table public.tickets add column if not exists pass_label text;

create table if not exists public.ticket_splits (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null references public.tickets(id) on delete cascade,
  table_id uuid not null,
  from_user uuid not null,
  to_user uuid not null,
  split_no integer not null check (split_no >= 1),
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (table_id, split_no)
);
-- One open request per pass, and one accepted holder at a time per pass.
create unique index if not exists ticket_splits_one_pending_idx on public.ticket_splits (ticket_id) where status = 'pending';
create unique index if not exists ticket_splits_one_accepted_idx on public.ticket_splits (ticket_id) where status = 'accepted';
create index if not exists ticket_splits_from_idx on public.ticket_splits (from_user);
create index if not exists ticket_splits_to_idx on public.ticket_splits (to_user);

alter table public.ticket_splits enable row level security;
drop policy if exists ticket_splits_read_party on public.ticket_splits;
create policy ticket_splits_read_party on public.ticket_splits for select to authenticated
  using (from_user = (select auth.uid()) or to_user = (select auth.uid()));
-- Rows are written only by the request-table-split edge function (service role) and the RPCs below.

-- Friend accepts a split: the pass moves to them and is labelled "split N".
create or replace function public.accept_table_split(p_split_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sp record;
  tk record;
  my_name text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into sp from public.ticket_splits where id = p_split_id and to_user = uid and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'This split is no longer open.'); end if;
  select * into tk from public.tickets where id = sp.ticket_id for update;
  if not found or tk.user_id <> sp.from_user or tk.status <> 'valid' then
    update public.ticket_splits set status = 'cancelled', resolved_at = now() where id = sp.id;
    return jsonb_build_object('ok', false, 'error', 'This pass can no longer be split.');
  end if;
  if exists (select 1 from public.tickets where event_id = tk.event_id and user_id = uid and status = 'valid') then
    return jsonb_build_object('ok', false, 'error', 'You already have a pass for this event.');
  end if;
  select coalesce(nullif(btrim(name), ''), nullif(btrim(nickname), ''), 'Attendee') into my_name from public.profiles where id = uid;
  update public.tickets set user_id = uid, user_name = left(my_name, 120), pass_label = 'split ' || sp.split_no
    where id = tk.id;
  update public.ticket_splits set status = 'accepted', resolved_at = now() where id = sp.id;
  insert into public.notifications (profile_id, kind, title, body, link)
  values (sp.from_user, 'split_accepted', 'Split accepted', my_name || ' accepted split ' || sp.split_no || '.', 'ticket.html');
  return jsonb_build_object('ok', true);
end $$;

-- Friend declines a split: the pass stays with the buyer.
create or replace function public.decline_table_split(p_split_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sp record;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into sp from public.ticket_splits where id = p_split_id and to_user = uid and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'This split is no longer open.'); end if;
  update public.ticket_splits set status = 'declined', resolved_at = now() where id = sp.id;
  insert into public.notifications (profile_id, kind, title, body, link)
  values (sp.from_user, 'split_declined', 'Split declined', 'Your split was not accepted. The pass is still yours.', 'ticket.html');
  return jsonb_build_object('ok', true);
end $$;

-- Buyer cancels a split at any time until the pass is checked in.
-- Pending: the request is withdrawn. Accepted: the pass comes back to the buyer.
create or replace function public.cancel_table_split(p_split_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  sp record;
  tk record;
  buyer_name text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into sp from public.ticket_splits
    where id = p_split_id and from_user = uid and status in ('pending','accepted') for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'This split is no longer open.'); end if;

  if sp.status = 'accepted' then
    select * into tk from public.tickets where id = sp.ticket_id for update;
    if found and tk.status = 'valid' and tk.user_id = sp.to_user then
      select coalesce(nullif(btrim(name), ''), nullif(btrim(nickname), ''), 'Attendee') into buyer_name
        from public.profiles where id = uid;
      update public.tickets set user_id = uid, user_name = left(buyer_name, 120), pass_label = 'buyer'
        where id = tk.id;
    else
      return jsonb_build_object('ok', false, 'error', 'This pass has been checked in and cannot be taken back.');
    end if;
    insert into public.notifications (profile_id, kind, title, body, link)
    values (sp.to_user, 'split_cancelled', 'Split cancelled', 'The buyer cancelled your split pass.', 'ticket.html');
  end if;

  update public.ticket_splits set status = 'cancelled', resolved_at = now() where id = sp.id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.accept_table_split(uuid) from public, anon;
revoke execute on function public.decline_table_split(uuid) from public, anon;
revoke execute on function public.cancel_table_split(uuid) from public, anon;
grant execute on function public.accept_table_split(uuid) to authenticated;
grant execute on function public.decline_table_split(uuid) to authenticated;
grant execute on function public.cancel_table_split(uuid) to authenticated;
