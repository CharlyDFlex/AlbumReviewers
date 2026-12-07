// Guards the catalog against AI-generated / content-farm albums. No API says
// whether an album was generated, but those uploads share a profile on
// Deezer: an artist with almost no fans, often with dozens of albums pushed
// out in a few months. On top of that, data/ai-artists.json lists artists
// known to be AI personas (the "AI" labels shown by Spotify or Deezer are
// not exposed by their public APIs, so that list is maintained by hand).
// Same rules as scripts/artist-trust.mjs (used by the import scripts and the
// audit) — keep them in sync.

import aiArtists from "../../data/ai-artists.json";

/** An artist with at least this many Deezer fans is trusted outright. */
export const MIN_TRUSTED_FANS = 1000;
/** Below MIN_TRUSTED_FANS, this many albums or more looks like a content farm. */
export const FARM_MIN_ALBUMS = 30;

export type DeezerArtistStats = { nb_fan?: number; nb_album?: number };

export function isTrustedArtist(stats: DeezerArtistStats | null | undefined) {
  return (stats?.nb_fan ?? 0) >= MIN_TRUSTED_FANS;
}

export function looksLikeContentFarm(stats: DeezerArtistStats | null | undefined) {
  return !isTrustedArtist(stats) && (stats?.nb_album ?? 0) >= FARM_MIN_ALBUMS;
}

/** Lowercase, accents and punctuation stripped: "Beyoncé" -> "beyonce". */
export function simplifyName(name: string) {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** Whether the search query names this artist ("caballero fan service" ->
 * Caballero). A small artist is only imported when explicitly searched for,
 * never as a side effect of a search for something else. */
export function queryNamesArtist(query: string, artistName: string) {
  const artist = simplifyName(artistName);
  return artist.length >= 2 && simplifyName(query).includes(artist);
}

const BLOCKED = aiArtists.artists.map(simplifyName).filter(Boolean);

/** Known AI persona (data/ai-artists.json), including its spin-offs:
 * "The Velvet Sundown Unplugged" matches "The Velvet Sundown". */
export function isKnownAiArtist(artistName: string) {
  const name = simplifyName(artistName);
  return BLOCKED.some((blocked) => name.startsWith(blocked));
}
