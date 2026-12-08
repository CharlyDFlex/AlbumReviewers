"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { StarRatingInput } from "@/components/StarRatingInput";
import { rateAlbumStars } from "@/app/albums/[id]/actions";

/**
 * The viewer's rating and review of an album, shared by the stars at the top
 * of the page and the review form further down, so both always agree.
 */

export const REVIEW_SECTION_ID = "ta-critique";
export const REVIEW_TEXTAREA_ID = "ta-critique-texte";

type MyRating = {
  albumId: string;
  signedIn: boolean;
  rating: number | null;
  setRating: (value: number | null) => void;
  review: string;
  setReview: (value: string) => void;
};

const MyRatingContext = createContext<MyRating | null>(null);

export function MyRatingProvider({
  albumId,
  signedIn,
  initialRating,
  initialReview,
  children,
}: {
  albumId: string;
  signedIn: boolean;
  initialRating: number | null;
  initialReview: string | null;
  children: ReactNode;
}) {
  const [rating, setRating] = useState(initialRating);
  const [review, setReview] = useState(initialReview ?? "");
  return (
    <MyRatingContext.Provider value={{ albumId, signedIn, rating, setRating, review, setReview }}>
      {children}
    </MyRatingContext.Provider>
  );
}

export function useMyRating() {
  const ctx = useContext(MyRatingContext);
  if (!ctx) throw new Error("useMyRating must be used inside <MyRatingProvider>");
  return ctx;
}

/**
 * Big stars right under the album title. Rating saves at once, then the page
 * scrolls down to the review box (if there's no review yet) so writing a few
 * words is the natural next step.
 */
export function HeaderRating() {
  const t = useTranslations("HeaderRating");
  const router = useRouter();
  const { albumId, signedIn, rating, setRating, review } = useMyRating();
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);

  function onChange(value: number | null) {
    if (!signedIn) {
      router.push("/login");
      return;
    }
    const previous = rating;
    setRating(value);
    setSaved(false);
    startTransition(async () => {
      const result = await rateAlbumStars(albumId, value);
      if (!result.ok) {
        setRating(previous);
        return;
      }
      setSaved(true);
    });
    if (value != null && review.trim() === "") {
      // Let the stars fill in first, then glide to the review box.
      window.setTimeout(() => {
        document
          .getElementById(REVIEW_SECTION_ID)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
        document.getElementById(REVIEW_TEXTAREA_ID)?.focus({ preventScroll: true });
      }, 450);
    }
  }

  return (
    <div className="mt-5 inline-flex flex-col gap-1 rounded-xl border border-border bg-surface/70 px-4 py-3">
      <span className="eyebrow">{rating == null ? t("rateIt") : t("yourRating")}</span>
      <div className={isPending ? "opacity-70" : ""}>
        <StarRatingInput value={rating} onChange={onChange} size="text-3xl" />
      </div>
      <span className="text-xs text-muted" aria-live="polite">
        {/* Visitors: the page already says "log in to rate" just below. */}
        {signedIn && saved && rating != null
          ? review.trim() === ""
            ? t("savedWriteReview")
            : t("saved")
          : t("hint")}
      </span>
    </div>
  );
}
