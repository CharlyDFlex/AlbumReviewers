import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  images: {
    // Album covers come from these sources (see scripts/import-itunes.mjs,
    // scripts/import-musicbrainz.mjs and src/lib/search-import.ts).
    // A manually-added cover_url from a different host would need its own
    // pattern added here — next/image refuses to optimize unlisted domains.
    remotePatterns: [
      { protocol: "https", hostname: "*.mzstatic.com" },
      { protocol: "https", hostname: "coverartarchive.org" },
      // Deezer, used by search-driven imports (src/lib/search-import.ts).
      { protocol: "https", hostname: "cdn-images.dzcdn.net" },
      { protocol: "https", hostname: "e-cdns-images.dzcdn.net" },
      // Spotify playlist covers (src/lib/playlist-meta.ts).
      { protocol: "https", hostname: "*.scdn.co" },
      { protocol: "https", hostname: "*.spotifycdn.com" },
    ],
  },
};

export default withNextIntl(nextConfig);
