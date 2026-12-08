import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { findAlbumPreviews, topTrackIndex } from "@/lib/previews";

/**
 * A random preview "you might like", for the vinyl next to the logo.
 *
 * For a member: an album they haven't listened to yet, by an artist they
 * liked or in one of their favourite genres (from their listens and their
 * ratings of 3.5 and up). For a visitor, or when that finds nothing: any
 * album from the catalog.
 */

const NOBODY = "00000000-0000-0000-0000-000000000000";
const MAX_TRIES = 6;

type Candidate = {
  id: string;
  title: string;
  cover_url: string | null;
  genre: string | null;
  artist_id: string;
  artist: { name: string };
};
type Reason = { kind: "artist" | "genre" | "random"; label?: string };

function shuffle<T>(items: T[]) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export async function GET(req: NextRequest) {
  const exclude = req.nextUrl.searchParams.get("exclude");
  const supabase = await createClient();
  const { user } = await getViewer();

  const picks: { album: Candidate; reason: Reason }[] = [];
  const known = new Set<string>(exclude ? [exclude] : []);

  if (user) {
    const [{ data: listens }, { data: liked }] = await Promise.all([
      supabase.from("listens").select("album_id").eq("user_id", user.id).limit(500),
      supabase
        .from("album_ratings")
        .select("album_id")
        .eq("user_id", user.id)
        .gte("rating", 3.5)
        .limit(500),
    ]);
    const listenedIds = (listens ?? []).map((l) => l.album_id);
    const likedIds = (liked ?? []).map((r) => r.album_id);
    listenedIds.forEach((id) => known.add(id));

    const tasteIds = [...new Set([...likedIds, ...listenedIds])].slice(0, 300);
    if (tasteIds.length > 0) {
      const { data: taste } = await supabase
        .from("albums")
        .select("genre, artist_id, artist:artists(name)")
        .in("id", tasteIds);
      const genreCounts = new Map<string, number>();
      const artists = new Map<string, string>();
      for (const a of taste ?? []) {
        if (a.genre) genreCounts.set(a.genre, (genreCounts.get(a.genre) ?? 0) + 1);
        artists.set(a.artist_id, a.artist.name);
      }
      const topGenres = [...genreCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([g]) => g);
      const artistIds = [...artists.keys()].slice(0, 100);

      const [{ data: byArtist }, { data: byGenre }] = await Promise.all([
        artistIds.length > 0
          ? supabase
              .from("albums")
              .select("id, title, cover_url, genre, artist_id, artist:artists(name)")
              .in("artist_id", artistIds)
              .limit(200)
          : Promise.resolve({ data: [] as Candidate[] }),
        topGenres.length > 0
          ? supabase
              .from("albums")
              .select("id, title, cover_url, genre, artist_id, artist:artists(name)")
              .in("genre", topGenres)
              .limit(300)
          : Promise.resolve({ data: [] as Candidate[] }),
      ]);
      // Mix both kinds so it's not always "same artist again".
      for (const album of shuffle([...(byArtist ?? []), ...(byGenre ?? [])])) {
        if (known.has(album.id)) continue;
        known.add(album.id);
        const reason: Reason = artists.has(album.artist_id)
          ? { kind: "artist", label: album.artist.name }
          : { kind: "genre", label: album.genre ?? undefined };
        picks.push({ album, reason });
        if (picks.length >= MAX_TRIES) break;
      }
    }
  }

  if (picks.length < MAX_TRIES) {
    const { data: random } = await supabase.rpc("random_unlistened_albums", {
      target_user_id: user?.id ?? NOBODY,
      result_limit: MAX_TRIES * 2,
    });
    const extra = (random ?? []).filter((a) => !known.has(a.id));
    if (extra.length > 0) {
      const { data: withArtists } = await supabase
        .from("albums")
        .select("id, title, cover_url, genre, artist_id, artist:artists(name)")
        .in("id", extra.map((a) => a.id));
      for (const album of withArtists ?? []) picks.push({ album, reason: { kind: "random" } });
    }
  }

  for (const { album, reason } of picks.slice(0, MAX_TRIES)) {
    const tracks = await findAlbumPreviews(album.artist.name, album.title);
    if (tracks.length === 0) continue;
    return NextResponse.json(
      {
        album: {
          id: album.id,
          title: album.title,
          artistName: album.artist.name,
          coverUrl: album.cover_url,
        },
        tracks,
        // Start on the album's best-known track.
        startIndex: topTrackIndex(tracks),
        reason,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json({ album: null }, { status: 404 });
}
