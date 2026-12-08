-- =========================================================
-- Social: replies to reviews + following other members
-- =========================================================
-- Added 2026-12-08. Safe to re-run. Already included in schema.sql and
-- prisma/; run this file alone on a database created before that date.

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
