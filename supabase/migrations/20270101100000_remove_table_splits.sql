-- Friend splits are removed. Table passes are paid in full by the table leader.
-- Not applied to the live database yet: needs approval first.
drop function if exists public.accept_table_split(uuid);
drop function if exists public.decline_table_split(uuid);
drop function if exists public.cancel_table_split(uuid);
drop table if exists public.ticket_splits;
alter table public.tickets drop column if exists pass_label;
