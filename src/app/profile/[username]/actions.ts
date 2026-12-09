"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchPlaylistMeta, type PlaylistPlatform } from "@/lib/playlist-meta";

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

// Domains a given platform's playlist URL must belong to — rejects
// mislabeled or unrelated links (and anything non-https) server-side,
// since the <select> only constrains the client.
const PLATFORM_HOSTS: Record<string, string[]> = {
  spotify: ["open.spotify.com"],
  deezer: ["www.deezer.com", "deezer.com"],
  itunes: ["music.apple.com", "itunes.apple.com"],
};

export async function addPlaylist(formData: FormData) {
  const { supabase, user } = await requireUser();
  const platform = String(formData.get("platform") ?? "");
  const urlRaw = String(formData.get("url") ?? "").trim();
  const titleRaw = String(formData.get("title") ?? "").trim();

  const allowedHosts = PLATFORM_HOSTS[platform];
  if (!allowedHosts) return;

  let parsed: URL;
  try {
    parsed = new URL(urlRaw);
  } catch {
    return;
  }
  if (parsed.protocol !== "https:" || !allowedHosts.includes(parsed.hostname)) return;

  // Cover and name straight from the platform (public playlists only);
  // a title typed by the member wins over the fetched one.
  const url = parsed.toString();
  const meta = await fetchPlaylistMeta(platform as PlaylistPlatform, url);

  await supabase.from("playlists").insert({
    user_id: user.id,
    platform: platform as PlaylistPlatform,
    url,
    title: titleRaw.length > 0 ? titleRaw.slice(0, 100) : meta.title,
    image_url: meta.imageUrl,
  });

  revalidatePath("/profile", "layout");
}

export async function deletePlaylist(formData: FormData) {
  const { supabase, user } = await requireUser();
  const playlistId = String(formData.get("playlistId"));

  await supabase.from("playlists").delete().eq("id", playlistId).eq("user_id", user.id);

  revalidatePath("/profile", "layout");
}

export async function setFollowing(
  profileId: string,
  username: string,
  follow: boolean,
): Promise<{ ok: true } | { ok: false; reason: "signedOut" | "failed" }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "signedOut" };
  if (user.id === profileId) return { ok: false, reason: "failed" };

  const { error } = follow
    ? await supabase
        .from("follows")
        .upsert(
          { follower_id: user.id, followee_id: profileId },
          { onConflict: "follower_id,followee_id", ignoreDuplicates: true },
        )
    : await supabase
        .from("follows")
        .delete()
        .eq("follower_id", user.id)
        .eq("followee_id", profileId);
  if (error) return { ok: false, reason: "failed" };

  revalidatePath(`/profile/${username}`);
  revalidatePath("/");
  return { ok: true };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Saves the signed-in member's whole Top 5 at once (order = position).
 * Returns false when it didn't go through, so the editor can roll back.
 */
export async function saveTopFive(albumIds: string[]): Promise<boolean> {
  const { supabase } = await requireUser();
  if (!Array.isArray(albumIds)) return false;
  const ids = [...new Set(albumIds.filter((id) => typeof id === "string" && UUID_RE.test(id)))].slice(0, 5);

  const { error } = await supabase.rpc("set_favorite_albums", { album_ids: ids });
  if (error) return false;

  revalidatePath("/profile", "layout");
  return true;
}
