import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { AlbumCard } from "@/components/AlbumCard";
import { ScrollRow } from "@/components/ScrollRow";
import { StarDisplay } from "@/components/StarDisplay";
import { formatDate } from "@/lib/format";
import { RECENT_RELEASE_WEEKS, recentReleaseRange } from "@/lib/recent-releases";
import { shouldSkipImageOptimization } from "@/lib/cover";
import { INTL_TAGS } from "@/i18n/locales";
import type { Album, Artist } from "@/lib/supabase/types";

const ROW_SIZE = 10;

// Numbered, magazine-style section heading: "N° 01 — eyebrow", serif title,
// optional link on the right, and a thin gold rule underneath.
function SectionHeader({
  index,
  eyebrow,
  title,
  aside,
}: {
  index: number;
  eyebrow: string;
  title: string;
  aside?: ReactNode;
}) {
  return (
    <header className="mb-5">
      <p className="eyebrow mb-1.5">
        N° {String(index).padStart(2, "0")} — {eyebrow}
      </p>
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-3xl leading-tight">{title}</h2>
        {aside && <div className="shrink-0 pb-1">{aside}</div>}
      </div>
      <div className="hairline mt-3" />
    </header>
  );
}

function SeeAll({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="text-[11px] uppercase tracking-[0.18em] text-muted hover:text-accent transition"
    >
      {label} →
    </Link>
  );
}

