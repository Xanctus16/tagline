-- Sign-up can no longer grant organizer access or verification.
-- Organizer requests are recorded and approved by an admin.
alter table public.profiles add column if not exists organizer_requested boolean not null default false;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Everyone starts as a regular user, unverified. Organizer access is granted by an admin.
  insert into public.profiles (id, role, nickname, name, campus, verified, organizer_requested)
  values (
    new.id,
    'user',
    nullif(new.raw_user_meta_data->>'nickname', ''),
    nullif(new.raw_user_meta_data->>'name', ''),
    nullif(new.raw_user_meta_data->>'campus', ''),
    false,
    coalesce(new.raw_user_meta_data->>'organizer_request', '') = 'true'
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Trigger-only function: nothing should call it over the API.
revoke execute on function public.check_free_ticket_limit() from public, anon, authenticated;
-- RLS policies need is_admin() for signed-in users, but anonymous visitors do not.
revoke execute on function public.is_admin() from public, anon;
