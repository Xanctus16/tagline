-- Organizer status on profiles. Existing organizers and admins are grandfathered as approved.
alter table public.profiles
  add column if not exists organizer_status text not null default 'none'
    check (organizer_status in ('none', 'pending', 'approved', 'rejected'));

update public.profiles set organizer_status = 'approved'
  where (role in ('organizer', 'admin') or verified = true) and organizer_status = 'none';
update public.profiles set organizer_status = 'pending'
  where organizer_requested = true and organizer_status = 'none';

alter table public.profiles drop column if exists organizer_requested;

-- Everyone starts as 'none'. Applications are made through the verification form.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role, nickname, name, campus, verified, organizer_status)
  values (
    new.id,
    'user',
    nullif(new.raw_user_meta_data->>'nickname', ''),
    nullif(new.raw_user_meta_data->>'name', ''),
    nullif(new.raw_user_meta_data->>'campus', ''),
    false,
    'none'
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Clients cannot change organizer status, just like role and verification.
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (new.role is distinct from old.role
      or new.verified is distinct from old.verified
      or new.is_admin is distinct from old.is_admin
      or new.organizer_status is distinct from old.organizer_status)
     and auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can change roles, verification, admin access or organizer status';
  end if;
  return new;
end $$;

-- One row per verification application.
create table if not exists public.organizer_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  host_type text not null check (host_type in ('student', 'brand', 'independent')),
  credential_type text not null check (credential_type in (
    'student_id', 'faculty_id', 'departmental_id', 'executive_id',
    'cac_certificate', 'association_id', 'other_registered_id')),
  org_name text not null check (char_length(org_name) between 2 and 120),
  applicant_phone text,
  documents text[] not null default '{}',
  consent_given_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  delete_after timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists organizer_applications_user_idx on public.organizer_applications (user_id);
create index if not exists organizer_applications_pending_idx on public.organizer_applications (created_at) where status = 'pending';

alter table public.organizer_applications enable row level security;

drop policy if exists "applicant submits own application" on public.organizer_applications;
create policy "applicant submits own application" on public.organizer_applications
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and reviewed_at is null and reviewed_by is null);

drop policy if exists "applicant reads own application" on public.organizer_applications;
create policy "applicant reads own application" on public.organizer_applications
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "admins read applications" on public.organizer_applications;
create policy "admins read applications" on public.organizer_applications
  for select to authenticated
  using (public.is_admin());

drop policy if exists "admins review applications" on public.organizer_applications;
create policy "admins review applications" on public.organizer_applications
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.organizer_applications from anon;

-- Private document bucket: PDF, JPG or PNG, 5 MB per file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('organizer-docs', 'organizer-docs', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

drop policy if exists "organizer docs: owner uploads" on storage.objects;
create policy "organizer docs: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'organizer-docs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "organizer docs: admins read" on storage.objects;
create policy "organizer docs: admins read" on storage.objects
  for select to authenticated
  using (bucket_id = 'organizer-docs' and public.is_admin());
