-- Indexes for foreign keys that were missing one (found by the Supabase performance advisor).
create index if not exists payments_event_id_idx on public.payments (event_id);
create index if not exists payments_user_id_idx on public.payments (user_id);
create index if not exists organizer_applications_reviewed_by_idx on public.organizer_applications (reviewed_by);
create index if not exists organizer_document_access_admin_id_idx on public.organizer_document_access (admin_id);
create index if not exists organizer_document_access_application_id_idx on public.organizer_document_access (application_id);
create index if not exists password_resets_user_id_idx on public.password_resets (user_id);
