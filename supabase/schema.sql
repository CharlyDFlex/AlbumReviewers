-- AlbumReviewers — Supabase schema (v1 / test version)
-- Run this whole file once in the Supabase SQL Editor (Project -> SQL Editor -> New query).
-- Safe to re-run: everything is guarded with IF NOT EXISTS / OR REPLACE / DROP POLICY IF EXISTS.
--
-- This is the all-in-one path (README "Option A"). Prefer Prisma instead
-- (README "Option B")? Use prisma/schema.prisma + prisma/rls-and-seed.sql,
-- which produce the exact same schema — don't run both against the same DB.

create extension if not exists "pgcrypto";

-- =========================================================
-- TABLES
-- =========================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  display_name text,
  avatar_url text,
  bio text,
  -- 'discjockey': trusted members, given the role by hand in the
  -- dashboard. They can add albums from /albums/nouveau and remove any
  -- review or reply (see "Moderation" below).
  role text not null default 'user' check (role in ('user', 'discjockey')),
  created_at timestamptz not null default now()
);

-- Adds the column for a database that ran this file before `role` existed;
-- a no-op (both statements skip) on a fresh install where the column
-- above already has it.
alter table public.profiles add column if not exists role text not null default 'user';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_role_check') then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('user', 'discjockey'));
  end if;
end $$;

create table if not exists public.artists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  artist_id uuid not null references public.artists (id) on delete cascade,
  title text not null,
  cover_url text,
  release_date date,
  description text,
  genre text,
  -- Denormalized rating aggregates, kept in sync by the
  -- update_album_rating_stats trigger below. Plain columns (rather than a
  -- view) so every catalog sort — including "popularity" — can use a
  -- single indexed ORDER BY and paginate with .range() like any other
  -- column; a view can't be embedded/ordered-by through PostgREST without
  -- a real foreign key, which views can't have.
  ratings_count integer not null default 0,
  avg_rating numeric(3, 2),
  created_at timestamptz not null default now()
);

create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albums (id) on delete cascade,
  track_number int not null,
  title text not null,
  duration_seconds int,
  unique (album_id, track_number)
);

-- One rating/review per user per album (edit-in-place, mirrors a Letterboxd film rating).
create table if not exists public.album_ratings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  rating numeric(2, 1) check (rating >= 0.5 and rating <= 5 and rating * 2 = round(rating * 2)),
  review text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, album_id)
);

-- One rating per user per track.
create table if not exists public.track_ratings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  track_id uuid not null references public.tracks (id) on delete cascade,
  rating numeric(2, 1) not null check (rating >= 0.5 and rating <= 5 and rating * 2 = round(rating * 2)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, track_id)
);

-- Diary: every time a user logs a listen (can log the same album more than once).
create table if not exists public.listens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  listened_at date not null default current_date,
  created_at timestamptz not null default now()
);

-- Backlog / "want to listen" list.
create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  album_id uuid not null references public.albums (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, album_id)
);

-- Links to playlists a user has built on an external streaming platform.
-- Rows can come from two places: pasted by hand (platform in ('spotify',
-- 'deezer', 'itunes'), external_id left at its random default so it never
-- collides with anything), or imported from a connected Spotify account
-- (external_id = the real Spotify playlist id, so re-importing upserts
-- instead of duplicating).
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('spotify', 'deezer', 'itunes')),
  url text not null,
  title text,
  external_id text not null default gen_random_uuid()::text,
  created_at timestamptz not null default now(),
  unique (user_id, platform, external_id)
);

-- One row per user: the tokens from their connected Spotify account. Not
-- publicly readable (see RLS below) — only the owner (or the service role)
-- can see their own access/refresh tokens.
create table if not exists public.spotify_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  spotify_user_id text not null,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No separate index on tracks (album_id), album_ratings (user_id) or
-- watchlist (user_id): the unique constraints on (album_id, track_number)
-- and (user_id, album_id) start with those columns and already serve them.
create index if not exists albums_artist_id_idx on public.albums (artist_id);
create index if not exists albums_created_at_idx on public.albums (created_at desc);
create index if not exists albums_genre_idx on public.albums (genre);
create index if not exists album_ratings_album_id_idx on public.album_ratings (album_id);
create index if not exists track_ratings_track_id_idx on public.track_ratings (track_id);
create index if not exists listens_user_id_idx on public.listens (user_id, listened_at desc);
create index if not exists listens_album_id_idx on public.listens (album_id);
create index if not exists playlists_user_id_idx on public.playlists (user_id, created_at desc);

