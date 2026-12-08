import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { findAlbumPreviews } from "@/lib/previews";

// Previews for one catalog album, played by the vinyl player. The artist and
// title come from our own database, never from the query string.
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/previews/album/[id]">) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data: album } = await supabase
    .from("albums")
    .select("title, artist:artists(name)")
    .eq("id", id)
    .maybeSingle();
  if (!album) return NextResponse.json({ tracks: [] }, { status: 404 });

  const tracks = await findAlbumPreviews(album.artist.name, album.title);
  return NextResponse.json(
    { tracks },
    // The signed preview URLs expire: keep the browser copy short.
    { headers: { "Cache-Control": "private, max-age=300" } },
  );
}
