"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useLibrary } from "@/components/LibraryProvider";
import { setAlbumListened, setAlbumOnWatchlist } from "@/lib/actions/library";

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

/**
 * "Listened" and "listen later" toggles shown over an album cover on hover
 * (always visible on touch screens, and whenever one of them is on).
 * Changes are optimistic; signed-out visitors get the login modal.
 */
export function AlbumQuickActions({ albumId, albumTitle }: { albumId: string; albumTitle: string }) {
  const t = useTranslations("AlbumQuickActions");
  const library = useLibrary();
  const router = useRouter();
  const [, startTransition] = useTransition();
  // Listens logged from this card during this visit: undoing one of those is
  // just a misclick fix, no need to ask for confirmation.
  const loggedHere = useRef(false);

  if (!library) return null;
  const listened = library.isListened(albumId);
  const onWatchlist = library.isOnWatchlist(albumId);

  function requireSignIn() {
    if (library?.signedIn) return true;
    router.push("/login");
    return false;
  }

  function toggleListened() {
    if (!library || !requireSignIn()) return;
    const next = !listened;
    if (!next && !loggedHere.current && !window.confirm(t("confirmUnlisten", { title: albumTitle }))) {
      return;
    }
    const previous = { listened, watchlist: onWatchlist };
    // Logging a listen also takes the album off the "listen later" list.
    library.override(albumId, next ? { listened: true, watchlist: false } : { listened: false });
    loggedHere.current = next;
    startTransition(async () => {
      const result = await setAlbumListened(albumId, next);
      if (!result.ok) {
        library.override(albumId, previous);
        if (result.reason === "signedOut") router.push("/login");
      }
    });
  }

  function toggleWatchlist() {
    if (!library || !requireSignIn()) return;
    const next = !onWatchlist;
    library.override(albumId, { watchlist: next });
    startTransition(async () => {
      const result = await setAlbumOnWatchlist(albumId, next);
      if (!result.ok) {
        library.override(albumId, { watchlist: !next });
        if (result.reason === "signedOut") router.push("/login");
      }
    });
  }

  const base =
    "flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-sm shadow-[0_2px_8px_rgba(0,0,0,0.5)] transition focus-visible:outline-2 focus-visible:outline-accent";
  const off = "border-white/15 bg-black/65 text-foreground/90 hover:border-accent/70 hover:text-accent";
  const on = "border-accent bg-accent text-black hover:bg-accent-hover";

  return (
    <div
      className={`absolute left-2 bottom-2 z-20 flex gap-1.5 transition-opacity duration-200 ${
        listened || onWatchlist
          ? "opacity-100"
          : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100"
      }`}
    >
      <button
        type="button"
        onClick={toggleListened}
        aria-pressed={listened}
        aria-label={listened ? t("listened") : t("markListened")}
        title={listened ? t("listened") : t("markListened")}
        className={`${base} ${listened ? on : off}`}
      >
        <CheckIcon />
      </button>
      {!listened && (
        <button
          type="button"
          onClick={toggleWatchlist}
          aria-pressed={onWatchlist}
          aria-label={onWatchlist ? t("onWatchlist") : t("addWatchlist")}
          title={onWatchlist ? t("onWatchlist") : t("addWatchlist")}
          className={`${base} ${onWatchlist ? on : off}`}
        >
          <ClockIcon />
        </button>
      )}
    </div>
  );
}
