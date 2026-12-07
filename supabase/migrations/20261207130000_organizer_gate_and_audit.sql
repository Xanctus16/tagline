-- True only for approved organizers (and admins). Used by the database rules below.
create or replace function public.is_approved_organizer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (p.role = 'organizer' and p.organizer_status = 'approved') or p.is_admin
       from public.profiles p where p.id = auth.uid()),
    false);
$$;
revoke execute on function public.is_approved_organizer() from public, anon;

-- Creating events requires approval, not just the organizer label.
drop policy if exists events_insert_organizers on public.events;
create policy events_insert_organizers on public.events
  for insert to authenticated
  with check (
    submitted_by = (select auth.uid())
    and (organizer_id is null or organizer_id = (select auth.uid()))
    and status = any (array['approved'::text, 'pending'::text])
    and public.is_approved_organizer()
  );

-- Scanning and updating tickets requires approval as well.
drop policy if exists tickets_update_by_organizer on public.tickets;
create policy tickets_update_by_organizer on public.tickets
  for update to authenticated
  using (
    status = any (array['pending_payment'::text, 'valid'::text])
    and public.is_approved_organizer()
    and exists (select 1 from public.events e where e.id = tickets.event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid())))
  )
  with check (
    status = any (array['valid'::text, 'used'::text, 'cancelled'::text])
    and exists (select 1 from public.events e where e.id = tickets.event_id
      and (e.submitted_by = (select auth.uid()) or e.organizer_id = (select auth.uid())))
  );

-- Who opened which document, and when. Only the server writes to this table.
create table if not exists public.organizer_document_access (
  id bigserial primary key,
  application_id uuid not null references public.organizer_applications(id) on delete cascade,
  admin_id uuid not null references public.profiles(id),
  accessed_at timestamptz not null default now()
);
alter table public.organizer_document_access enable row level security;
revoke all on public.organizer_document_access from anon, authenticated;
grant select, insert on public.organizer_document_access to service_role;

-- The server (service role) needs full access to applications and profile status updates.
grant select, insert, update, delete on public.organizer_applications to service_role;
grant select, update on public.profiles to service_role;
