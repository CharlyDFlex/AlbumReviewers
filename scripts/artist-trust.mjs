// Guards the catalog against AI-generated / content-farm albums — same rules
// as src/lib/artist-trust.ts (used by the search import); keep them in sync.
// No API says whether an album was generated, but those uploads share a
// profile on Deezer: an artist with almost no fans, often with dozens of
// albums pushed out in a few months. On top of that, data/ai-artists.json
// lists artists known to be AI personas (the "AI" labels shown by Spotify or
// Deezer are not exposed by their public APIs, so it is maintained by hand).

import { readFileSync } from "node:fs";

/** An artist with at least this many Deezer fans is trusted outright. */
export const MIN_TRUSTED_FANS = 1000;
/** Below MIN_TRUSTED_FANS, this many albums or more looks like a content farm. */
export const FARM_MIN_ALBUMS = 30;

export function isTrustedArtist(stats) {
  return (stats?.nb_fan ?? 0) >= MIN_TRUSTED_FANS;
}

export function looksLikeContentFarm(stats) {
  return !isTrustedArtist(stats) && (stats?.nb_album ?? 0) >= FARM_MIN_ALBUMS;
}

export function simplifyName(name) {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

const BLOCKED = JSON.parse(readFileSync(new URL("../data/ai-artists.json", import.meta.url), "utf8"))
  .artists.map(simplifyName)
  .filter(Boolean);

/** Known AI persona (data/ai-artists.json), including its spin-offs:
 * "The Velvet Sundown Unplugged" matches "The Velvet Sundown". */
export function isKnownAiArtist(artistName) {
  const name = simplifyName(artistName);
  return BLOCKED.some((blocked) => name.startsWith(blocked));
}
