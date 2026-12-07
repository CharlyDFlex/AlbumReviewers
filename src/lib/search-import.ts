import { createAdminClient } from "@/lib/supabase/admin";
import {
  isKnownAiArtist,
  isTrustedArtist,
  looksLikeContentFarm,
  queryNamesArtist,
  type DeezerArtistStats,
} from "@/lib/artist-trust";

// Search-driven catalog growth: when someone searches /albums?q=..., albums
// matching the query on a public music API are written into
// artists/albums/tracks so they become available to every user.
//
// Deezer is the primary source (no key needed, much better coverage of
// French/European artists than iTunes — e.g. Caballero's solo albums aren't
// on the iTunes store at all). iTunes is only queried when Deezer yields
// nothing usable, to avoid near-duplicates from two catalogs spelling the
// same album differently. Runs inline, bounded by a per-request timeout, so a
// slow API never blocks the page for long.
//
// AI-generated / content-farm albums are kept out (see artist-trust.ts): an
// album is only imported if its artist is established on Deezer, or if the
// query explicitly names that artist (and it doesn't look like a farm). So
// searching "Green Day" no longer drags in "Green Day" by some unknown
// uploader.

const MIN_QUERY_LENGTH = 3;
const SEARCH_LIMIT = 15;
const MIN_TRACK_COUNT = 4;
const TIMEOUT_MS = 6000;
// The same query hitting the APIs more than once a day is pointless: the
// results barely move, and dedupe would skip them all anyway.
const CACHE_SECONDS = 60 * 60 * 24;

type TrackInput = { title: string; durationSeconds: number | null; disc: number; position: number };

type Candidate = {
  artistName: string;
  /** Deezer artist id, to check the artist's audience; absent for iTunes. */
  deezerArtistId?: number;
  title: string;
  coverUrl: string | null;
  // Filled after dedupe, so only albums that are actually new cost an
  // extra API call.
  loadDetails: () => Promise<{ releaseDate: string | null; genre: string | null; tracks: TrackInput[] }>;
};

