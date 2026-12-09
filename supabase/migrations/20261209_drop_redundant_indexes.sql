-- =========================================================
-- Storage: drop indexes that duplicate a unique constraint
-- =========================================================
-- Added 2026-12-09. Safe to re-run. Already reflected in schema.sql and
-- prisma/schema.prisma (a `prisma db push` drops them too).
--
-- Each of these indexes covers exactly the leading column of a unique
-- constraint on the same table, so Postgres can already answer the same
-- lookups from the constraint's index. Dropping them frees their disk
-- space and makes every insert/update on those tables cheaper.
--
--   tracks (album_id)         ← unique (album_id, track_number)
--   album_ratings (user_id)   ← unique (user_id, album_id)
--   watchlist (user_id)       ← unique (user_id, album_id)
--
-- Prisma names indexes <table>_<column>_idx too, so these names match
-- whichever path (schema.sql or prisma db push) created the database.

drop index if exists public.tracks_album_id_idx;
drop index if exists public.album_ratings_user_id_idx;
drop index if exists public.watchlist_user_id_idx;

-- Optional, to see where the space goes (run on its own):
--
-- select c.relname as table_name,
--        pg_size_pretty(pg_table_size(c.oid))          as data,
--        pg_size_pretty(pg_indexes_size(c.oid))        as indexes,
--        pg_size_pretty(pg_total_relation_size(c.oid)) as total
-- from pg_class c
-- join pg_namespace n on n.oid = c.relnamespace
-- where n.nspname = 'public' and c.relkind = 'r'
-- order by pg_total_relation_size(c.oid) desc;
