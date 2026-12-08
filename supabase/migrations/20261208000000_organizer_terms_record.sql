-- Record when an organizer accepted the Terms and Privacy Policy, and which version.
alter table public.organizer_applications
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text;