async function getJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url, {
    next: { revalidate: CACHE_SECONDS },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

// --- Deezer -----------------------------------------------------------------

// Deezer's genre names are French and coarser than the existing catalog's
// (which came from iTunes/MusicBrainz) — map them onto the existing
// /albums filter buckets instead of creating near-duplicate ones.
const DEEZER_GENRES: Record<string, string> = {
  "Rap/Hip Hop": "Hip Hop",
  "Classique": "Classical",
  "Films/Jeux vidéo": "Soundtrack",
  "Soul & Funk": "Soul",
  "Latino": "Latin",
  "Jeunesse": "Children's Music",
  "Chanson française": "Chanson Française",
  "Musique africaine": "Worldwide",
  "Musique arabe": "Worldwide",
  "Musique asiatique": "Worldwide",
  "Musique brésilienne": "Worldwide",
  "Musique indienne": "Worldwide",
};

type DeezerSearchAlbum = {
  id: number;
  title: string;
  cover_xl?: string;
  nb_tracks: number;
  record_type: string;
  artist: { id: number; name: string };
};

type DeezerAlbum = {
  release_date?: string;
  genres?: { data: { name: string }[] };
  tracks?: { data: { title: string; duration?: number; track_position?: number; disk_number?: number }[] };
};

async function searchDeezer(query: string): Promise<Candidate[]> {
  const data = await getJson<{ data?: DeezerSearchAlbum[] }>(
    `https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=${SEARCH_LIMIT}`,
  );
  return (data?.data ?? [])
    .filter((a) => a.record_type !== "single" && a.nb_tracks >= MIN_TRACK_COUNT && a.title && a.artist?.name)
    .map((a) => ({
      artistName: a.artist.name.trim(),
      deezerArtistId: a.artist.id,
      title: a.title.trim(),
      coverUrl: a.cover_xl ?? null,
      loadDetails: async () => {
        const album = await getJson<DeezerAlbum>(`https://api.deezer.com/album/${a.id}`);
        const genre = album?.genres?.data?.[0]?.name ?? null;
        return {
          releaseDate: album?.release_date || null,
          genre: genre ? (DEEZER_GENRES[genre] ?? genre) : null,
          tracks: (album?.tracks?.data ?? []).map((t, i) => ({
            title: t.title,
            durationSeconds: typeof t.duration === "number" ? t.duration : null,
            disc: t.disk_number ?? 1,
            position: t.track_position ?? i + 1,
          })),
        };
      },
    }));
}

// --- iTunes (fallback) --------------------------------------------------------

type ItunesAlbum = {
  wrapperType: string;
  collectionType?: string;
  collectionId: number;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  trackCount?: number;
};

type ItunesTrack = {
  wrapperType: string;
  trackNumber?: number;
  discNumber?: number;
  trackName?: string;
  trackTimeMillis?: number;
};

// Same casing rule as scripts/genre.mjs, so imported genres land in the
// existing /albums filter buckets.
function normalizeGenre(genre?: string) {
  if (!genre) return null;
  return genre.replace(/[a-zA-Z]+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

async function searchItunes(query: string): Promise<Candidate[]> {
  const data = await getJson<{ results?: ItunesAlbum[] }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}` +
      `&entity=album&media=music&limit=${SEARCH_LIMIT}`,
  );
  return (data?.results ?? [])
    .filter(
      (r) =>
        r.wrapperType === "collection" &&
        r.collectionType === "Album" &&
        (r.trackCount ?? 0) >= MIN_TRACK_COUNT &&
        r.artistName &&
        r.collectionName,
    )
    .map((r) => ({
      artistName: r.artistName!.trim(),
      title: r.collectionName!.trim(),
      coverUrl: r.artworkUrl100?.replace(/\d+x\d+bb\.(jpg|png)$/, "1200x1200bb.$1") ?? null,
      loadDetails: async () => {
        const songs = await getJson<{ results?: ItunesTrack[] }>(
          `https://itunes.apple.com/lookup?id=${r.collectionId}&entity=song`,
        );
        return {
          releaseDate: r.releaseDate ? r.releaseDate.slice(0, 10) : null,
          genre: normalizeGenre(r.primaryGenreName),
          tracks: (songs?.results ?? [])
            .filter((s) => s.wrapperType === "track")
            .map((s, i) => ({
              title: s.trackName ?? "Untitled",
              durationSeconds: typeof s.trackTimeMillis === "number" ? Math.round(s.trackTimeMillis / 1000) : null,
              disc: s.discNumber ?? 1,
              position: s.trackNumber ?? i + 1,
            })),
        };
      },
    }));
}

// --- Import -------------------------------------------------------------------

