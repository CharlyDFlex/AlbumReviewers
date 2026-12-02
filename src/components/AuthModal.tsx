"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/**
 * Overlay for the intercepted /login and /signup routes (see app/@auth):
 * the page the visitor was on stays rendered underneath. Closing goes back
 * in history, which also restores the URL of that page.
 */
export function AuthModal({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const t = useTranslations("AuthShell");
  const dialogRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => router.back(), [router]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [close]);

  return (
    <div
      className="player-backdrop fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="flex min-h-full items-center justify-center p-4 sm:p-8"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div ref={dialogRef} role="dialog" aria-modal="true" className="relative w-full max-w-5xl">
          <button
            type="button"
            onClick={close}
            aria-label={t("close")}
            className="absolute right-4 top-4 z-10 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-background/80 text-foreground/80 ring-1 ring-border backdrop-blur hover:text-accent hover:ring-accent/50 transition"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
          {children}
        </div>
      </div>
    </div>
  );
}
