"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

export function SearchBox({
  className = "hidden md:block",
  inputClassName = "w-56",
  onSearch,
}: {
  className?: string;
  inputClassName?: string;
  /** Called after navigating to the results (e.g. to close the mobile menu). */
  onSearch?: () => void;
}) {
  const router = useRouter();
  const t = useTranslations("SearchBox");

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
        if (!q) return;
        router.push(`/albums?q=${encodeURIComponent(q)}`);
        onSearch?.();
      }}
      className={className}
    >
      <input
        type="search"
        name="q"
        enterKeyHint="search"
        placeholder={t("placeholder")}
        className={`${inputClassName} border-0 border-b border-border bg-transparent px-1 py-1.5 text-sm placeholder:text-muted/70 placeholder:italic focus:outline-none focus:border-accent transition-colors`}
      />
    </form>
  );
}
