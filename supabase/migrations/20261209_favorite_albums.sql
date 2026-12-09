-- =========================================================
-- Top 5: favourite albums on each profile
-- =========================================================
-- Added 2026-12-09. Safe to re-run. Already included in schema.sql and
-- prisma/rls-and-seed.sql; run this file alone on an existing database.

-- Top 5: each member's favourite albums, in order (position 1 → 5).
create table if not exists public.favorite_albums (
  user_id uuid not null references public.profiles (id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  album_id uuid not null references public.albums (id) on delete cascade,
  primary key (user_id, position),
  unique (user_id, album_id)
);

alter table public.favorite_albums enable row level security;

-- Public read (shown on profiles); members only touch their own list.
drop policy if exists "favorite albums are viewable by everyone" on public.favorite_albums;
create policy "favorite albums are viewable by everyone" on public.favorite_albums
  for select using (true);

drop policy if exists "users add their own favorites" on public.favorite_albums;
create policy "users add their own favorites" on public.favorite_albums
  for insert with check (auth.uid() = user_id);

drop policy if exists "users remove their own favorites" on public.favorite_albums;
create policy "users remove their own favorites" on public.favorite_albums
  for delete using (auth.uid() = user_id);

-- Replaces the caller's whole Top 5 in one transaction, so adding,
-- removing and reordering never trip over the (user, position) or
-- (user, album) uniqueness halfway through. Runs as the caller: the
-- policies above still apply. Duplicates and anything past 5 are dropped.
create or replace function public.set_favorite_albums(album_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  delete from public.favorite_albums where user_id = auth.uid();
  insert into public.favorite_albums (user_id, position, album_id)
  select auth.uid(), row_number() over (order by first_pos), album_id
  from (
    select album_id, min(pos) as first_pos
    from unnest(album_ids) with ordinality as t(album_id, pos)
    where album_id is not null
    group by album_id
  ) deduped
  order by first_pos
  limit 5;
end;
$$;
