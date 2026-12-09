"use client";

import { useTranslations } from "next-intl";
import { usePreviewPlayer } from "@/components/PreviewPlayerProvider";

/**
 * "Play me something" pill next to "Vinylbox": click it and it plays a
 * preview picked from your taste (see /api/previews/suggestion). The record
 * spins while a suggestion plays; clicking again pauses or resumes it.
 * While idle it glows softly so it reads as something to try.
 */
export function LogoVinyl() {
  const t = useTranslations("Preview");
  const { nowPlaying, playing, loading, prime, toggle, suggest } = usePreviewPlayer();
  const isSuggestion = nowPlaying?.origin === "suggestion";
  const active = isSuggestion && playing;
  const spinning = active || loading;

  function onClick() {
    if (isSuggestion) {
      toggle();
      return;
    }
    prime();
    void suggest();
  }

  const label = loading ? t("logoLoading") : active ? t("logoPlaying") : t("logoCta");

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={active ? t("pause") : t("logoLabel")}
      title={t("logoLabel")}
      className={`group/logo flex shrink-0 cursor-pointer items-center gap-2 rounded-full border py-1 pl-1 pr-1 outline-none transition focus-visible:ring-2 focus-visible:ring-accent sm:pr-3 ${
        active
          ? "border-accent bg-accent/15 text-accent"
          : "border-accent/60 bg-accent/5 text-foreground hover:border-accent hover:bg-accent/15"
      } ${spinning ? "" : "suggest-glow"}`}
    >
      <span className="relative block h-7 w-7 shrink-0">
        <span
          aria-hidden
          className={`vinyl block h-full w-full transition-transform duration-700 ${
            spinning ? "vinyl-spinning" : "group-hover/logo:rotate-180"
          }`}
        >
          <span className="vinyl-label bg-accent" />
        </span>
        {/* Play / pause badge so the record reads as clickable. */}
        <span
          aria-hidden
          className="pointer-events-none absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[7px] text-black shadow transition group-hover/logo:scale-110"
        >
          {active ? "❚❚" : "▶"}
        </span>
      </span>
      {/* No room on phones (the record alone is enough there), nor next to
          the full nav at md; back from lg. */}
      <span className="hidden whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.16em] sm:inline md:hidden lg:inline">
        {label}
      </span>
    </button>
  );
}