-- =========================================================
-- updated_at trigger helper
-- =========================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_updated_at on public.album_ratings;
create trigger set_updated_at
  before update on public.album_ratings
  for each row execute function public.set_updated_at();

drop trigger if exists set_updated_at on public.track_ratings;
create trigger set_updated_at
  before update on public.track_ratings
  for each row execute function public.set_updated_at();

drop trigger if exists set_updated_at on public.spotify_connections;
create trigger set_updated_at
  before update on public.spotify_connections
  for each row execute function public.set_updated_at();

-- =========================================================
-- Auto-create a profile row whenever someone signs up
-- =========================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'username',
      'user_' || substr(new.id::text, 1, 8)
    ),
    coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'username')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =========================================================
-- Keep albums.ratings_count / albums.avg_rating in sync
-- =========================================================

-- Powers the "popularity" sort on /albums (we have no streaming data —
-- community ratings are the honest signal available).
create or replace function public.update_album_rating_stats()
returns trigger
language plpgsql
as $$
declare
  target_album_id uuid;
begin
  target_album_id := coalesce(new.album_id, old.album_id);
  update public.albums
  set ratings_count = (select count(*) from public.album_ratings where album_id = target_album_id and rating is not null),
      avg_rating = (select round(avg(rating)::numeric, 2) from public.album_ratings where album_id = target_album_id and rating is not null)
  where id = target_album_id;
  return null;
end;
$$;

drop trigger if exists update_album_rating_stats on public.album_ratings;
create trigger update_album_rating_stats
  after insert or update or delete on public.album_ratings
  for each row execute function public.update_album_rating_stats();

create index if not exists albums_ratings_count_idx on public.albums (ratings_count desc);

-- =========================================================
-- Catalog lookup functions
-- =========================================================

-- Small, catalog-size-independent lookups for the /albums filters — a plain
-- query would need every row back just to dedupe client-side, which hits
-- PostgREST's row cap as the catalog grows past it.
create or replace function public.distinct_album_genres()
returns table (genre text)
language sql
stable
as $$
  select distinct genre from public.albums where genre is not null order by genre;
$$;

create or replace function public.distinct_album_years()
returns table (year int)
language sql
stable
as $$
  select distinct extract(year from release_date)::int as year
  from public.albums
  where release_date is not null
  order by year desc;
$$;

-- Homepage "discover" row: random albums the given user hasn't logged a
-- listen for yet. ORDER BY random() is fine at this catalog size and keeps
-- the pick honestly random instead of "whatever sorts first".
create or replace function public.random_unlistened_albums(target_user_id uuid, result_limit int default 10)
returns setof public.albums
language sql
stable
as $$
  select a.*
  from public.albums a
  where not exists (
    select 1 from public.listens l
    where l.album_id = a.id and l.user_id = target_user_id
  )
  order by random()
  limit result_limit;
$$;

-- =========================================================
-- ROW LEVEL SECURITY
-- =========================================================

alter table public.profiles enable row level security;
alter table public.artists enable row level security;
alter table public.albums enable row level security;
alter table public.tracks enable row level security;
alter table public.album_ratings enable row level security;
alter table public.track_ratings enable row level security;
alter table public.listens enable row level security;
alter table public.watchlist enable row level security;
alter table public.playlists enable row level security;
alter table public.spotify_connections enable row level security;

-- Profiles: public read, owner write
drop policy if exists "profiles are viewable by everyone" on public.profiles;
create policy "profiles are viewable by everyone" on public.profiles
  for select using (true);

drop policy if exists "users can update their own profile" on public.profiles;
create policy "users can update their own profile" on public.profiles
  for update using (auth.uid() = id);

drop policy if exists "users can insert their own profile" on public.profiles;
create policy "users can insert their own profile" on public.profiles
  for insert with check (auth.uid() = id);

