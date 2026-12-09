"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { VinylDisc } from "@/components/VinylDisc";
import { StreamingLinks } from "@/components/StreamingLinks";
import { shouldSkipImageOptimization } from "@/lib/cover";
import { formatDuration, formatYear } from "@/lib/format";
import type { Track } from "@/lib/supabase/types";
import { topTrackIndex, type PreviewTrack } from "@/lib/previews";
import { PauseIcon, PlayIcon, usePreviewPlayer, VolumeControl } from "@/components/PreviewPlayerProvider";

export type PlayerAlbum = {
  id: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
  releaseDate: string | null;
};

type PlayerTrack = Pick<Track, "id" | "track_number" | "title" | "duration_seconds">;

/**
 * Animation phases, in order:
 *   closed  → sleeve shut, record inside
 *   open    → front cover swings open on its left edge (gatefold)
 *   out     → record slides out of the sleeve, tonearm appears
 *   playing → tonearm drops onto the record, record spins
 * Closing plays the same phases backwards before unmounting.
 */
type Phase = "closed" | "open" | "out" | "playing";

const OPEN_STEPS: [Phase, number][] = [
  ["open", 60],
  ["out", 800],
  ["playing", 1650],
];
const CLOSE_STEPS: [Phase, number][] = [
  ["out", 0],
  ["open", 450],
  ["closed", 1150],
];
const CLOSE_DONE_MS = 1900;

