-- Anonymous visitors may read only the public columns of organizer profiles (not is_admin).
revoke select on public.profiles from anon;
grant select (id, role, nickname, name, campus, verified, bio, avatar_url) on public.profiles to anon;
