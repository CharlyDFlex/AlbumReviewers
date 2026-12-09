-- =========================================================
-- Playlists: cover image, no more Spotify account connection
-- =========================================================
-- Added 2026-12-09. Safe to re-run. Already included in schema.sql and
-- prisma/. Playlists are pasted by hand only; their name and cover are
-- fetched from the platform's public data when added.

-- Cover image of the playlist (Spotify, Deezer or Apple Music CDN).
alter table public.playlists add column if not exists image_url text;

-- Only the Spotify import used it (to upsert instead of duplicating);
-- dropping it also drops the (user_id, platform, external_id) constraint.
alter table public.playlists drop column if exists external_id;

-- The tokens of connected Spotify accounts: nothing uses them any more.
drop table if exists public.spotify_connections;
