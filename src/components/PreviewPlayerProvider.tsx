"use client";

import Image from "next/image";
import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { shouldSkipImageOptimization } from "@/lib/cover";
import type { PreviewTrack } from "@/lib/previews";

/**
 * One shared <audio> element for the whole site: the vinyl player and the
 * "play me something" vinyl next to the logo both go through it, so two
 * previews never play on top of each other.
 */

export type PreviewAlbum = {
  id: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
};
export type SuggestionReason = { kind: "artist" | "genre" | "random"; label?: string };

type NowPlaying = {
  album: PreviewAlbum;
  tracks: PreviewTrack[];
  index: number;
  /** "record": started from the vinyl player; "suggestion": from the logo. */
  origin: "record" | "suggestion";
  reason?: SuggestionReason;
};

type PreviewPlayer = {
  nowPlaying: NowPlaying | null;
  playing: boolean;
  /** Fetching a suggestion. */
  loading: boolean;
  /** The browser refused to start playback on its own (autoplay rules). */
  blocked: boolean;
  /** 0 → 1 through the current preview. */
  progress: number;
  /** 0 → 1, remembered between visits. */
  volume: number;
  muted: boolean;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  /** Call from a click handler, before any await: lets iOS play audio later. */
  prime: () => void;
  play: (next: Omit<NowPlaying, "index"> & { index?: number }) => void;
  playIndex: (index: number) => void;
  toggle: () => void;
  stop: () => void;
  suggest: () => Promise<void>;
};

const PreviewPlayerContext = createContext<PreviewPlayer | null>(null);

// A 0-sample WAV: playing it inside a click "unlocks" the element on iOS.
const VOLUME_KEY = "preview-volume";
const DEFAULT_VOLUME = 0.5;

function readStoredVolume(): { volume: number; muted: boolean } {
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
      const volume = typeof parsed.volume === "number" ? Math.min(1, Math.max(0, parsed.volume)) : DEFAULT_VOLUME;
      return { volume, muted: parsed.muted === true };
    }
  } catch {
    // Private mode or bad JSON: fall back to the default.
  }
  return { volume: DEFAULT_VOLUME, muted: false };
}

const SILENCE =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