// Loose title match between our tracklist and Deezer's.
function normalizeTitle(title: string) {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s*[([].*?[)\]]/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function VinylPlayer({
  album,
  tracks: initialTracks,
  onClose,
}: {
  album: PlayerAlbum;
  /** Pass tracks when the page already has them; otherwise they're fetched. */
  tracks?: PlayerTrack[];
  onClose: () => void;
}) {
  const t = useTranslations("Player");
  const [phase, setPhase] = useState<Phase>("closed");
  const [closing, setClosing] = useState(false);
  const [fetchedTracks, setFetchedTracks] = useState<PlayerTrack[] | null>(null);
  const tracks = initialTracks ?? fetchedTracks;
  const timers = useRef<number[]>([]);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const player = usePreviewPlayer();
  const { play: playPreview, stop: stopPreview } = player;
  // null while loading, [] when Deezer has nothing for this album.
  const [previews, setPreviews] = useState<PreviewTrack[] | null>(null);
  const autoStarted = useRef(false);
  const isMine = player.nowPlaying?.origin === "record" && player.nowPlaying.album.id === album.id;
  const isMineRef = useRef(isMine);
  useEffect(() => {
    isMineRef.current = isMine;
  }, [isMine]);

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };

  const runSteps = useCallback((steps: [Phase, number][]) => {
    clearTimers();
    for (const [next, delay] of steps) {
      timers.current.push(window.setTimeout(() => setPhase(next), delay));
    }
  }, []);

  // Opening sequence
  useEffect(() => {
    if (prefersReducedMotion()) {
      const id = window.setTimeout(() => setPhase("playing"), 0);
      timers.current.push(id);
    } else {
      runSteps(OPEN_STEPS);
    }
    return clearTimers;
  }, [runSteps]);

  const close = useCallback(() => {
    // Putting the record back stops the music.
    if (isMineRef.current) stopPreview();
    // Second request while already closing (impatient Esc) → close now.
    if (closing || prefersReducedMotion()) {
      clearTimers();
      onClose();
      return;
    }
    setClosing(true);
    runSteps(CLOSE_STEPS);
    timers.current.push(window.setTimeout(onClose, CLOSE_DONE_MS));
  }, [closing, onClose, runSteps, stopPreview]);

  // Esc to close, lock page scroll, move focus into the dialog and give it
  // back to whatever opened it afterwards.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [close]);

  // Look up the 30-second previews while the sleeve opens.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/previews/album/${album.id}`)
      .then((res) => (res.ok ? res.json() : { tracks: [] }))
      .then(
        (data: { tracks: PreviewTrack[] }) => {
          if (!cancelled) setPreviews(data.tracks ?? []);
        },
        () => {
          if (!cancelled) setPreviews([]);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [album.id]);

  // The needle drops → the music starts.
  useEffect(() => {
    if (phase !== "playing" || closing || autoStarted.current || !previews?.length) return;
    autoStarted.current = true;
    playPreview({
      album: { id: album.id, title: album.title, artistName: album.artistName, coverUrl: album.coverUrl },
      tracks: previews,
      // Start on the album's most listened track.
      index: topTrackIndex(previews),
      origin: "record",
    });
  }, [phase, closing, previews, playPreview, album]);

  // Closed some other way (navigation): don't leave it playing.
  useEffect(
    () => () => {
      if (isMineRef.current) stopPreview();
    },
    [stopPreview],
  );

  // Fetch the tracklist if the caller didn't hand it over.
  useEffect(() => {
    if (initialTracks) return;
    let cancelled = false;
    createClient()
      .from("tracks")
      .select("id, track_number, title, duration_seconds")
      .eq("album_id", album.id)
      .order("track_number")
      .then(
        ({ data }) => {
          if (!cancelled) setFetchedTracks(data ?? []);
        },
        () => {
          if (!cancelled) setFetchedTracks([]);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [album.id, initialTracks]);

  // Split the tracklist into two sides, like the back of a real LP.
  const half = tracks ? Math.ceil(tracks.length / 2) : 0;
  const sides =
    tracks && tracks.length > 0
      ? [
          { label: t("sideA"), tracks: tracks.slice(0, half) },
          { label: t("sideB"), tracks: tracks.slice(half) },
        ].filter((side) => side.tracks.length > 0)
      : [];
  const year = formatYear(album.releaseDate);

  const previewIndexFor = (track: PlayerTrack) => {
    if (!previews?.length) return -1;
    const byTitle = previews.findIndex((p) => normalizeTitle(p.title) === normalizeTitle(track.title));
    if (byTitle !== -1) return byTitle;
    return previews.findIndex((p) => p.position === track.track_number);
  };
  const currentIndex = isMine ? player.nowPlaying!.index : -1;
  const currentPreview = currentIndex >= 0 ? previews?.[currentIndex] : undefined;
  const hasPreviews = !!previews?.length;
  // Paused music → the record stops too.
  const spinning = phase === "playing" && (!hasPreviews || !isMine || player.playing);

  function playFrom(index: number) {
    if (!previews) return;
    if (isMine && currentIndex === index) {
      player.toggle();
      return;
    }
    playPreview({
      album: { id: album.id, title: album.title, artistName: album.artistName, coverUrl: album.coverUrl },
      tracks: previews,
      index,
      origin: "record",
    });
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("dialogLabel", { title: album.title, artist: album.artistName })}
      className={`player-backdrop fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-sm transition-opacity duration-500 ${
        closing && phase === "closed" ? "opacity-0" : "opacity-100"
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="mx-auto flex min-h-full max-w-4xl flex-col items-center justify-center gap-6 px-4 py-10"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <button
          ref={closeButtonRef}
          type="button"
          onClick={close}
          className="self-end rounded-full border border-border px-3 py-1 text-xs text-muted hover:border-accent hover:text-foreground transition cursor-pointer"
        >
          {t("putBack")} ✕
        </button>

        {/* Stage --------------------------------------------------- */}
        <div className={`player-stage phase-${phase}`}>
          <div className="player-record">
            <div className="player-sleeve-inside" />

            <div className="player-disc">
              <VinylDisc
                coverUrl={album.coverUrl}
                title={album.title}
                spinning={spinning}
                sizes="120px"
                className="h-full w-full"
              />
            </div>

            <div className="player-cover">
              <div className="player-cover-face sleeve-texture bg-surface">
                {album.coverUrl ? (
                  <Image
                    src={album.coverUrl}
                    alt={album.title}
                    fill
                    sizes="240px"
                    unoptimized={shouldSkipImageOptimization(album.coverUrl)}
                    className="object-cover"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-sleeve-paper px-4 text-center font-semibold text-[#2a1e14]">
                    {album.title}
                  </div>
                )}
              </div>
              {/* Inside of the gatefold */}
              <div className="player-cover-face player-cover-back flex flex-col justify-between p-[8%]">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.25em] opacity-60">
                    {t("linerNotes")}
                  </p>
                  <p className="mt-2 line-clamp-3 text-base font-bold leading-tight sm:text-lg">
                    {album.title}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs opacity-80 sm:text-sm">
                    {album.artistName}
                  </p>
                </div>
                <div className="flex items-end justify-between text-[10px] uppercase tracking-widest opacity-60">
                  <span>{year}</span>
                  <span>33⅓ RPM</span>
                </div>
              </div>
            </div>
          </div>

          <div className="player-tonearm-base" />
          <div className="player-tonearm">
            <div className="h-full w-full rounded-full bg-gradient-to-r from-[#8c7a60] via-[#e6d6b8] to-[#8c7a60] shadow-[2px_4px_8px_rgba(0,0,0,0.6)]" />
            <div className="absolute -bottom-[6%] left-1/2 h-[12%] w-[260%] -translate-x-1/2 rounded-sm bg-[#2b2420] shadow-md" />
          </div>
        </div>

        {/* Info ---------------------------------------------------- */}
        <div
          className={`w-full max-w-2xl transition-all duration-700 ${
            phase === "playing" && !closing
              ? "translate-y-0 opacity-100"
              : "translate-y-3 opacity-0"
          }`}
        >
          <div className="text-center">
            <p className="text-xs uppercase tracking-[0.3em] text-accent">
              {t("nowSpinning")}
            </p>
            <h2 className="mt-1 text-2xl font-bold">{album.title}</h2>
            <p className="text-muted">
              {album.artistName}
              {year ? ` · ${year}` : ""}
            </p>
          </div>

          <div className="mx-auto mt-5 max-w-md">
            {previews === null ? (
              <p className="text-center text-xs text-muted">{t("lookingForPreview")}</p>
            ) : !hasPreviews ? (
              <p className="text-center text-xs text-muted">{t("noPreview")}</p>
            ) : (
              <div className="flex items-center gap-3 rounded-full border border-border bg-surface/80 py-1.5 pl-1.5 pr-4">
                <button
                  type="button"
                  onClick={() => (isMine ? player.toggle() : playFrom(topTrackIndex(previews)))}
                  aria-label={isMine && player.playing ? t("pause") : t("play")}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-black hover:bg-accent-hover transition cursor-pointer ${
                    player.blocked && isMine ? "animate-pulse" : ""
                  }`}
                >
                  {isMine && player.playing ? <PauseIcon /> : <PlayIcon />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    {currentPreview?.title ?? previews[topTrackIndex(previews)].title}
                  </p>
                  <div className="mt-1 h-0.5 rounded bg-border">
                    <div
                      className="h-full rounded bg-accent transition-[width] duration-300 ease-linear"
                      style={{ width: `${isMine ? player.progress * 100 : 0}%` }}
                    />
                  </div>
                </div>
                <span className="shrink-0 text-[10px] uppercase tracking-widest text-muted">
                  {t("previewBadge")}
                </span>
              </div>
            )}
            {hasPreviews && <VolumeControl className="mx-auto mt-2 max-w-[14rem]" />}
          </div>

          <div className="mt-4 flex flex-col items-center gap-2">
            <p className="text-xs text-muted">{t("listenOn")}</p>
            <StreamingLinks artist={album.artistName} title={album.title} />
          </div>

          <div className="mt-6 rounded-lg border border-border bg-surface/80 p-4">
            {tracks === null ? (
              <p className="text-sm text-muted">{t("loadingTracks")}</p>
            ) : sides.length === 0 ? (
              <p className="text-sm text-muted">{t("noTracks")}</p>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2">
                {sides.map((side) => (
                  <div key={side.label}>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-accent">
                      {side.label}
                    </p>
                    <ol className="flex flex-col gap-1 text-sm">
                      {side.tracks.map((track) => {
                        const index = previewIndexFor(track);
                        const current = index !== -1 && index === currentIndex;
                        const row = (
                          <>
                            <span className="w-5 shrink-0 text-right tabular-nums text-muted">
                              {current && player.playing ? (
                                <span className="text-accent">♪</span>
                              ) : (
                                track.track_number
                              )}
                            </span>
                            <span className={`min-w-0 flex-1 truncate ${current ? "text-accent" : ""}`}>
                              {track.title}
                            </span>
                            <span className="shrink-0 tabular-nums text-muted">
                              {formatDuration(track.duration_seconds)}
                            </span>
                          </>
                        );
                        return (
                          <li key={track.id}>
                            {index === -1 ? (
                              <div className="flex gap-3">{row}</div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => playFrom(index)}
                                title={t("playPreviewOf", { title: track.title })}
                                className="-mx-1 flex w-[calc(100%+0.5rem)] gap-3 rounded px-1 text-left hover:bg-surface-hover transition cursor-pointer"
                              >
                                {row}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-4 text-center">
            <Link
              href={`/albums/${album.id}`}
              className="text-sm text-accent hover:underline"
            >
              {t("viewAlbum")} →
            </Link>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
