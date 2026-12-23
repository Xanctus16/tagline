-- Transfer requests: stop revealing which emails or nicknames have accounts, and rate-limit requests per sender.
-- Unknown recipients and recipients who already hold a pass get the same message, so the lookup cannot be used to
-- check which accounts exist. Sender-side problems (not your pass, event closed, etc.) keep their specific messages.

create or replace function public.request_ticket_transfer(p_ticket_id text, p_recipient text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  tk record;
  ev record;
  rcpt uuid;
  tr_id uuid;
  sender_name text;
  generic_msg constant text := 'We could not send that request. Check the email or nickname and try again.';
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;

  -- At most 20 transfer requests per sender per hour
  if not public.rate_limit_hit('transfer:req:' || uid::text, 20, 3600) then
    return jsonb_build_object('ok', false, 'error', 'Too many transfer requests. Try again later.');
  end if;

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
  if rcpt is null then return jsonb_build_object('ok', false, 'error', generic_msg); end if;
  if rcpt = uid then return jsonb_build_object('ok', false, 'error', 'You cannot transfer a pass to yourself.'); end if;
  if exists (select 1 from public.tickets where event_id = tk.event_id and user_id = rcpt and status = 'valid') then
    return jsonb_build_object('ok', false, 'error', generic_msg);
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
end $function$;
