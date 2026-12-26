-- Lets a signed-in person delete their own account.
-- Personal data goes: the profile (and, through cascades, notifications, preferences,
-- push subscriptions, waitlist entries, alert records and applications), follows,
-- and the login itself.
-- Records the business depends on stay: tickets, payments, table seats, votes and
-- transfers keep their IDs, but names on them are replaced.
-- Organizer and admin accounts are refused here, because payouts and events depend on them.
create or replace function public.delete_my_account()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
  p record;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'Sign in first.');
  end if;

  select * into p from public.profiles where id = uid;
  if found and (p.is_admin or p.role = 'organizer' or p.organizer_status = 'approved') then
    return jsonb_build_object('ok', false, 'error', 'Organizer and admin accounts cannot be deleted here. Contact support first.');
  end if;

  update public.tickets set user_name = 'Deleted user' where user_id = uid;
  update public.ticket_table_members set display_name = 'Deleted user' where profile_id = uid;
  update public.ticket_transfers set status = 'cancelled', resolved_at = now()
    where status = 'pending' and (from_user = uid or to_user = uid);

  delete from public.follows where user_id = uid;
  delete from public.profiles where id = uid;
  delete from auth.users where id = uid;

  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
