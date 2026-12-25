-- Lets door devices fetch only tickets that changed since their last refresh.
alter table public.tickets add column if not exists updated_at timestamptz not null default now();

create index if not exists tickets_event_updated_idx on public.tickets (event_id, updated_at);

create or replace function public.tickets_set_updated_at()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tickets_set_updated_at on public.tickets;
create trigger tickets_set_updated_at
  before update on public.tickets
  for each row execute function public.tickets_set_updated_at();