export default async function HomePage() {
  const t = await getTranslations("Home");
  const locale = await getLocale();
  const intlLocale = INTL_TAGS[locale];
  const supabase = await createClient();
  // Same per-request answer as the Navbar, so both always agree on whether
  // the visitor is signed in.
  const { user } = await getViewer();

  const releases = recentReleaseRange();

  const [{ data: monthAlbums }, { data: popularAlbums }, { data: recentReviews }] =
    await Promise.all([
      supabase
        .from("albums")
        .select("*, artist:artists(*)")
        .gte("release_date", releases.from)
        .lte("release_date", releases.to)
        .order("release_date", { ascending: false })
        .limit(ROW_SIZE),
      supabase
        .from("albums")
        .select("*, artist:artists(*)")
        .order("ratings_count", { ascending: false })
        .order("avg_rating", { ascending: false, nullsFirst: false })
        .limit(ROW_SIZE),
      supabase
        .from("album_ratings")
        .select(
          "*, album:albums(*, artist:artists(*)), profile:profiles(username, display_name)",
        )
        .not("review", "is", null)
        .order("updated_at", { ascending: false })
        .limit(8),
    ]);

  // "Your feed": latest ratings and reviews from the members you follow.
  let followsSomeone = false;
  let feed: NonNullable<typeof recentReviews> = [];
  if (user) {
    const { data: follows } = await supabase
      .from("follows")
      .select("followee_id")
      .eq("follower_id", user.id)
      .limit(500);
    const followeeIds = (follows ?? []).map((f) => f.followee_id);
    followsSomeone = followeeIds.length > 0;
    if (followsSomeone) {
      const { data } = await supabase
        .from("album_ratings")
        .select(
          "*, album:albums(*, artist:artists(*)), profile:profiles(username, display_name)",
        )
        .in("user_id", followeeIds)
        .order("updated_at", { ascending: false })
        .limit(6);
      feed = data ?? [];
    }
  }

  let randomAlbums: (Album & { artist: Pick<Artist, "id" | "name"> })[] = [];
  if (user) {
    const { data: randomRows } = await supabase.rpc("random_unlistened_albums", {
      target_user_id: user.id,
      result_limit: ROW_SIZE,
    });
    if (randomRows && randomRows.length > 0) {
      const artistIds = [...new Set(randomRows.map((a) => a.artist_id))];
      const { data: artists } = await supabase
        .from("artists")
        .select("*")
        .in("id", artistIds);
      const artistById = new Map((artists ?? []).map((a) => [a.id, a]));
      randomAlbums = randomRows.flatMap((a) => {
        const artist = artistById.get(a.artist_id);
        return artist ? [{ ...a, artist }] : [];
      });
    }
  }

  const emphasis = (chunks: ReactNode) => <em className="text-accent">{chunks}</em>;

  // One review / rating line, used by "Your feed" and "Recent reviews".
  const renderReview = (r: NonNullable<typeof recentReviews>[number]) => (
      <article key={r.id} className="flex items-start gap-4">
        <Link href={`/albums/${r.album.id}`} className="shrink-0">
          {r.album.cover_url ? (
            <div className="relative h-20 w-20 overflow-hidden rounded-sm shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
              <Image
                src={r.album.cover_url}
                alt={r.album.title}
                fill
                sizes="80px"
                unoptimized={shouldSkipImageOptimization(r.album.cover_url)}
                className="object-cover"
              />
            </div>
          ) : (
            <div className="h-20 w-20 rounded-sm bg-surface border border-border" />
          )}
        </Link>
        <div className="min-w-0 flex-1">
          {r.review && (
            <p className="font-display text-lg italic leading-snug text-foreground/95 line-clamp-3">
              « {r.review} »
            </p>
          )}
          <p className="mt-2 text-xs text-muted">
            {t.rich("reviewLine", {
              userName: r.profile.display_name || r.profile.username,
              albumTitle: r.album.title,
              artist: r.album.artist.name,
              user: (chunks) => (
                <Link
                  href={`/profile/${r.profile.username}`}
                  className="font-medium text-foreground hover:text-accent"
                >
                  {chunks}
                </Link>
              ),
              album: (chunks) => (
                <Link
                  href={`/albums/${r.album.id}`}
                  className="font-medium text-foreground hover:text-accent"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
          <div className="mt-1 flex items-center gap-3">
            <StarDisplay rating={r.rating} size="text-xs" />
            <span className="text-[11px] text-muted/70">
              {formatDate(r.updated_at, intlLocale)}
            </span>
          </div>
        </div>
      </article>
  );
  let sectionIndex = 0;

  return (
    <div className="flex flex-col gap-16">
      {!user ? (
        <section className="py-12 sm:py-20 text-center">
          <p className="eyebrow mb-5">{t("heroEyebrow")}</p>
          <h1 className="mx-auto max-w-3xl text-5xl sm:text-6xl leading-[1.05]">
            {t.rich("heroTitle", { em: emphasis })}
          </h1>
          <p className="mx-auto mt-6 mb-9 max-w-xl text-muted leading-relaxed">
            {t("heroSubtitle")}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              href="/signup"
              className="rounded-full bg-accent px-6 py-2.5 text-[11px] font-medium uppercase tracking-[0.2em] text-black hover:bg-accent-hover transition"
            >
              {t("createAccount")}
            </Link>
            <Link
              href="/albums"
              className="rounded-full border border-border px-6 py-2.5 text-[11px] uppercase tracking-[0.2em] text-foreground/90 hover:border-accent/60 hover:text-accent transition"
            >
              {t("browseAlbums")}
            </Link>
          </div>
          <p className="mt-10 font-display italic text-lg text-muted">{t("heroFootnote")}</p>
        </section>
      ) : (
        <section className="pt-2">
          <p className="eyebrow mb-2">{t("memberEyebrow")}</p>
          <h1 className="text-4xl sm:text-5xl leading-tight">
            {t.rich("memberTitle", { em: emphasis })}
          </h1>
        </section>
      )}

      {user && (
        <section>
          <SectionHeader
            index={++sectionIndex}
            eyebrow={t("feedEyebrow")}
            title={t("feed")}
          />
          {feed.length > 0 ? (
            <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">{feed.map(renderReview)}</div>
          ) : (
            <p className="text-muted text-sm italic">
              {followsSomeone ? t("feedEmpty") : t("feedNoFollows")}
            </p>
          )}
        </section>
      )}

      <section>
        <SectionHeader
          index={++sectionIndex}
          eyebrow={t("releasesEyebrow", { weeks: RECENT_RELEASE_WEEKS })}
          title={t("releasesThisMonth")}
          aside={<SeeAll href="/albums/mois" label={t("seeAll")} />}
        />
        {monthAlbums && monthAlbums.length > 0 ? (
          <ScrollRow>
            {monthAlbums.map((album) => (
              <AlbumCard key={album.id} album={album} avgRating={album.avg_rating} />
            ))}
          </ScrollRow>
        ) : (
          <p className="text-muted text-sm italic">{t("noReleasesThisMonth")}</p>
        )}
      </section>

      <section>
        <SectionHeader
          index={++sectionIndex}
          eyebrow={t("mostListenedEyebrow")}
          title={t("mostListened")}
          aside={<SeeAll href="/albums/populaires" label={t("seeAll")} />}
        />
        {popularAlbums && popularAlbums.length > 0 ? (
          <ScrollRow>
            {popularAlbums.map((album) => (
              <AlbumCard key={album.id} album={album} avgRating={album.avg_rating} />
            ))}
          </ScrollRow>
        ) : (
          <p className="text-muted text-sm italic">{t("noRatedAlbumsYet")}</p>
        )}
      </section>

      {user && randomAlbums.length > 0 && (
        <section>
          <SectionHeader
            index={++sectionIndex}
            eyebrow={t("discoverEyebrow")}
            title={t("discover")}
            aside={<span className="text-xs italic text-muted">{t("discoverSubtitle")}</span>}
          />
          <ScrollRow>
            {randomAlbums.map((album) => (
              <AlbumCard key={album.id} album={album} avgRating={album.avg_rating} />
            ))}
          </ScrollRow>
        </section>
      )}

      <section>
        <SectionHeader
          index={++sectionIndex}
          eyebrow={t("reviewsEyebrow")}
          title={t("recentReviews")}
        />
        <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
          {recentReviews?.map(renderReview)}
          {recentReviews?.length === 0 && (
            <p className="text-muted text-sm italic">{t("noReviewsYet")}</p>
          )}
        </div>
      </section>
    </div>
  );
}
