import Link from "next/link";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { AlbumCard, ALBUM_GRID } from "@/components/AlbumCard";
import { AlbumFilters } from "@/components/AlbumFilters";
import { DEFAULT_SORT } from "@/lib/album-sort";
import { SkeletonAlbumGrid } from "@/components/Skeleton";
import { importAlbumsForSearch } from "@/lib/search-import";

const PAGE_SIZE = 60;
// "Shuffle" draws its random page from up to this many matching albums.
const SHUFFLE_POOL = 2000;

// Shown as one-tap chips above the grid, when the catalog has them (the full
// list stays in the genre dropdown).
const FEATURED_GENRES = [
  "Rock",
  "Hip Hop",
  "Pop",
  "Electronic",
  "Jazz",
  "Alternative",
  "R&B",
  "Soul",
  "Metal",
  "Folk",
  "Chanson Française",
  "Classical",
  "Reggae",
  "K-Pop",
  "Country",
  "Punk",
  "Soundtrack",
  "Latin",
];

type Filters = {
  q: string;
  genre: string;
  year: string;
  sort: string;
  page: number;
  /** Changes on every "reshuffle" so the random page is drawn again. */
  shuffle: string;
};

export default async function AlbumsPage(props: PageProps<"/albums">) {
  const t = await getTranslations("Albums");
  const params = await props.searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const genre = typeof params.genre === "string" ? params.genre : "";
  const yearParam = typeof params.year === "string" ? params.year : "";
  const year = /^\d{4}$/.test(yearParam) ? yearParam : "";
  const sort = typeof params.sort === "string" ? params.sort : DEFAULT_SORT;
  const page = Math.max(1, Math.trunc(Number(params.page)) || 1);
  const shuffle = typeof params.r === "string" ? params.r : "";

  const supabase = await createClient();

  const [{ data: genreRows }, { data: yearRows }] = await Promise.all([
    supabase.rpc("distinct_album_genres"),
    supabase.rpc("distinct_album_years"),
  ]);
  const genres = (genreRows ?? []).map((r) => r.genre);
  const years = (yearRows ?? []).map((r) => r.year);
  const filters: Filters = { q, genre, year, sort, page, shuffle };

  const chips = FEATURED_GENRES.filter((g) => genres.includes(g));
  function genreHref(value: string) {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (value) sp.set("genre", value);
    if (year) sp.set("year", year);
    if (sort !== DEFAULT_SORT) sp.set("sort", sort);
    const qs = sp.toString();
    return `/albums${qs ? `?${qs}` : ""}`;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <h1 className="text-2xl font-bold">
          {q ? t("resultsFor", { query: q }) : genre ? genre : t("allAlbums")}
        </h1>
        <Suspense fallback={null}>
          <AlbumFilters genres={genres} years={years} />
        </Suspense>
      </div>

      {chips.length > 0 && (
        <nav
          aria-label={t("genresLabel")}
          className="-mx-4 mb-7 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {["", ...chips].map((value) => {
            const active = value === genre;
            return (
              <Link
                key={value || "all"}
                href={genreHref(value)}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs whitespace-nowrap transition ${
                  active
                    ? "border-accent bg-accent text-black"
                    : "border-border text-muted hover:border-accent/60 hover:text-foreground"
                }`}
              >
                {value || t("allGenresChip")}
              </Link>
            );
          })}
        </nav>
      )}

      {/* A search first checks Deezer/iTunes and imports what's missing, which
          can take a few seconds: the header shows at once and the results
          stream in behind a "restocking" notice. Keyed on the filters so a
          new search shows the notice again instead of keeping old results. */}
      <Suspense
        key={JSON.stringify(filters)}
        fallback={q ? <RestockingNotice query={q} /> : <SkeletonAlbumGrid count={12} />}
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

function sample<T>(items: T[], count: number) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, count);
}

async function AlbumResults({ q, genre, year, sort, page, shuffle }: Filters) {
  const t = await getTranslations("Albums");
  const supabase = await createClient();

  let searchFilter: string | null = null;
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
    searchFilter = orParts.join(",");
  }

  // Same filters for the page query and the shuffle pool.
  function filtered<S extends string>(select: S, options?: { count: "exact" }) {
    let query = supabase.from("albums").select(select, options);
    if (genre) query = query.eq("genre", genre);
    if (year) {
      query = query
        .gte("release_date", `${year}-01-01`)
        .lt("release_date", `${Number(year) + 1}-01-01`);
    }
    if (searchFilter) query = query.or(searchFilter);
    return query;
  }

  let albums;
  let totalPages = 1;
  if (sort === "shuffle") {
    const { data: pool } = await filtered("id").limit(SHUFFLE_POOL);
    const ids = sample((pool ?? []).map((a) => a.id), PAGE_SIZE);
    const { data } =
      ids.length > 0
        ? await filtered("*, artist:artists(*)").in("id", ids)
        : { data: [] };
    const position = new Map(ids.map((id, i) => [id, i]));
    albums = (data ?? []).sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  } else {
    let query = filtered("*, artist:artists(*)", { count: "exact" });
    if (sort === "title") {
      query = query.order("title", { ascending: true });
    } else if (sort === "newest") {
      query = query.order("created_at", { ascending: false });
    } else if (sort === "popular") {
      query = query
        .order("ratings_count", { ascending: false })
        .order("avg_rating", { ascending: false, nullsFirst: false });
    } else {
      // Already out only: announced albums (dated next year, often still
      // without a cover) would otherwise fill the top of the page.
      query = query
        .lte("release_date", new Date().toISOString().slice(0, 10))
        .order("release_date", { ascending: false, nullsFirst: false })
        .order("title", { ascending: true });
    }
    const offset = (page - 1) * PAGE_SIZE;
    const { data, count } = await query.range(offset, offset + PAGE_SIZE - 1);
    albums = data ?? [];
    totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  }

  function pageHref(p: number, extra?: Record<string, string>) {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (genre) sp.set("genre", genre);
    if (year) sp.set("year", year);
    if (sort !== DEFAULT_SORT) sp.set("sort", sort);
    if (p > 1) sp.set("page", String(p));
    for (const [k, v] of Object.entries(extra ?? {})) sp.set(k, v);
    const qs = sp.toString();
    return `/albums${qs ? `?${qs}` : ""}`;
  }

  return (
    <>
      {sort === "shuffle" && albums.length > 0 && (
        <div className="mb-5 flex justify-end">
          <Link
            // A new URL each time (r=1, 2, 3...) so the page is drawn again.
            href={pageHref(1, { r: String((Number(shuffle) || 0) + 1) })}
            prefetch={false}
            className="inline-flex items-center gap-2 rounded-full border border-accent/60 px-4 py-1.5 text-xs uppercase tracking-[0.18em] text-accent hover:bg-accent hover:text-black transition"
          >
            <span aria-hidden>🎲</span> {t("reshuffle")}
          </Link>
        </div>
      )}

      <div className={`${ALBUM_GRID} album-grid-rise`}>
        {albums.map((album) => (
          <AlbumCard fluid key={album.id} album={album} avgRating={album.avg_rating} />
        ))}
        {albums.length === 0 && (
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
