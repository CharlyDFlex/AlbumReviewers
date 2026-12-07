"use server";

import { createClient } from "@/lib/supabase/server";

// Quick actions behind the buttons on album covers (see AlbumQuickActions).
// Unlike the album page's form actions they deliberately don't call
// revalidatePath: that would re-render the current page, and rows like the
// home page's random "discover" picks would reshuffle under the cursor. Every
// page is rendered per request anyway, so other pages pick the change up on
// the next visit.

type Result = { ok: true } | { ok: false; reason: "signedOut" | "failed" };

async function getUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Logs a listen today (and takes the album off the "listen later" list, like
 * the album page does), or removes all of the viewer's listens of the album. */
export async function setAlbumListened(albumId: string, listened: boolean): Promise<Result> {
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, reason: "signedOut" };

  if (listened) {
    const { error } = await supabase
      .from("listens")
      .insert({ user_id: user.id, album_id: albumId });
    if (error) return { ok: false, reason: "failed" };
    await supabase.from("watchlist").delete().eq("user_id", user.id).eq("album_id", albumId);
  } else {
    const { error } = await supabase
      .from("listens")
      .delete()
      .eq("user_id", user.id)
      .eq("album_id", albumId);
    if (error) return { ok: false, reason: "failed" };
  }
  return { ok: true };
}

export async function setAlbumOnWatchlist(albumId: string, onList: boolean): Promise<Result> {
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, reason: "signedOut" };

  const { error } = onList
    ? await supabase
        .from("watchlist")
        .upsert({ user_id: user.id, album_id: albumId }, { onConflict: "user_id,album_id" })
    : await supabase.from("watchlist").delete().eq("user_id", user.id).eq("album_id", albumId);
  if (error) return { ok: false, reason: "failed" };
  return { ok: true };
}
