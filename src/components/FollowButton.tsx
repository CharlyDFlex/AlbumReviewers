"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { setFollowing } from "@/app/profile/[username]/actions";

export function FollowButton({
  profileId,
  username,
  initialFollowing,
}: {
  profileId: string;
  username: string;
  initialFollowing: boolean;
}) {
  const t = useTranslations("Follow");
  const router = useRouter();
  const [following, setFollowingState] = useState(initialFollowing);
  const [hover, setHover] = useState(false);
  const [isPending, startTransition] = useTransition();

  function onClick() {
    const next = !following;
    setFollowingState(next);
    startTransition(async () => {
      const result = await setFollowing(profileId, username, next);
      if (!result.ok) {
        setFollowingState(!next);
        if (result.reason === "signedOut") router.push("/login");
      }
    });
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isPending}
      aria-pressed={following}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className={`min-w-28 rounded-full px-4 py-1.5 text-sm font-medium transition cursor-pointer disabled:opacity-60 ${
        following
          ? "border border-border text-foreground hover:border-danger/60 hover:text-danger"
          : "bg-accent text-black hover:bg-accent-hover"
      }`}
    >
      {following ? (hover ? t("unfollow") : t("following")) : t("follow")}
    </button>
  );
}