export function PreviewPlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [nowPlaying, setNowPlaying] = useState<NowPlaying | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [progress, setProgress] = useState(0);
  // Read straight from localStorage: nothing showing the volume is rendered on
  // the server (the players only appear after a click), so no hydration gap.
  const [{ volume, muted }, setVolumeLevel] = useState(() =>
    typeof window === "undefined" ? { volume: DEFAULT_VOLUME, muted: false } : readStoredVolume(),
  );
  // Mirrors volume/muted for the lazily created element and the callbacks.
  const volumeRef = useRef({ volume, muted });
  // Mirrors nowPlaying for the audio event handlers.
  const nowPlayingRef = useRef<NowPlaying | null>(null);

  const audio = useCallback(() => {
    if (!audioRef.current) {
      const el = new Audio();
      el.preload = "auto";
      el.volume = volumeRef.current.volume;
      el.muted = volumeRef.current.muted;
      el.addEventListener("play", () => setPlaying(true));
      el.addEventListener("pause", () => setPlaying(false));
      el.addEventListener("timeupdate", () =>
        setProgress(el.duration ? el.currentTime / el.duration : 0),
      );
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const start = useCallback(
    (state: NowPlaying) => {
      const el = audio();
      const track = state.tracks[state.index];
      if (!track) return;
      nowPlayingRef.current = state;
      setNowPlaying(state);
      setProgress(0);
      el.src = track.url;
      el.play().then(
        () => setBlocked(false),
        () => setBlocked(true),
      );
    },
    [audio],
  );

  // Next preview when one ends; stop after the last one.
  useEffect(() => {
    const el = audio();
    function onEnded() {
      const current = nowPlayingRef.current;
      if (current && current.index + 1 < current.tracks.length) {
        start({ ...current, index: current.index + 1 });
      }
    }
    el.addEventListener("ended", onEnded);
    return () => el.removeEventListener("ended", onEnded);
  }, [audio, start]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const applyVolume = useCallback((next: { volume: number; muted: boolean }) => {
    volumeRef.current = next;
    setVolumeLevel(next);
    if (audioRef.current) {
      audioRef.current.volume = next.volume;
      audioRef.current.muted = next.muted;
    }
    try {
      window.localStorage.setItem(VOLUME_KEY, JSON.stringify(next));
    } catch {
      // Storage full or disabled: the level still applies for this visit.
    }
  }, []);

  const setVolume = useCallback(
    (value: number) => {
      const v = Math.min(1, Math.max(0, value));
      // Moving the slider up unmutes; dragging it to 0 reads as muted.
      applyVolume({ volume: v, muted: v === 0 });
    },
    [applyVolume],
  );

  const toggleMute = useCallback(() => {
    const { volume: v, muted: m } = volumeRef.current;
    // Unmuting from 0 would stay silent: bring it back to a sensible level.
    if (m || v === 0) applyVolume({ volume: v === 0 ? DEFAULT_VOLUME : v, muted: false });
    else applyVolume({ volume: v, muted: true });
  }, [applyVolume]);

  const prime = useCallback(() => {
    const el = audio();
    if (el.src && !el.src.startsWith("data:")) return;
    el.src = SILENCE;
    el.play().then(
      () => {
        if (el.src === SILENCE) el.pause();
      },
      () => {},
    );
  }, [audio]);

  const play = useCallback<PreviewPlayer["play"]>(
    (next) => start({ ...next, index: next.index ?? 0 }),
    [start],
  );

  const playIndex = useCallback(
    (index: number) => {
      const current = nowPlayingRef.current;
      if (current) start({ ...current, index });
    },
    [start],
  );

  const toggle = useCallback(() => {
    const el = audio();
    if (!nowPlayingRef.current) return;
    if (el.paused) el.play().then(() => setBlocked(false), () => setBlocked(true));
    else el.pause();
  }, [audio]);

  const stop = useCallback(() => {
    audioRef.current?.pause();
    nowPlayingRef.current = null;
    setNowPlaying(null);
    setBlocked(false);
    setProgress(0);
  }, []);

  const suggest = useCallback(async () => {
    setLoading(true);
    try {
      const exclude = nowPlayingRef.current?.album.id;
      const res = await fetch(
        `/api/previews/suggestion${exclude ? `?exclude=${exclude}` : ""}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        album: PreviewAlbum;
        tracks: PreviewTrack[];
        startIndex: number;
        reason: SuggestionReason;
      };
      start({
        album: data.album,
        tracks: data.tracks,
        index: data.startIndex,
        origin: "suggestion",
        reason: data.reason,
      });
    } finally {
      setLoading(false);
    }
  }, [start]);

  const value = useMemo<PreviewPlayer>(
    () => ({
      nowPlaying,
      playing,
      loading,
      blocked,
      progress,
      volume,
      muted,
      setVolume,
      toggleMute,
      prime,
      play,
      playIndex,
      toggle,
      stop,
      suggest,
    }),
    [nowPlaying, playing, loading, blocked, progress, volume, muted, setVolume, toggleMute, prime, play, playIndex, toggle, stop, suggest],
  );

  return (
    <PreviewPlayerContext.Provider value={value}>
      {children}
      <SuggestionMiniPlayer />
    </PreviewPlayerContext.Provider>
  );
}

export function usePreviewPlayer() {
  const ctx = useContext(PreviewPlayerContext);
  if (!ctx) throw new Error("usePreviewPlayer must be used inside <PreviewPlayerProvider>");
  return ctx;
}

/** Floating card for previews started from the logo vinyl. */
function SuggestionMiniPlayer() {
  const t = useTranslations("Preview");
  const { nowPlaying, playing, loading, blocked, progress, toggle, stop, suggest } =
    usePreviewPlayer();
  if (!nowPlaying || nowPlaying.origin !== "suggestion") return null;

  const { album, tracks, index, reason } = nowPlaying;
  const track = tracks[index];
  const reasonText =
    reason?.kind === "artist" && reason.label
      ? t("becauseArtist", { artist: reason.label })
      : reason?.kind === "genre" && reason.label
        ? t("becauseGenre", { genre: reason.label })
        : t("randomPick");

  return (
    <div
      role="region"
      aria-label={t("miniPlayerLabel")}
      className="fixed inset-x-3 bottom-3 z-30 overflow-hidden rounded-xl border border-border bg-surface/95 shadow-[0_18px_40px_rgba(0,0,0,0.6)] backdrop-blur-md sm:left-auto sm:right-5 sm:bottom-5 sm:w-96 animate-[mini-in_300ms_ease-out]"
    >
      <div className="flex items-center gap-3 p-3">
        <Link href={`/albums/${album.id}`} className="relative h-14 w-14 shrink-0 overflow-hidden rounded-sm">
          {album.coverUrl ? (
            <Image
              src={album.coverUrl}
              alt={album.title}
              fill
              sizes="56px"
              unoptimized={shouldSkipImageOptimization(album.coverUrl)}
              className="object-cover"
            />
          ) : (
            <span className="absolute inset-0 bg-sleeve-paper" />
          )}
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10px] uppercase tracking-[0.2em] text-accent">{reasonText}</p>
          <p className="truncate text-sm font-medium">{track?.title}</p>
          <Link
            href={`/albums/${album.id}`}
            className="block truncate text-xs text-muted hover:text-accent transition"
          >
            {album.artistName} · {album.title}
          </Link>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? t("pause") : t("play")}
            className={`flex h-9 w-9 items-center justify-center rounded-full bg-accent text-black hover:bg-accent-hover transition cursor-pointer ${blocked ? "animate-pulse" : ""}`}
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            onClick={() => void suggest()}
            disabled={loading}
            aria-label={t("another")}
            title={t("another")}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:text-foreground transition cursor-pointer disabled:opacity-50"
          >
            <ShuffleIcon className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={stop}
            aria-label={t("close")}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:text-foreground transition cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>
      <div className="px-3 pb-2">
        <VolumeControl />
      </div>
      <div className="h-0.5 bg-border">
        <div className="h-full bg-accent transition-[width] duration-300 ease-linear" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

/** Mute button + slider, shared by every player on the site. */
export function VolumeControl({ className = "" }: { className?: string }) {
  const t = useTranslations("Preview");
  const { volume, muted, setVolume, toggleMute } = usePreviewPlayer();
  const level = muted ? 0 : volume;
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <button
        type="button"
        onClick={toggleMute}
        aria-label={level === 0 ? t("unmute") : t("mute")}
        title={level === 0 ? t("unmute") : t("mute")}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted hover:text-foreground transition cursor-pointer"
      >
        <VolumeIcon level={level} />
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(level * 100)}
        onChange={(e) => setVolume(Number(e.target.value) / 100)}
        aria-label={t("volume")}
        aria-valuetext={`${Math.round(level * 100)} %`}
        className="volume-slider h-1 min-w-0 flex-1 cursor-pointer"
        style={{ ["--volume" as string]: `${level * 100}%` }}
      />
    </div>
  );
}

function VolumeIcon({ level }: { level: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className="h-4 w-4 fill-none stroke-current"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 9h4l5-4v14l-5-4H4z" className="fill-current" />
      {level === 0 ? (
        <path d="m17 9 5 6M22 9l-5 6" />
      ) : (
        <>
          <path d="M16 9.5a3.5 3.5 0 0 1 0 5" />
          {level > 0.5 && <path d="M18.5 7a7 7 0 0 1 0 10" />}
        </>
      )}
    </svg>
  );
}

export function PlayIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`h-4 w-4 fill-current ${className}`}>
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

export function PauseIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`h-4 w-4 fill-current ${className}`}>
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

function ShuffleIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`h-4 w-4 fill-none stroke-current ${className}`}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
    </svg>
  );
}
