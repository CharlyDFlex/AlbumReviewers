"use client";

import { useTranslations } from "next-intl";
import { usePreviewPlayer } from "@/components/PreviewPlayerProvider";

/**
 * The little record next to "Vinylbox": click it and it plays a preview
 * picked from your taste (see /api/previews/suggestion). It spins while a
 * suggestion plays; clicking again pauses or resumes it.
 */
export function LogoVinyl() {
  const t = useTranslations("Preview");
  const { nowPlaying, playing, loading, prime, toggle, suggest } = usePreviewPlayer();
  const isSuggestion = nowPlaying?.origin === "suggestion";
  const spinning = (isSuggestion && playing) || loading;

  function onClick() {
    if (isSuggestion) {
      toggle();
      return;
    }
    prime();
    void suggest();
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={isSuggestion && playing ? t("pause") : t("logoLabel")}
      title={t("logoLabel")}
      className="group/logo relative -m-1.5 shrink-0 cursor-pointer rounded-full p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span
        aria-hidden
        className={`vinyl block h-6 w-6 transition-transform duration-700 ${
          spinning ? "vinyl-spinning" : "group-hover/logo:rotate-180"
        }`}
      >
        <span className="vinyl-label bg-accent" />
      </span>
      {/* Small "play" hint so the record reads as clickable. */}
      {!spinning && (
        <span
          aria-hidden
          className="pointer-events-none absolute -right-0.5 -bottom-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-accent text-[6px] text-black opacity-80 transition group-hover/logo:scale-125 group-hover/logo:opacity-100"
        >
          ▶
        </span>
      )}
    </button>
  );
}
