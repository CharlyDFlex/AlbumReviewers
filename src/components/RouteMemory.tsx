"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const KEY = "vinylbox:lastPath";

/**
 * Remembers the last page visited that isn't /login or /signup, so the auth
 * forms can send the visitor back where they were after signing in — even
 * when they reached the form from a plain `<Link href="/login">`.
 */
export function RouteMemory() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (/^\/(login|signup)(\/|$)/.test(pathname)) return;
    const qs = searchParams.toString();
    try {
      sessionStorage.setItem(KEY, qs ? `${pathname}?${qs}` : pathname);
    } catch {
      // storage unavailable (private mode...): falls back to "/" after login
    }
  }, [pathname, searchParams]);

  return null;
}

export function readLastPath(): string {
  try {
    return sessionStorage.getItem(KEY) ?? "/";
  } catch {
    return "/";
  }
}
