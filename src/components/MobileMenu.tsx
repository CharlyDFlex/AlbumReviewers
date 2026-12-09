"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { SearchBox } from "@/components/SearchBox";
import { signOut } from "@/lib/actions/auth";

/**
 * Burger menu for small screens (< md), where the navbar has no room for the
 * search box, the section links or the account links. Rendered by Navbar.
 */
export function MobileMenu({
  signedIn,
  username,
  isDiscjockey,
}: {
  signedIn: boolean;
  username: string | null;
  isDiscjockey: boolean;
}) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);

  // Close when the page changes (state adjusted during render).
  if (open && openedAt !== pathname) {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => setOpen(false);
  const link = (href: string, label: string) => (
    <Link
      href={href}
      onClick={close}
      className={`block py-3 text-[12px] uppercase tracking-[0.2em] transition ${
        pathname === href ? "text-accent" : "text-foreground/85 hover:text-accent"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => {
          setOpenedAt(pathname);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? t("closeMenu") : t("openMenu")}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-border text-foreground/90 hover:border-accent/60 hover:text-accent transition"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          {open ? (
            <path d="M6 6l12 12M18 6L6 18" />
          ) : (
            <path d="M4 7h16M4 12h16M4 17h16" />
          )}
        </svg>
      </button>

      {open && (
        <>
          {/* Tap outside to close. Absolute, not fixed: the header's backdrop-blur
              makes it the containing block of fixed children anyway. */}
          <div className="absolute inset-x-0 top-full z-10 h-[100dvh] bg-black/50" onClick={close} aria-hidden />
          <div
            id="mobile-menu"
            className="absolute inset-x-0 top-full z-20 border-b border-border bg-background px-5 pt-4 pb-6 shadow-[0_20px_40px_rgba(0,0,0,0.5)]"
          >
            <SearchBox className="mb-3" inputClassName="w-full text-base" onSearch={close} />
            <nav className="divide-y divide-border/60">
              {link("/albums", t("albums"))}
              {signedIn && (
                <>
                  {link("/collection", t("collection"))}
                  {link("/diary", t("diary"))}
                  {link("/watchlist", t("watchlist"))}
                </>
              )}
              {isDiscjockey && link("/albums/nouveau", t("addAlbum"))}
              {!signedIn && link("/login", t("login"))}
              {signedIn && username && link(`/profile/${username}`, `◆ ${t("profile")}`)}
            </nav>
            {signedIn && (
              <form action={signOut} className="mt-4">
                <button
                  type="submit"
                  className="text-[11px] uppercase tracking-[0.18em] text-muted hover:text-danger transition cursor-pointer"
                >
                  {t("logout")}
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  );
}
