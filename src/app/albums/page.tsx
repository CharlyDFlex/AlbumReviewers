import Link from "next/link";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { AlbumCard, ALBUM_GRID } from "@/components/AlbumCard";
import { AlbumFilters } from "@/components/AlbumFilters";
import { importAlbumsForSearch } from "@/lib/search-import";

const PAGE_SIZE = 60;

type Filters = { q: string; genre: string; year: string; sort: string; page: number };

export default async function AlbumsPage(props: PageProps<"/albums">) {
  const t = await getTranslations("Albums");
  const params = await props.searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const genre = typeof params.genre === "string" ? params.genre : "";
  const yearParam = typeof params.year === "string" ? params.year : "";
  const year = /^\d{4}$/.test(yearParam) ? yearParam : "";
  const sort = typeof params.sort === "string" ? params.sort : "title";
  const page = Math.max(1, Math.trunc(Number(params.page)) || 1);

  const supabase = await createClient();

  const [{ data: genreRows }, { data: yearRows }] = await Promise.all([
    supabase.rpc("distinct_album_genres"),
    supabase.rpc("distinct_album_years"),
  ]);
  const genres = (genreRows ?? []).map((r) => r.genre);
  const years = (yearRows ?? []).map((r) => r.year);
  const filters: Filters = { q, genre, year, sort, page };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h1 className="text-2xl font-bold">
          {q ? t("resultsFor", { query: q }) : t("allAlbums")}
        </h1>
        <Suspense fallback={null}>
          <AlbumFilters genres={genres} years={years} />
        </Suspense>
      </div>

      {/* A search first checks Deezer/iTunes and imports what's missing, which
          can take a few seconds: the header shows at once and the results
          stream in behind a "restocking" notice. Keyed on the filters so a
          new search shows the notice again instead of keeping old results. */}
      <Suspense
        key={JSON.stringify(filters)}
        fallback={q ? <RestockingNotice query={q} /> : null}
      >
        <AlbumResults {...filters} />
      </Suspense>
    </div>
  );
}

async function RestockingNotice({ query }: { query: string }) {
  const t = await getTranslations("Albums");
  return (
    <div role="status" className="flex flex-col items-center gap-5 py-20 text-center">
      <span
        aria-hidden
        className="vinyl h-16 w-16 animate-[spin_2.4s_linear_infinite] motion-reduce:animate-none"
      >
        <span className="vinyl-label bg-accent" />
      </span>
      <div>
        <p className="font-display text-2xl italic">{t("restocking")}</p>
        <p className="mt-2 text-sm text-muted">{t("restockingHint", { query })}</p>
      </div>
    </div>
  );
}

async function AlbumResults({ q, genre, year, sort, page }: Filters) {
  const t = await getTranslations("Albums");
  const supabase = await createClient();

  let query = supabase
    .from("albums")
    .select("*, artist:artists(*)", { count: "exact" });

  if (genre) query = query.eq("genre", genre);
  if (year) {
    query = query
      .gte("release_date", `${year}-01-01`)
      .lt("release_date", `${Number(year) + 1}-01-01`);
  }

  if (q) {
    // Pull matching albums from Deezer/iTunes into the shared catalog first,
    // so they show up in this very search and for everyone afterwards. Runs
    // on every page so pagination stays consistent; the API responses are
    // cached, so later pages don't hit the APIs again.
    const externalIds = await importAlbumsForSearch(q);

    // PostgREST's `.or()` mini-language treats `,` and `(` `)` as syntax
    // (condition separator / grouping), so a raw search term containing
    // them would corrupt the filter rather than just fail to match —
    // strip them rather than trying to escape them.
    const words = q.replace(/[(),]/g, " ").split(/\s+/).filter(Boolean).slice(0, 6);

    // Every word must appear in the title or the artist name, so
    // "fan service caballero" matches title "Fan Service" by "Caballero".
    const wordConditions = await Promise.all(
      words.map(async (word) => {
        const { data: matchingArtists } = await supabase
          .from("artists")
          .select("id")
          .ilike("name", `%${word}%`)
          // keeps the filter URL bounded for common words ("the", "a"...)
          .limit(200);
        const ids = (matchingArtists ?? []).map((a) => a.id);
        return ids.length > 0
          ? `or(title.ilike.%${word}%,artist_id.in.(${ids.join(",")}))`
          : `title.ilike.%${word}%`;
      }),
    );
    const orParts = [
      wordConditions.length === 1 ? wordConditions[0] : `and(${wordConditions.join(",")})`,
    ];
    // Plus whatever the external search matched (tolerates typos).
    if (externalIds.length > 0) orParts.push(`id.in.(${externalIds.join(",")})`);
    query = query.or(orParts.join(","));
  }

  if (sort === "recent") {
    query = query.order("release_date", { ascending: false, nullsFirst: false });
  } else if (sort === "newest") {
    query = query.order("created_at", { ascending: false });
  } else if (sort === "popular") {
    query = query
      .order("ratings_count", { ascending: false })
      .order("avg_rating", { ascending: false, nullsFirst: false });
  } else {
    query = query.order("title", { ascending: true });
  }

  const offset = (page - 1) * PAGE_SIZE;
  const { data: albums, count } = await query.range(offset, offset + PAGE_SIZE - 1);

  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  function pageHref(p: number) {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (genre) sp.set("genre", genre);
    if (year) sp.set("year", year);
    if (sort !== "title") sp.set("sort", sort);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `/albums${qs ? `?${qs}` : ""}`;
  }

  return (
    <>
      <div className={ALBUM_GRID}>
        {albums?.map((album) => (
          <AlbumCard fluid key={album.id} album={album} avgRating={album.avg_rating} />
        ))}
        {albums?.length === 0 && (
          <p className="col-span-full text-muted text-sm">{t("noAlbumsFound")}</p>
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-4 text-sm">
          {page > 1 ? (
            <Link href={pageHref(page - 1)} className="text-accent hover:underline">
              {t("prev")}
            </Link>
          ) : (
            <span className="text-muted">{t("prev")}</span>
          )}
          <span className="text-muted">{t("pageOf", { page, total: totalPages })}</span>
          {page < totalPages ? (
            <Link href={pageHref(page + 1)} className="text-accent hover:underline">
              {t("next")}
            </Link>
          ) : (
            <span className="text-muted">{t("next")}</span>
          )}
        </div>
      )}
    </>
  );
}
