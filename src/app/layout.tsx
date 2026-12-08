import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/next";
import { Navbar } from "@/components/Navbar";
import { RouteMemory } from "@/components/RouteMemory";
import { PreviewPlayerProvider } from "@/components/PreviewPlayerProvider";
import { LibraryProvider } from "@/components/LibraryProvider";
import { getViewerLibrary } from "@/lib/viewer-library";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display serif for titles (see h1/h2 and .font-display in globals.css).
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    title: t("title"),
    description: t("description"),
  };
}

export default async function RootLayout({ children, auth }: LayoutProps<"/">) {
  const locale = await getLocale();
  const t = await getTranslations("Footer");
  // Listened / "listen later" state for the buttons on every album cover.
  const library = await getViewerLibrary();

  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <NextIntlClientProvider>
          <LibraryProvider {...library}>
          <PreviewPlayerProvider>
          <Navbar />
          <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-8">
            {children}
          </main>
          <footer className="mt-12 border-t border-border py-10 text-center text-xs text-muted">
            <p className="font-display italic text-2xl text-foreground/80 mb-1">Vinylbox</p>
            <p className="eyebrow mb-6">{t("motto")}</p>
            <nav className="mb-3 flex justify-center gap-6 uppercase tracking-[0.18em] text-[10.5px]">
              <Link href="/mentions-legales" className="hover:text-foreground transition">
                {t("legalNotice")}
              </Link>
              <Link href="/confidentialite" className="hover:text-foreground transition">
                {t("privacy")}
              </Link>
              <Link href="/cgu" className="hover:text-foreground transition">
                {t("terms")}
              </Link>
            </nav>
            <p className="text-muted/70">{t("tagline")}</p>
          </footer>
          {/* Login/signup modal over the current page — see app/@auth. */}
          {auth}
          <Suspense fallback={null}>
            <RouteMemory />
          </Suspense>
          </PreviewPlayerProvider>
          </LibraryProvider>
        </NextIntlClientProvider>
        {/* Vercel Web Analytics (page views); inert outside Vercel. */}
        <Analytics />
      </body>
    </html>
  );
}
