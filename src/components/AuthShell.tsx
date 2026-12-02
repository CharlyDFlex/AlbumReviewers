import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { shouldSkipImageOptimization } from "@/lib/cover";

const COVER_COUNT = 12;

/**
 * Two-panel card for /login and /signup: the form on the left, and on the
 * right a mosaic of covers from the catalog under a dark, gold-tinted veil
 * with a quote — the "door of the listening room". Rendered both as a full
 * page (direct visit / refresh) and inside AuthModal (app/@auth, when the
 * visitor clicks a login/signup link from another page).
 */
export async function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const t = await getTranslations("AuthShell");
  const supabase = await createClient();
  const { data: albums } = await supabase
    .from("albums")
    .select("id, title, cover_url")
    .not("cover_url", "is", null)
    .order("ratings_count", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(COVER_COUNT);
  const covers = (albums ?? []).filter((a): a is typeof a & { cover_url: string } => !!a.cover_url);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="grid overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] md:grid-cols-[1fr_1.05fr]">
        <div className="px-6 py-10 sm:px-12 sm:py-14">
          <p className="eyebrow mb-3">{eyebrow}</p>
          <h1 className="text-4xl leading-tight">{title}</h1>
          <p className="mt-2 mb-8 text-sm text-muted">{subtitle}</p>
          {children}
        </div>

        <div className="relative hidden min-h-[560px] md:block m-3 ml-0 overflow-hidden rounded-xl bg-background">
          <div className="absolute inset-0 grid grid-cols-3 grid-rows-4 gap-1.5 p-1.5 opacity-70 [transform:rotate(-4deg)_scale(1.18)]">
            {covers.map((album) => (
              <div key={album.id} className="relative overflow-hidden rounded-sm">
                <Image
                  src={album.cover_url}
                  alt=""
                  fill
                  sizes="180px"
                  unoptimized={shouldSkipImageOptimization(album.cover_url)}
                  className="object-cover"
                />
              </div>
            ))}
          </div>
          {/* Dark veil + warm gold glow, so the covers read as a backdrop. */}
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-background/30" />
          <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_80%_10%,rgba(201,167,106,0.22),transparent_70%)]" />

          <div className="absolute inset-x-0 bottom-0 p-10">
            <p className="font-display text-3xl italic leading-snug text-foreground">
              {t("quote")}
            </p>
            <p className="eyebrow mt-4">{t("quoteFooter")}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
