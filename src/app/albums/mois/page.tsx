import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { AlbumCard, ALBUM_GRID } from "@/components/AlbumCard";
import { RECENT_RELEASE_WEEKS, recentReleaseRange } from "@/lib/recent-releases";

export default async function RecentReleasesPage() {
  const t = await getTranslations("AlbumsThisMonth");
  const { from, to } = recentReleaseRange();

  const supabase = await createClient();
  const { data: albums } = await supabase
    .from("albums")
    .select("*, artist:artists(*)")
    .gte("release_date", from)
    .lte("release_date", to)
    .order("release_date", { ascending: false })
    .order("ratings_count", { ascending: false });

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="eyebrow mb-1.5">{t("eyebrow", { weeks: RECENT_RELEASE_WEEKS })}</p>
          <h1 className="text-4xl leading-tight">{t("title")}</h1>
        </div>
        <Link href="/albums" className="text-sm text-accent hover:underline">
          {t("fullCatalog")}
        </Link>
      </div>

      <div className={`${ALBUM_GRID} album-grid-rise`}>
        {albums?.map((album) => (
          <AlbumCard fluid key={album.id} album={album} avgRating={album.avg_rating} />
        ))}
        {albums?.length === 0 && (
          <p className="col-span-full text-muted text-sm">{t("noReleasesThisMonth")}</p>
        )}
      </div>
    </div>
  );
}