// Deezer and iTunes spell the same release differently ("Texas Sun" vs
// "Texas Sun - EP", casing, punctuation) — compare on a normalized form.
function normalizeTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/\s+-\s+(ep|single)$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Returns the catalog ids of every album the API matched (already present
// or just imported), so the page can show them even when the query doesn't
// literally match (typos, title + artist in one query...).
async function run(query: string): Promise<string[]> {
  const admin = createAdminClient();
  if (!admin) return [];

  let candidates = await searchDeezer(query).catch(() => []);
  if (candidates.length === 0) candidates = await searchItunes(query).catch(() => []);
  if (candidates.length === 0) return [];

  // For every artist name: its own id (if already in the catalog), plus the albums
  // of every artist whose name contains it — so "Texas Moon" by
  // "Khruangbin" is recognised as "Texas Moon - EP" by "Khruangbin & Leon
  // Bridges" already in the catalog, instead of being imported twice.
  const artistIds = new Map<string, string | null>();
  const known = new Map<string, string>(); // "artist|normalized title" -> album id
  for (const name of new Set(candidates.map((c) => c.artistName))) {
    const key = name.toLowerCase();
    if (artistIds.has(key)) continue;
    const escaped = name.replace(/[%_\\]/g, "\\$&");
    const { data: related } = await admin
      .from("artists")
      .select("id, name, albums(id, title)")
      .ilike("name", `%${escaped}%`)
      .limit(50);
    const exact = related?.find((a) => a.name.toLowerCase() === key);
    // Created only once one of its albums passes the filters below.
    artistIds.set(key, exact?.id ?? null);
    for (const a of related ?? []) {
      for (const album of a.albums ?? []) known.set(`${key}|${normalizeTitle(album.title)}`, album.id);
    }
  }
  const matchedIds = new Set<string>();

  const unchecked: Candidate[] = [];
  for (const candidate of candidates) {
    const key = `${candidate.artistName.toLowerCase()}|${normalizeTitle(candidate.title)}`;
    if (known.has(key)) {
      const existingId = known.get(key);
      if (existingId) matchedIds.add(existingId);
      continue;
    }
    known.set(key, ""); // the APIs sometimes list the same title twice
    unchecked.push(candidate);
  }

  // Keep AI-generated / content-farm albums out (see artist-trust.ts).
  const deezerIds = [...new Set(unchecked.flatMap((c) => (c.deezerArtistId ? [c.deezerArtistId] : [])))];
  const stats = new Map(
    await Promise.all(
      deezerIds.map(
        async (id) => [id, await getJson<DeezerArtistStats>(`https://api.deezer.com/artist/${id}`).catch(() => null)] as const,
      ),
    ),
  );
  const fresh = unchecked.filter((c) => {
    if (isKnownAiArtist(c.artistName)) return false;
    const named = queryNamesArtist(query, c.artistName);
    // iTunes gives no audience figure: only import what was asked for by name.
    if (!c.deezerArtistId) return named;
    const artist = stats.get(c.deezerArtistId);
    return isTrustedArtist(artist) || (named && !!artist && !looksLikeContentFarm(artist));
  });
  if (fresh.length === 0) return [...matchedIds];

  const details = await Promise.all(fresh.map((candidate) => candidate.loadDetails().catch(() => null)));

  for (const [i, candidate] of fresh.entries()) {
    const d = details[i];
    // No tracklist means the detail call failed — skip rather than insert
    // an empty album; a later search will retry it.
    if (!d || d.tracks.length === 0) continue;

    const artistKey = candidate.artistName.toLowerCase();
    let artistId = artistIds.get(artistKey) ?? null;
    if (!artistId) {
      const { data: inserted } = await admin
        .from("artists")
        .insert({ name: candidate.artistName })
        .select("id")
        .single();
      artistId = inserted?.id ?? null;
      if (!artistId) continue;
      artistIds.set(artistKey, artistId);
    }

    const { data: album } = await admin
      .from("albums")
      .insert({
        artist_id: artistId,
        title: candidate.title,
        cover_url: candidate.coverUrl,
        release_date: d.releaseDate,
        genre: d.genre,
      })
      .select("id")
      .single();
    if (!album) continue;
    matchedIds.add(album.id);

    // Number tracks sequentially across discs: track_number is unique per
    // album, and multi-disc albums restart their numbering on each disc.
    const tracks = d.tracks
      .sort((a, b) => a.disc - b.disc || a.position - b.position)
      .map((t, n) => ({
        album_id: album.id,
        track_number: n + 1,
        title: t.title,
        duration_seconds: t.durationSeconds,
      }));
    await admin.from("tracks").insert(tracks);
  }
  return [...matchedIds];
}

/**
 * Imports albums matching `query` into the shared catalog and returns the
 * catalog ids of the albums the API matched. Never throws: a failure here
 * must not break the search page, which then just shows local results.
 */
export async function importAlbumsForSearch(query: string): Promise<string[]> {
  const q = query.trim();
  if (q.length < MIN_QUERY_LENGTH) return [];
  try {
    return await run(q);
  } catch (err) {
    console.error("[search-import]", err);
    return [];
  }
}
