"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { deleteReply, replyToReview } from "@/app/albums/[id]/actions";

export type ReplyView = {
  id: string;
  body: string;
  userId: string;
  username: string;
  displayName: string | null;
  /** Already formatted on the server, in the visitor's locale. */
  dateLabel: string;
};

const MAX_LENGTH = 2000;

/** Replies under one review, plus the "Reply" box. */
export function ReviewReplies({
  ratingId,
  albumId,
  replies,
  viewerId,
  canModerate = false,
}: {
  ratingId: string;
  albumId: string;
  replies: ReplyView[];
  viewerId: string | null;
  /** Discjockeys can delete anyone's reply. */
  canModerate?: boolean;
}) {
  const t = useTranslations("ReviewReplies");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [error, setError] = useState(false);
  const [isPending, startTransition] = useTransition();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function openBox() {
    if (!viewerId) {
      router.push("/login");
      return;
    }
    setOpen(true);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text) return;
    setError(false);
    startTransition(async () => {
      const result = await replyToReview(ratingId, albumId, text);
      if (!result.ok) {
        setError(true);
        return;
      }
      setBody("");
      setOpen(false);
    });
  }

  function remove(replyId: string) {
    if (!window.confirm(t("confirmDelete"))) return;
    startTransition(async () => {
      await deleteReply(replyId, albumId);
    });
  }

  return (
    <div className="mt-3">
      {replies.length > 0 && (
        <ul className="mb-2 flex flex-col gap-3 border-l border-border pl-4">
          {replies.map((reply) => (
            <li key={reply.id} className="text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link
                  href={`/profile/${reply.username}`}
                  className="font-medium hover:text-accent transition"
                >
                  {reply.displayName || reply.username}
                </Link>
                <span className="text-[11px] text-muted">{reply.dateLabel}</span>
                {(reply.userId === viewerId || canModerate) && (
                  <button
                    type="button"
                    onClick={() => remove(reply.id)}
                    disabled={isPending}
                    className="text-[11px] text-muted hover:text-danger transition cursor-pointer"
                  >
                    {t("delete")}
                  </button>
                )}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-foreground/85">{reply.body}</p>
            </li>
          ))}
        </ul>
      )}

      {open ? (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <textarea
            ref={textareaRef}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MAX_LENGTH}
            rows={2}
            placeholder={t("placeholder")}
            className="resize-none rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-accent"
          />
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={isPending || body.trim() === ""}
              className="rounded-full bg-accent px-3.5 py-1 text-xs font-medium text-black hover:bg-accent-hover transition disabled:opacity-50 cursor-pointer"
            >
              {isPending ? t("sending") : t("send")}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-muted hover:text-foreground transition cursor-pointer"
            >
              {t("cancel")}
            </button>
            {error && <span className="text-xs text-danger">{t("error")}</span>}
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={openBox}
          className="text-xs text-muted hover:text-accent transition cursor-pointer"
        >
          ↳ {t("reply")}
        </button>
      )}
    </div>
  );
}
