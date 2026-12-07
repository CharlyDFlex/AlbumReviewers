import Link from "next/link";
import { StarDisplay } from "@/components/StarDisplay";
import { AlbumSleeve } from "@/components/AlbumSleeve";
import { AlbumQuickActions } from "@/components/AlbumQuickActions";
import { formatYear } from "@/lib/format";
import type { Artist, Album } from "@/lib/supabase/types";

// Grid for full pages of cards (catalog, search, artist...). Columns stretch
// to fill the row, so there is no leftover gap on the right on phones as
// with fixed-width cards in a wrapping flex row. Use with <AlbumCard fluid>.
export const ALBUM_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]";

export function AlbumCard({
  album,
  avgRating,
  fluid = false,
}: {
  album: Album & { artist: Pick<Artist, "id" | "name"> };
  avgRating?: number | null;
  /** Fill the grid cell instead of the fixed width used in scrolling rows. */
  fluid?: boolean;
}) {
  return (
    // The quick-action buttons sit next to the link, not inside it (no
    // buttons inside <a>); the overlay box mirrors the sleeve's square.
    // `isolate` keeps the buttons' z-index inside the card, so they never
    // show through the sticky header or the open mobile menu.
    <div
      className={`group relative isolate shrink-0 hover:z-10 focus-within:z-10 ${fluid ? "w-full" : "w-36 sm:w-40"}`}
    >
      <Link href={`/albums/${album.id}`} className="flex flex-col gap-2 outline-none">
        {/* Right padding leaves room for the record to slide out on hover */}
        <div className="pr-3">
          <AlbumSleeve
            coverUrl={album.cover_url}
            title={album.title}
            sizes={fluid ? "(min-width: 640px) 200px, 50vw" : "(min-width: 640px) 160px, 144px"}
          />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium group-hover:text-accent transition">
            {album.title}
          </p>
          <p className="truncate text-xs text-muted">
            {album.artist.name}
            {album.release_date ? ` · ${formatYear(album.release_date)}` : ""}
          </p>
          {album.genre && (
            <p className="truncate text-[11px] text-accent/80 mt-0.5">
              {album.genre}
            </p>
          )}
          {avgRating !== undefined && (
            <div className="mt-1">
              <StarDisplay rating={avgRating} size="text-xs" />
            </div>
          )}
        </div>
      </Link>
      <div className="pointer-events-none absolute left-0 top-0 aspect-square w-[calc(100%-0.75rem)] [&>*]:pointer-events-auto">
        <AlbumQuickActions albumId={album.id} albumTitle={album.title} />
      </div>
    </div>
  );
}
