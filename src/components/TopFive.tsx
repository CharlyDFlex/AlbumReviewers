"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { shouldSkipImageOptimization } from "@/lib/cover";
import { saveTopFive } from "@/app/profile/[username]/actions";

export type TopFiveAlbum = {
  id: string;
  title: string;
  coverUrl: string | null;
  artistName: string;
};

const SLOTS = 5;

/**
 * A member's Top 5 albums. Read-only for visitors; on your own profile each
 * slot can be filled from a search, moved left/right or removed. Changes
 * show at once and are saved in the background (rolled back if that fails).
 */
export function TopFive({
  initial,
  editable,
  suggestions = [],
}: {
  initial: TopFiveAlbum[];
  editable: boolean;
  /** Shown in the picker before anything is typed (e.g. your best-rated albums). */
  suggestions?: TopFiveAlbum[];
}) {
  const t = useTranslations("TopFive");
  const [albums, setAlbums] = useState(initial);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function commit(next: TopFiveAlbum[]) {
    const previous = albums;
    setAlbums(next);
    setError(false);
    startTransition(async () => {
      const ok = await saveTopFive(next.map((a) => a.id)).catch(() => false);
      if (!ok) {
        setAlbums(previous);
        setError(true);
      }
    });
  }

  function move(index: number, by: -1 | 1) {
    const target = index + by;
    if (target < 0 || target >= albums.length) return;
    const next = [...albums];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  }

  function add(album: TopFiveAlbum) {
    if (albums.length >= SLOTS || albums.some((a) => a.id === album.id)) return;
    commit([...albums, album]);
    if (albums.length + 1 >= SLOTS) setPicking(false);
  }

  if (!editable && albums.length === 0) return null;

  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-2xl">{t("title")}</h2>
        {editable && pending && <span className="text-xs text-muted">{t("saving")}</span>}
      </div>

      <ol className="grid grid-cols-3 gap-3 sm:grid-cols-5 sm:gap-4">
        {albums.map((album, index) => (
          <li key={album.id} className="group relative flex flex-col gap-1.5">
            <Link
              href={`/albums/${album.id}`}
              className="relative block aspect-square overflow-hidden rounded-sm border border-border bg-surface shadow-[0_10px_24px_rgba(0,0,0,0.45)] transition group-hover:-translate-y-0.5"
            >
              {album.coverUrl ? (
                <Image
                  src={album.coverUrl}
                  alt={album.title}
                  fill
                  sizes="(min-width: 640px) 180px, 30vw"
                  unoptimized={shouldSkipImageOptimization(album.coverUrl)}
                  className="object-cover"
                />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center bg-sleeve-paper p-2 text-center text-xs font-semibold text-[#2a1e14]">
                  {album.title}
                </span>
              )}
              <span className="absolute left-1.5 top-1 font-display text-3xl leading-none text-accent drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
                {index + 1}
              </span>
            </Link>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{album.title}</p>
              <p className="truncate text-xs text-muted">{album.artistName}</p>
            </div>
            {editable && (
              <div className="flex items-center gap-1 text-xs text-muted">
                <button
                  type="button"
                  onClick={() => move(index, -1)}
                  disabled={index === 0}
                  aria-label={t("moveLeft", { title: album.title })}
                  className="rounded px-1.5 py-0.5 hover:bg-surface-hover hover:text-foreground transition cursor-pointer disabled:invisible"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => move(index, 1)}
                  disabled={index === albums.length - 1}
                  aria-label={t("moveRight", { title: album.title })}
                  className="rounded px-1.5 py-0.5 hover:bg-surface-hover hover:text-foreground transition cursor-pointer disabled:invisible"
                >
                  →
                </button>
                <button
                  type="button"
                  onClick={() => commit(albums.filter((a) => a.id !== album.id))}
                  aria-label={t("remove", { title: album.title })}
                  className="ml-auto rounded px-1.5 py-0.5 hover:text-danger transition cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}
          </li>
        ))}

        {editable &&
          Array.from({ length: SLOTS - albums.length }, (_, i) => (
            <li key={`empty-${i}`}>
              <button
                type="button"
                onClick={() => setPicking(true)}
                className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-sm border border-dashed border-border text-muted hover:border-accent hover:text-accent transition cursor-pointer"
              >
                <span className="font-display text-3xl leading-none">{albums.length + i + 1}</span>
                <span className="text-[10px] uppercase tracking-[0.18em]">{t("add")}</span>
              </button>
            </li>
          ))}
      </ol>

      {editable && albums.length === 0 && !picking && (
        <p className="mt-3 text-sm text-muted">{t("emptyOwn")}</p>
      )}
      {error && <p className="mt-3 text-sm text-danger">{t("error")}</p>}

      {editable && picking && albums.length < SLOTS && (
        <AlbumPicker
          exclude={albums.map((a) => a.id)}
          suggestions={suggestions}
          onPick={add}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  );
}

function AlbumPicker({
  exclude,
  suggestions,
  onPick,
  onClose,
}: {
  exclude: string[];
  suggestions: TopFiveAlbum[];
  onPick: (album: TopFiveAlbum) => void;
  onClose: () => void;
}) {
  const t = useTranslations("TopFive");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TopFiveAlbum[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Search titles and artist names, a moment after typing stops.
  useEffect(() => {
    const q = query.trim().replace(/[(),%_\\]/g, " ").trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const supabase = createClient();
      const { data: artists } = await supabase
        .from("artists")
        .select("id")
        .ilike("name", `%${q}%`)
        .limit(50);
      const artistIds = (artists ?? []).map((a) => a.id);
      const filter =
        artistIds.length > 0
          ? `title.ilike.%${q}%,artist_id.in.(${artistIds.join(",")})`
          : `title.ilike.%${q}%`;
      const { data } = await supabase
        .from("albums")
        .select("id, title, cover_url, artist:artists(name)")
        .or(filter)
        .order("ratings_count", { ascending: false })
        .limit(12);
      if (cancelled) return;
      setResults(
        (data ?? []).map((a) => ({
          id: a.id,
          title: a.title,
          coverUrl: a.cover_url,
          artistName: a.artist.name,
        })),
      );
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const searching = query.trim().length >= 2;
  const list = (searching ? (results ?? []) : suggestions).filter((a) => !exclude.includes(a.id));

  return (
    <div className="mt-4 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
          }}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-accent"
        />
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 text-xs text-muted hover:text-foreground transition cursor-pointer"
        >
          {t("close")}
        </button>
      </div>

      {!searching && suggestions.length > 0 && (
        <p className="mt-3 text-xs uppercase tracking-[0.18em] text-muted">{t("fromYourRatings")}</p>
      )}

      <ul className="mt-2 flex flex-col divide-y divide-border">
        {list.map((album) => (
          <li key={album.id}>
            <button
              type="button"
              onClick={() => onPick(album)}
              className="flex w-full items-center gap-3 py-2 text-left hover:bg-surface-hover transition cursor-pointer"
            >
              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-sm border border-border bg-background">
                {album.coverUrl && (
                  <Image
                    src={album.coverUrl}
                    alt=""
                    fill
                    sizes="40px"
                    unoptimized={shouldSkipImageOptimization(album.coverUrl)}
                    className="object-cover"
                  />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{album.title}</span>
                <span className="block truncate text-xs text-muted">{album.artistName}</span>
              </span>
              <span className="shrink-0 pr-1 text-xs text-accent">+</span>
            </button>
          </li>
        ))}
      </ul>

      {searching && results !== null && list.length === 0 && (
        <p className="mt-2 text-sm text-muted">{t("noResults")}</p>
      )}
    </div>
  );
}
