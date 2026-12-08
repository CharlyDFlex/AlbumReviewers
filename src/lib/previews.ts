import { simplifyName } from "@/lib/artist-trust";

/**
 * 30-second audio previews, from Deezer's public API (no key needed).
 *
 * Why not Spotify: Spotify stopped returning `preview_url` to new apps in
 * late 2024, and its embed iframe can't be driven by our own player (no way
 * to start it when the record starts spinning). Deezer's previews are plain
 * MP3 files we can play in an <audio> element.
 *
 * The preview URLs are signed and expire after a while, so they're looked up
 * when someone presses play and only cached for a few minutes.
 */

export type PreviewTrack = {
  /** 1-based position on the album, to line up with our own tracklist. */
  position: number;
  title: string;
  url: string;
  /** Deezer popularity score: higher = more listened. */
  rank: number;
};

/** Index of the album's most listened track: the one to play first. */
export function topTrackIndex(tracks: PreviewTrack[]) {
  let best = 0;
  tracks.forEach((t, i) => {
    if (t.rank > tracks[best].rank) best = i;
  });
  return best;
}

const CACHE_SECONDS = 300;

type DeezerAlbumHit = { id: number; title: string; artist: { name: string } };
type DeezerTrack = { title: string; preview: string; track_position?: number; rank?: number };

async function deezer<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`https://api.deezer.com/${path}`, {
      next: { revalidate: CACHE_SECONDS },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.error ? null : (data as T);
  } catch {
    return null;
  }
}

// "In Rainbows (Deluxe Edition)" and "In Rainbows" are the same record here.
function baseTitle(title: string) {
  return simplifyName(title.replace(/\s*[([].*?[)\]]\s*/g, " ").replace(/\s+-\s+(ep|single)$/i, ""));
}

/** Finds the album on Deezer and returns its tracks that have a preview. */
export async function findAlbumPreviews(artist: string, title: string): Promise<PreviewTrack[]> {
  const wantedArtist = simplifyName(artist);
  const wantedTitle = baseTitle(title);
  const pick = (hits: DeezerAlbumHit[]) => {
    const own = hits.filter((a) => simplifyName(a.artist.name) === wantedArtist);
    return (
      own.find((a) => simplifyName(a.title) === simplifyName(title)) ??
      own.find((a) => baseTitle(a.title) === wantedTitle)
    );
  };

  // A plain "artist title" search finds far more ("Up" by R.E.M., "Boy
  // (Remastered)" by U2) than Deezer's strict artist:"" album:"" syntax,
  // which is kept as a fallback for very generic titles.
  let match: DeezerAlbumHit | undefined;
  for (const q of [`${artist} ${title}`, `artist:"${artist}" album:"${title}"`]) {
    const found = await deezer<{ data?: DeezerAlbumHit[] }>(
      `search/album?limit=25&q=${encodeURIComponent(q)}`,
    );
    match = pick(found?.data ?? []);
    if (match) break;
  }
  if (!match) return [];

  const tracks = await deezer<{ data?: DeezerTrack[] }>(`album/${match.id}/tracks?limit=100`);
  return (tracks?.data ?? [])
    .map((t, i) => ({
      position: t.track_position ?? i + 1,
      title: t.title,
      url: t.preview,
      rank: t.rank ?? 0,
    }))
    .filter((t) => !!t.url);
}
