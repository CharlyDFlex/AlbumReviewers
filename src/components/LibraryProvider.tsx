"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type Flags = { listened?: boolean; watchlist?: boolean };

type LibraryContextValue = {
  signedIn: boolean;
  isListened: (albumId: string) => boolean;
  isOnWatchlist: (albumId: string) => boolean;
  /** Optimistic local change, layered over what the server sent. */
  override: (albumId: string, flags: Flags) => void;
};

const LibraryContext = createContext<LibraryContextValue | null>(null);

/**
 * The viewer's listened / "listen later" album ids, loaded once by the root
 * layout, plus the local changes made from album covers since. When the
 * server sends a fresh copy (e.g. after an action on the album page), the
 * local changes are dropped: the server is up to date again.
 */
export function LibraryProvider({
  signedIn,
  listened,
  watchlist,
  children,
}: {
  signedIn: boolean;
  listened: string[];
  watchlist: string[];
  children: ReactNode;
}) {
  const [source, setSource] = useState({ listened, watchlist });
  const [overrides, setOverrides] = useState<Map<string, Flags>>(() => new Map());

  // Reset local changes when new server data arrives (state adjusted during
  // render, as recommended over an effect).
  if (source.listened !== listened || source.watchlist !== watchlist) {
    setSource({ listened, watchlist });
    setOverrides(new Map());
  }

  const listenedSet = useMemo(() => new Set(listened), [listened]);
  const watchlistSet = useMemo(() => new Set(watchlist), [watchlist]);

  const override = useCallback((albumId: string, flags: Flags) => {
    setOverrides((prev) => {
      const next = new Map(prev);
      next.set(albumId, { ...prev.get(albumId), ...flags });
      return next;
    });
  }, []);

  const value = useMemo<LibraryContextValue>(
    () => ({
      signedIn,
      isListened: (id) => overrides.get(id)?.listened ?? listenedSet.has(id),
      isOnWatchlist: (id) => overrides.get(id)?.watchlist ?? watchlistSet.has(id),
      override,
    }),
    [signedIn, overrides, listenedSet, watchlistSet, override],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  return useContext(LibraryContext);
}
