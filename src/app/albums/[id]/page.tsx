import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { StarDisplay } from "@/components/StarDisplay";
import { TrackRow } from "@/components/TrackRow";
import { AlbumRatingForm } from "@/components/AlbumRatingForm";
import { StreamingLinks } from "@/components/StreamingLinks";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate, formatYear, average } from "@/lib/format";
import { AlbumSleeve } from "@/components/AlbumSleeve";
import { PlayRecordButton } from "@/components/PlayRecordButton";
import { HeaderRating, MyRatingProvider, REVIEW_SECTION_ID } from "@/components/MyAlbumRating";
import { ReviewReplies, type ReplyView } from "@/components/ReviewReplies";
import { RemoveReviewButton } from "@/components/RemoveReviewButton";
import { getViewer } from "@/lib/viewer";
import { INTL_TAGS } from "@/i18n/locales";
import { logListen, deleteListen, toggleWatchlist } from "@/app/albums/[id]/actions";

export default async function AlbumPage(props: PageProps<"/albums/[id]">) {
  const t = await getTranslations("Album");
  const locale = await getLocale();
  const intlLocale = INTL_TAGS[locale];
  const { id } = await props.params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // listens/watchlist only depend on `user` and `id` (both already known),
  // not on album/tracks/ratings — running all five in one Promise.all
  // instead of a second round-trip after saves a full network round-trip
  // on every load for a logged-in user.
  const [{ data: album }, { data: tracks }, { data: ratings }, listensResult, watchResult] =
    await Promise.all([
      supabase.from("albums").select("*, artist:artists(*)").eq("id", id).single(),
      supabase.from("tracks").select("*").eq("album_id", id).order("track_number"),
      supabase
        .from("album_ratings")
        .select("*, profile:profiles(username, display_name)")
        .eq("album_id", id)
        .order("updated_at", { ascending: false }),
      user
        ? supabase
            .from("listens")
            .select("id, listened_at")
            .eq("album_id", id)
            .eq("user_id", user.id)
            .order("listened_at", { ascending: false })
        : Promise.resolve({ data: null }),
      user
        ? supabase
            .from("watchlist")
            .select("id")
            .eq("album_id", id)
            .eq("user_id", user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  if (!album) notFound();

  // Discjockeys moderate: they can remove any review or reply.
  const { profile: viewerProfile } = await getViewer();
  const canModerate = viewerProfile?.role === "discjockey";

  const myListens = listensResult.data ?? [];
  const myWatchlistEntry = watchResult.data ?? null;

  const trackIds = (tracks ?? []).map((t) => t.id);
  const { data: trackRatings } =
    trackIds.length > 0
      ? await supabase.from("track_ratings").select("*").in("track_id", trackIds)
      : { data: [] as { track_id: string; rating: number; user_id: string }[] };

  const ratedValues = (ratings ?? [])
    .map((r) => r.rating)
    .filter((r): r is number => r != null);
  const avgAlbumRating = average(ratedValues);
  const myRating = user ? ratings?.find((r) => r.user_id === user.id) ?? null : null;
  // Every written review, the viewer's own included (so they see the
  // replies it got).
  const reviews = (ratings ?? []).filter((r) => r.review);

  // Before the 2026-12-08 migration the table doesn't exist: the query then
  // fails and the page simply shows no replies.
  const { data: replyRows } =
    reviews.length > 0
      ? await supabase
          .from("review_replies")
          .select("*, profile:profiles(username, display_name)")
          .in("rating_id", reviews.map((r) => r.id))
          .order("created_at")
      : { data: [] };
  const repliesByRating = new Map<string, ReplyView[]>();
  for (const reply of replyRows ?? []) {
    const list = repliesByRating.get(reply.rating_id) ?? [];
    list.push({
      id: reply.id,
      body: reply.body,
      userId: reply.user_id,
      username: reply.profile.username,
      displayName: reply.profile.display_name,
      dateLabel: formatDate(reply.created_at, intlLocale),
    });
    repliesByRating.set(reply.rating_id, list);
  }

  const trackRatingsByTrack = new Map<
    string,
    { values: number[]; mine: number | null }
  >();
  for (const t of tracks ?? []) trackRatingsByTrack.set(t.id, { values: [], mine: null });
  for (const tr of trackRatings ?? []) {
    const entry = trackRatingsByTrack.get(tr.track_id);
    if (!entry) continue;
    entry.values.push(tr.rating);
    if (user && tr.user_id === user.id) entry.mine = tr.rating;
  }

  return (
    <MyRatingProvider
      albumId={album.id}
      signedIn={!!user}
      initialRating={myRating?.rating ?? null}
      initialReview={myRating?.review ?? null}
    >
    <div className="flex flex-col gap-8">
      <div className="flex flex-col sm:flex-row gap-6">
        <div className="w-52 shrink-0 mx-auto sm:mx-0">
          <PlayRecordButton
            album={{
              id: album.id,
              title: album.title,
              artistName: album.artist.name,
              coverUrl: album.cover_url,
              releaseDate: album.release_date,
            }}
            tracks={tracks ?? []}
            label={t("playRecordLabel", { title: album.title })}
            className="block w-full pr-4"
          >
            <AlbumSleeve
              coverUrl={album.cover_url}
              title={album.title}
              sizes="208px"
              priority
            />
          </PlayRecordButton>
          <p className="mt-2 text-center text-xs text-muted">{t("playRecordHint")}</p>
        </div>

        <div className="flex-1 min-w-0">
          <h1 className="text-4xl sm:text-5xl leading-tight">{album.title}</h1>
          <Link
            href={`/artists/${album.artist.id}`}
            className="text-lg text-muted hover:text-accent transition"
          >
            {album.artist.name}
          </Link>
          <p className="text-sm text-muted mt-1">
            {formatYear(album.release_date)}
          </p>

          <div className="mt-3 flex items-center gap-3">
            <StarDisplay rating={avgAlbumRating} size="text-lg" showValue />
            <span className="text-sm text-muted">
              {t("ratingsCount", { count: ratedValues.length })}
            </span>
          </div>

          <div>
            <HeaderRating />
          </div>

          {album.description && (
            <p className="mt-4 text-sm text-foreground/80 max-w-2xl">
              {album.description}
            </p>
          )}

          <div className="mt-4">
            <StreamingLinks artist={album.artist.name} title={album.title} />
          </div>

          {user ? (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <form action={logListen}>
                <input type="hidden" name="albumId" value={album.id} />
                <SubmitButton
                  pendingText="..."
                  className="rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-black hover:bg-accent-hover transition cursor-pointer disabled:opacity-60"
                >
                  {myListens.length > 0 ? t("listenAgain") : t("markAsListened")}
                </SubmitButton>
              </form>
              <form action={toggleWatchlist}>
                <input type="hidden" name="albumId" value={album.id} />
                <input
                  type="hidden"
                  name="isOnWatchlist"
                  value={String(!!myWatchlistEntry)}
                />
                <SubmitButton
                  pendingText="..."
                  className="rounded-full border border-border px-4 py-1.5 text-sm font-medium hover:bg-surface-hover transition cursor-pointer disabled:opacity-60"
                >
                  {myWatchlistEntry ? t("removeFromWatchlist") : t("addToWatchlist")}
                </SubmitButton>
              </form>
              {myListens.length > 0 && (
                <span className="text-xs text-muted">
                  {t("listenedTimes", {
                    count: myListens.length,
                    date: formatDate(myListens[0].listened_at, intlLocale),
                  })}
                </span>
              )}
            </div>
          ) : (
            <p className="mt-5 text-sm text-muted">
              {t.rich("loginPrompt", {
                login: (chunks) => (
                  <Link href="/login" className="text-accent hover:underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          )}
        </div>
      </div>

      {user && myListens.length > 0 && (
        <section>
          <h2 className="text-2xl mb-2">{t("yourDiaryForAlbum")}</h2>
          <ul className="flex flex-col gap-1">
            {myListens.map((listen) => (
              <li
                key={listen.id}
                className="flex items-center justify-between text-sm text-muted"
              >
                <span>{t("listenedOn", { date: formatDate(listen.listened_at, intlLocale) })}</span>
                <form action={deleteListen}>
                  <input type="hidden" name="listenId" value={listen.id} />
                  <input type="hidden" name="albumId" value={album.id} />
                  <SubmitButton
                    pendingText="..."
                    className="text-xs text-muted hover:text-danger cursor-pointer"
                  >
                    {t("delete")}
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-2xl mb-2">{t("tracks")}</h2>
        <div className="rounded-lg border border-border bg-surface px-4">
          {(tracks ?? []).map((track) => {
            const entry = trackRatingsByTrack.get(track.id);
            return (
              <TrackRow
                key={track.id}
                track={track}
                albumId={album.id}
                initialUserRating={entry?.mine ?? null}
                avgRating={average(entry?.values ?? [])}
                ratingCount={entry?.values.length ?? 0}
                canRate={!!user}
              />
            );
          })}
          {(tracks ?? []).length === 0 && (
            <p className="py-4 text-sm text-muted">{t("noTracksListed")}</p>
          )}
        </div>
      </section>

      {user && (
        <section id={REVIEW_SECTION_ID} className="scroll-mt-24">
          <h2 className="text-2xl mb-2">{t("yourReview")}</h2>
          <AlbumRatingForm />
        </section>
      )}

      <section>
        <h2 className="text-2xl mb-2">
          {t("reviews", { count: reviews.length })}
        </h2>
        <div className="flex flex-col gap-4">
          {reviews.map((r) => (
            <article
              key={r.id}
              className="rounded-lg border border-border bg-surface p-4"
            >
              <div className="flex items-center justify-between">
                <Link
                  href={`/profile/${r.profile.username}`}
                  className="font-medium hover:text-accent transition"
                >
                  {r.profile.display_name || r.profile.username}
                  {user && r.user_id === user.id && (
                    <span className="ml-2 text-xs font-normal text-muted">{t("you")}</span>
                  )}
                </Link>
                <StarDisplay rating={r.rating} size="text-sm" />
              </div>
              <p className="mt-2 text-sm text-foreground/90 whitespace-pre-wrap">
                {r.review}
              </p>
              <div className="mt-2 flex items-center gap-3 text-xs text-muted">
                <span>{formatDate(r.updated_at, intlLocale)}</span>
                {canModerate && <RemoveReviewButton ratingId={r.id} albumId={album.id} />}
              </div>
              <ReviewReplies
                ratingId={r.id}
                albumId={album.id}
                replies={repliesByRating.get(r.id) ?? []}
                viewerId={user?.id ?? null}
                canModerate={canModerate}
              />
            </article>
          ))}
          {reviews.length === 0 && (
            <p className="text-muted text-sm">{t("noReviewsForAlbum")}</p>
          )}
        </div>
      </section>
    </div>
    </MyRatingProvider>
  );
}
