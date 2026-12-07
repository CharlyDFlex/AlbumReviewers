import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getViewer } from "@/lib/viewer";
import { signOut } from "@/lib/actions/auth";
import { SearchBox } from "@/components/SearchBox";
import { MobileMenu } from "@/components/MobileMenu";

export async function Navbar() {
  const t = await getTranslations("Nav");
  const { user, profile } = await getViewer();
  const username = profile?.username ?? null;
  const isDiscjockey = profile?.role === "discjockey";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-4 sm:gap-6 px-4 py-3.5">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5">
          <span
            aria-hidden
            className="vinyl h-6 w-6 shrink-0 transition-transform duration-700 group-hover:rotate-180"
          >
            <span className="vinyl-label bg-accent" />
          </span>
          <span className="font-display text-[1.55rem] leading-none">
            Vinyl<span className="italic text-accent">box</span>
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-5 text-[11px] uppercase tracking-[0.18em] text-muted">
          <Link href="/albums" className="hover:text-foreground transition">
            {t("albums")}
          </Link>
          {user && (
            <>
              <Link href="/collection" className="hover:text-foreground transition">
                {t("collection")}
              </Link>
              <Link href="/diary" className="hover:text-foreground transition">
                {t("diary")}
              </Link>
              <Link href="/watchlist" className="hover:text-foreground transition">
                {t("watchlist")}
              </Link>
            </>
          )}
          {isDiscjockey && (
            <Link href="/albums/nouveau" className="hover:text-foreground transition">
              {t("addAlbum")}
            </Link>
          )}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <SearchBox />
          {user ? (
            <div className="hidden md:flex items-center gap-3">
              {username && (
                <Link
                  href={`/profile/${username}`}
                  className="flex items-center gap-1.5 text-sm font-medium hover:text-accent transition"
                >
                  <span aria-hidden className="text-[8px] text-accent">◆</span>
                  {username}
                </Link>
              )}
              <form action={signOut}>
                <button
                  type="submit"
                  className="text-[11px] uppercase tracking-[0.18em] text-muted hover:text-danger transition cursor-pointer"
                >
                  {t("logout")}
                </button>
              </form>
            </div>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden md:inline text-[11px] uppercase tracking-[0.18em] text-muted hover:text-foreground transition"
              >
                {t("login")}
              </Link>
              <Link
                href="/signup"
                className="whitespace-nowrap rounded-full border border-accent/60 px-4 py-1.5 text-[11px] uppercase tracking-[0.18em] text-accent hover:bg-accent hover:text-black transition"
              >
                {t("signup")}
              </Link>
            </>
          )}
          <MobileMenu signedIn={!!user} username={username} isDiscjockey={isDiscjockey} />
        </div>
      </div>
    </header>
  );
}
