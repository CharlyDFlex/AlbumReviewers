import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LogoVinyl } from "@/components/LogoVinyl";

/**
 * 404: a record with a "?" on its label rises out of a wooden crate and
 * sways, as if wondering where the page went. Covers unknown URLs and
 * every notFound() call (album, artist, profile).
 */
export default async function NotFound() {
  const t = await getTranslations("NotFound");

  return (
    <div className="flex flex-col items-center px-4 pt-6 pb-16 text-center">
      <div className="nf-stage" aria-hidden>
        {/* Back of the crate, behind everything */}
        <div className="nf-crate-back" />

        {/* Other sleeves filed in the crate */}
        <div className="nf-sleeve nf-sleeve-1 sleeve-texture bg-sleeve-paper" />
        <div className="nf-sleeve nf-sleeve-2 sleeve-texture bg-accent" />

        <div className="nf-record">
          <div className="vinyl h-full w-full">
            <div className="vinyl-label flex items-center justify-center bg-accent">
              <span className="font-display text-[3.4rem] leading-none text-[#2a1e14]">?</span>
            </div>
          </div>
          <div className="vinyl-sheen" />
        </div>

        {/* Front of the crate, in front of the record */}
        <div className="nf-crate-front">
          <span className="nf-crate-handle" />
          <span className="font-display text-4xl tracking-[0.2em] text-[#c9a76a]/70">404</span>
        </div>
      </div>

      <p className="mt-8 text-xs uppercase tracking-[0.3em] text-accent">{t("eyebrow")}</p>
      <h1 className="mt-2 max-w-xl text-3xl sm:text-4xl">{t("title")}</h1>
      <p className="mt-3 max-w-md text-muted">{t("body")}</p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="rounded-full bg-accent px-5 py-2 text-[11px] font-medium uppercase tracking-[0.18em] text-black hover:bg-accent-hover transition"
        >
          {t("home")}
        </Link>
        <Link
          href="/albums"
          className="rounded-full border border-accent/60 px-5 py-2 text-[11px] uppercase tracking-[0.18em] text-accent hover:bg-accent hover:text-black transition"
        >
          {t("browse")}
        </Link>
      </div>

      <div className="mt-10 flex flex-col items-center gap-3">
        <p className="text-xs text-muted">{t("surprise")}</p>
        <LogoVinyl />
      </div>
    </div>
  );
}
