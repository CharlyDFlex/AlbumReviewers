"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { removeReview } from "@/app/albums/[id]/actions";

/** Discjockey-only: removes a review's text (the star rating stays). */
export function RemoveReviewButton({ ratingId, albumId }: { ratingId: string; albumId: string }) {
  const t = useTranslations("Moderation");
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function onClick() {
    if (!window.confirm(t("confirmRemoveReview"))) return;
    setError(false);
    startTransition(async () => {
      const result = await removeReview(ratingId, albumId);
      if (!result.ok) setError(true);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="text-[11px] text-muted hover:text-danger transition cursor-pointer disabled:opacity-60"
      >
        🎧 {pending ? t("removing") : t("removeReview")}
      </button>
      {error && <span className="text-[11px] text-danger">{t("error")}</span>}
    </>
  );
}
