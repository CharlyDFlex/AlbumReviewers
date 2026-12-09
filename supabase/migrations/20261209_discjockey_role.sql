-- =========================================================
-- Discjockey role: trusted members who moderate
-- =========================================================
-- Added 2026-12-09. Safe to re-run, and safe whether or not an earlier
-- version of this file was run. Already included in schema.sql and
-- prisma/. Without `profiles.role`, the app can't read the signed-in
-- member's profile.
--
-- Nobody applies for the role any more: give it by hand, in the SQL
-- editor or Table Editor:
--   update public.profiles set role = 'discjockey' where username = '...';
-- Discjockeys can add albums from /albums/nouveau and remove any review
-- or reply.

-- 1. profiles.role -------------------------------------------------------
alter table public.profiles add column if not exists role text not null default 'user';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_role_check') then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('user', 'discjockey'));
  end if;
end $$;

-- Members may edit their own profile, but never their role: only the
-- columns below are writable through the API. (The sign-up trigger and the
-- dashboard don't go through these grants.)
revoke insert, update on public.profiles from anon, authenticated;
grant insert (id, username, display_name, avatar_url, bio) on public.profiles to authenticated;
grant update (username, display_name, avatar_url, bio) on public.profiles to authenticated;

-- 2. No more requests to become a discjockey -----------------------------
drop table if exists public.discjockey_requests cascade;
drop function if exists public.handle_discjockey_request_review();

-- 3. Discjockeys add to the catalog from /albums/nouveau -----------------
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

-- 4. Moderation: discjockeys (trusted members, role given by hand in the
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
