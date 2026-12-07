import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

// Upper bound on rows read per list: plenty for a personal library, and keeps
// the root layout's query cheap for very heavy users.
const MAX_ROWS = 10000;

/** Album ids the signed-in viewer has listened to / put on their "listen
 * later" list. Feeds the quick-action buttons on every album cover. */
export const getViewerLibrary = cache(async () => {
  const { user } = await getViewer();
  if (!user) return { signedIn: false, listened: [] as string[], watchlist: [] as string[] };

  const supabase = await createClient();
  const [listens, watchlist] = await Promise.all([
    supabase.from("listens").select("album_id").eq("user_id", user.id).limit(MAX_ROWS),
    supabase.from("watchlist").select("album_id").eq("user_id", user.id).limit(MAX_ROWS),
  ]);

  return {
    signedIn: true,
    listened: [...new Set((listens.data ?? []).map((r) => r.album_id))],
    watchlist: (watchlist.data ?? []).map((r) => r.album_id),
  };
});
