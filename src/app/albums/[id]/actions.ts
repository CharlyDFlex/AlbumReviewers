"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

function parseRating(raw: FormDataEntryValue | null): number | null {
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  if (Number.isNaN(value) || value < 0.5 || value > 5) return null;
  return Math.round(value * 2) / 2;
}

export async function rateAlbum(formData: FormData) {
  const { supabase, user } = await requireUser();
  const albumId = String(formData.get("albumId"));
  const rating = parseRating(formData.get("rating"));
  const reviewRaw = String(formData.get("review") ?? "").trim();
  const review = reviewRaw.length > 0 ? reviewRaw : null;

  await supabase
    .from("album_ratings")
    .upsert(
      { user_id: user.id, album_id: albumId, rating, review },
      { onConflict: "user_id,album_id" },
    );

  revalidatePath(`/albums/${albumId}`);
  revalidatePath("/");
  revalidatePath("/profile", "layout");
}

export async function rateTrack(formData: FormData) {
  const { supabase, user } = await requireUser();
  const trackId = String(formData.get("trackId"));
  const albumId = String(formData.get("albumId"));
  const rating = parseRating(formData.get("rating"));

  if (rating == null) {
    await supabase
      .from("track_ratings")
      .delete()
      .eq("user_id", user.id)
      .eq("track_id", trackId);
  } else {
    await supabase
      .from("track_ratings")
      .upsert(
        { user_id: user.id, track_id: trackId, rating },
        { onConflict: "user_id,track_id" },
      );
  }

  revalidatePath(`/albums/${albumId}`);
}

export async function logListen(formData: FormData) {
  const { supabase, user } = await requireUser();
  const albumId = String(formData.get("albumId"));

  await supabase.from("listens").insert({ user_id: user.id, album_id: albumId });
  await supabase
    .from("watchlist")
    .delete()
    .eq("user_id", user.id)
    .eq("album_id", albumId);

  revalidatePath(`/albums/${albumId}`);
  revalidatePath("/diary");
  revalidatePath("/watchlist");
  revalidatePath("/");
}

export async function deleteListen(formData: FormData) {
  const { supabase, user } = await requireUser();
  const listenId = String(formData.get("listenId"));
  const albumId = String(formData.get("albumId"));

  await supabase.from("listens").delete().eq("id", listenId).eq("user_id", user.id);

  revalidatePath(`/albums/${albumId}`);
  revalidatePath("/diary");
}

export async function toggleWatchlist(formData: FormData) {
  const { supabase, user } = await requireUser();
  const albumId = String(formData.get("albumId"));
  const isOnWatchlist = String(formData.get("isOnWatchlist")) === "true";

  if (isOnWatchlist) {
    await supabase
      .from("watchlist")
      .delete()
      .eq("user_id", user.id)
      .eq("album_id", albumId);
  } else {
    await supabase
      .from("watchlist")
      .upsert(
        { user_id: user.id, album_id: albumId },
        { onConflict: "user_id,album_id" },
      );
  }

  revalidatePath(`/albums/${albumId}`);
  revalidatePath("/watchlist");
  revalidatePath("/");
}

type ActionResult = { ok: true } | { ok: false };

// The stars at the top of the album page: saves only the rating, leaving any
// review text as it is.
export async function rateAlbumStars(albumId: string, value: number | null): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };
  const rating = value == null ? null : parseRating(String(value));

  const { error } = await supabase
    .from("album_ratings")
    .upsert({ user_id: user.id, album_id: albumId, rating }, { onConflict: "user_id,album_id" });
  if (error) return { ok: false };

  revalidatePath(`/albums/${albumId}`);
  revalidatePath("/");
  revalidatePath("/profile", "layout");
  return { ok: true };
}

export async function replyToReview(
  ratingId: string,
  albumId: string,
  body: string,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const text = body.trim();
  if (!user || text.length === 0 || text.length > 2000) return { ok: false };

  const { error } = await supabase
    .from("review_replies")
    .insert({ rating_id: ratingId, user_id: user.id, body: text });
  if (error) return { ok: false };

  revalidatePath(`/albums/${albumId}`);
  return { ok: true };
}

export async function deleteReply(replyId: string, albumId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };

  // RLS decides: authors delete their own replies, discjockeys any reply.
  await supabase.from("review_replies").delete().eq("id", replyId);
  revalidatePath(`/albums/${albumId}`);
  return { ok: true };
}

/**
 * Moderation (discjockeys only, checked by the database function): removes
 * a review's text and the replies under it. The author's star rating stays.
 */
export async function removeReview(ratingId: string, albumId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("moderate_remove_review", { target_rating_id: ratingId });
  if (error) return { ok: false };
  revalidatePath(`/albums/${albumId}`);
  revalidatePath("/");
  return { ok: true };
}
