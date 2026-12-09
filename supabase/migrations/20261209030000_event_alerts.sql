-- Upcoming-event alerts: email digest (opt-in) and browser push (opt-in per device).

create table if not exists public.notification_prefs (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  email_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
create policy "own prefs read" on public.notification_prefs
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "own prefs insert" on public.notification_prefs
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy "own prefs update" on public.notification_prefs
  for update to authenticated using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy "own subscriptions read" on public.push_subscriptions
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "own subscriptions insert" on public.push_subscriptions
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy "own subscriptions delete" on public.push_subscriptions
  for delete to authenticated using (profile_id = (select auth.uid()));

-- One record per event and channel, so nobody is alerted twice about the same event.
create table if not exists public.event_alert_sent (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  channel text not null check (channel in ('push', 'email')),
  sent_at timestamptz not null default now(),
  primary key (profile_id, event_id, channel)
);
alter table public.event_alert_sent enable row level security;
revoke all on public.event_alert_sent from anon, authenticated;