-- Members may edit their own profile, but never their role: only these
-- columns are writable through the API (the sign-up trigger and the
-- dashboard don't go through these grants).
revoke insert, update on public.profiles from anon, authenticated;
grant insert (id, username, display_name, avatar_url, bio) on public.profiles to authenticated;
grant update (username, display_name, avatar_url, bio) on public.profiles to authenticated;

-- Catalog data (artists/albums/tracks): public read.
-- Writes are left to the Supabase dashboard / service role while curating
-- the catalog by hand, plus discjockeys inserting from /albums/nouveau.
drop policy if exists "artists are viewable by everyone" on public.artists;
create policy "artists are viewable by everyone" on public.artists
  for select using (true);

drop policy if exists "albums are viewable by everyone" on public.albums;
create policy "albums are viewable by everyone" on public.albums
  for select using (true);

drop policy if exists "tracks are viewable by everyone" on public.tracks;
create policy "tracks are viewable by everyone" on public.tracks
  for select using (true);

drop policy if exists "discjockeys can add artists" on public.artists;
create policy "discjockeys can add artists" on public.artists
  for insert with check (
    exists (select 1 from public.profiles where id = auth.uid() and role = 'discjockey')
  );

drop policy if exists "discjockeys can add albums" on public.albums;
create policy "discjockeys can add albums" on public.albums
  for insert with check (
    exists (select 1 from public.profiles where id = auth.uid() and role = 'discjockey')
  );

drop policy if exists "discjockeys can add tracks" on public.tracks;
create policy "discjockeys can add tracks" on public.tracks
  for insert with check (
    exists (select 1 from public.profiles where id = auth.uid() and role = 'discjockey')
  );

-- Album ratings/reviews: public read, owner write
drop policy if exists "album ratings are viewable by everyone" on public.album_ratings;
create policy "album ratings are viewable by everyone" on public.album_ratings
  for select using (true);

drop policy if exists "users manage their own album ratings" on public.album_ratings;
create policy "users manage their own album ratings" on public.album_ratings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Track ratings: public read, owner write
drop policy if exists "track ratings are viewable by everyone" on public.track_ratings;
create policy "track ratings are viewable by everyone" on public.track_ratings
  for select using (true);

drop policy if exists "users manage their own track ratings" on public.track_ratings;
create policy "users manage their own track ratings" on public.track_ratings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Listens (diary): public read, owner write
drop policy if exists "listens are viewable by everyone" on public.listens;
create policy "listens are viewable by everyone" on public.listens
  for select using (true);

drop policy if exists "users manage their own listens" on public.listens;
create policy "users manage their own listens" on public.listens
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Watchlist: public read, owner write
drop policy if exists "watchlists are viewable by everyone" on public.watchlist;
create policy "watchlists are viewable by everyone" on public.watchlist
  for select using (true);

drop policy if exists "users manage their own watchlist" on public.watchlist;
create policy "users manage their own watchlist" on public.watchlist
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Playlist links: public read, owner write
drop policy if exists "playlists are viewable by everyone" on public.playlists;
create policy "playlists are viewable by everyone" on public.playlists
  for select using (true);

drop policy if exists "users manage their own playlists" on public.playlists;
create policy "users manage their own playlists" on public.playlists
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Spotify tokens: owner-only, no public read policy at all (RLS default-denies
-- everyone else, including other authenticated users).
drop policy if exists "users manage their own spotify connection" on public.spotify_connections;
create policy "users manage their own spotify connection" on public.spotify_connections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- =========================================================
-- Social: replies to reviews + following other members
-- =========================================================

-- Replies under someone's review (an album_ratings row with a review).
create table if not exists public.review_replies (
  id uuid primary key default gen_random_uuid(),
  rating_id uuid not null references public.album_ratings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists review_replies_rating_id_idx on public.review_replies (rating_id, created_at);

-- Who follows whom.
create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists follows_followee_id_idx on public.follows (followee_id);

alter table public.review_replies enable row level security;
alter table public.follows enable row level security;

-- Replies: public read; members post and delete their own.
drop policy if exists "review replies are viewable by everyone" on public.review_replies;
create policy "review replies are viewable by everyone" on public.review_replies
  for select using (true);

drop policy if exists "users post their own replies" on public.review_replies;
create policy "users post their own replies" on public.review_replies
  for insert with check (auth.uid() = user_id);

drop policy if exists "users delete their own replies" on public.review_replies;
create policy "users delete their own replies" on public.review_replies
  for delete using (auth.uid() = user_id);

-- Moderation: discjockeys (trusted members, role given by hand in the
-- dashboard) can remove any review or reply.
create or replace function public.is_discjockey()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'discjockey'
  );
$$;

drop policy if exists "discjockeys delete any reply" on public.review_replies;
create policy "discjockeys delete any reply" on public.review_replies
  for delete using (public.is_discjockey());

-- Removing a review keeps the author's star rating: only the text goes,
-- along with the replies under it.
create or replace function public.moderate_remove_review(target_rating_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_discjockey() then
    raise exception 'not allowed';
  end if;
  delete from public.review_replies where rating_id = target_rating_id;
  update public.album_ratings set review = null where id = target_rating_id;
end;
$$;
revoke execute on function public.moderate_remove_review(uuid) from public, anon;
grant execute on function public.moderate_remove_review(uuid) to authenticated;

-- Follows: public read (follower counts); members follow/unfollow as themselves.
drop policy if exists "follows are viewable by everyone" on public.follows;
create policy "follows are viewable by everyone" on public.follows
  for select using (true);

drop policy if exists "users follow as themselves" on public.follows;
create policy "users follow as themselves" on public.follows
  for insert with check (auth.uid() = follower_id);

drop policy if exists "users unfollow as themselves" on public.follows;
create policy "users unfollow as themselves" on public.follows
  for delete using (auth.uid() = follower_id);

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

-- =========================================================
-- SEED DATA (sample catalog so the app isn't empty on first run)
-- =========================================================

do $$
declare
  radiohead uuid;
  daft_punk uuid;
  kendrick uuid;
  fka uuid;
  album1 uuid;
  album2 uuid;
  album3 uuid;
  album4 uuid;
begin
  if exists (select 1 from public.artists limit 1) then
    return;
  end if;

  insert into public.artists (name, image_url) values ('Radiohead', null)
    returning id into radiohead;
  insert into public.artists (name, image_url) values ('Daft Punk', null)
    returning id into daft_punk;
  insert into public.artists (name, image_url) values ('Kendrick Lamar', null)
    returning id into kendrick;
  insert into public.artists (name, image_url) values ('FKA twigs', null)
    returning id into fka;

  insert into public.albums (artist_id, title, cover_url, release_date, description)
    values (radiohead, 'In Rainbows', null, '2007-10-10', 'Le septième album studio de Radiohead, sorti en téléchargement à prix libre.')
    returning id into album1;
  insert into public.tracks (album_id, track_number, title, duration_seconds) values
    (album1, 1, '15 Step', 237),
    (album1, 2, 'Bodysnatchers', 244),
    (album1, 3, 'Nude', 255),
    (album1, 4, 'Weird Fishes/Arpeggi', 318),
    (album1, 5, 'All I Need', 229),
    (album1, 6, 'Faust Arp', 129),
    (album1, 7, 'Reckoner', 290),
    (album1, 8, 'House of Cards', 328),
    (album1, 9, 'Jigsaw Falling into Place', 244),
    (album1, 10, 'Videotape', 281);

  insert into public.albums (artist_id, title, cover_url, release_date, description)
    values (daft_punk, 'Random Access Memories', null, '2013-05-17', 'Album hommage à la musique disco et funk des années 70-80.')
    returning id into album2;
  insert into public.tracks (album_id, track_number, title, duration_seconds) values
    (album2, 1, 'Give Life Back to Music', 274),
    (album2, 2, 'The Game of Love', 321),
    (album2, 3, 'Giorgio by Moroder', 544),
    (album2, 4, 'Within', 228),
    (album2, 5, 'Instant Crush', 337),
    (album2, 6, 'Lose Yourself to Dance', 353),
    (album2, 7, 'Touch', 497),
    (album2, 8, 'Get Lucky', 369),
    (album2, 9, 'Beyond', 285),
    (album2, 10, 'Motherboard', 337),
    (album2, 11, 'Fragments of Time', 279),
    (album2, 12, 'Doin'' it Right', 253),
    (album2, 13, 'Contact', 388);

  insert into public.albums (artist_id, title, cover_url, release_date, description)
    values (kendrick, 'To Pimp a Butterfly', null, '2015-03-15', 'Troisième album studio de Kendrick Lamar, mélange de jazz, funk et hip-hop.')
    returning id into album3;
  insert into public.tracks (album_id, track_number, title, duration_seconds) values
    (album3, 1, 'Wesley''s Theory', 287),
    (album3, 2, 'For Free? (Interlude)', 130),
    (album3, 3, 'King Kunta', 234),
    (album3, 4, 'Institutionalized', 271),
    (album3, 5, 'These Walls', 320),
    (album3, 6, 'Alright', 219),
    (album3, 7, 'For Sale? (Interlude)', 288),
    (album3, 8, 'Momma', 249),
    (album3, 9, 'Hood Politics', 291);

  insert into public.albums (artist_id, title, cover_url, release_date, description)
    values (fka, 'Magdalene', null, '2019-11-08', 'Deuxième album studio de FKA twigs.')
    returning id into album4;
  insert into public.tracks (album_id, track_number, title, duration_seconds) values
    (album4, 1, 'thousand eyes', 253),
    (album4, 2, 'home with you', 328),
    (album4, 3, 'sad day', 253),
    (album4, 4, 'holy terrain', 253),
    (album4, 5, 'mary magdalene', 218),
    (album4, 6, 'fallen alien', 227),
    (album4, 7, 'mirrored heart', 216),
    (album4, 8, 'daybed', 226),
    (album4, 9, 'cellophane', 300);
end $$;
