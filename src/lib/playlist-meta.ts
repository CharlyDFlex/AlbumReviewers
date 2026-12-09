/**
 * Name and cover image of a public playlist, from its link alone — no
 * account to connect:
 *   - Spotify: the public oEmbed endpoint (title + thumbnail_url)
 *   - Deezer: the public API (/playlist/{id})
 *   - Apple Music: the page's Open Graph tags
 * Anything that fails (private playlist, network, timeout) just gives
 * nulls: the playlist is still saved, with a placeholder cover.
 */

export type PlaylistPlatform = "spotify" | "deezer" | "itunes";
export type PlaylistMeta = { title: string | null; imageUrl: string | null };

const EMPTY: PlaylistMeta = { title: null, imageUrl: null };
const TIMEOUT_MS = 5000;

// Covers are shown with next/image, which only loads hosts listed in
// next.config.ts: anything else is dropped here rather than breaking the page.
// Same rules as there: "*" is exactly one subdomain level.
const IMAGE_HOSTS = [
  /^[^.]+\.scdn\.co$/,
  /^[^.]+\.spotifycdn\.com$/,
  /^(cdn-images|e-cdns-images)\.dzcdn\.net$/,
  /^[^.]+\.mzstatic\.com$/,
];

function safeImage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return IMAGE_HOSTS.some((re) => re.test(url.hostname)) ? url.toString() : null;
  } catch {
    return null;
  }
}

function cleanTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = raw.replace(/\s+/g, " ").trim().slice(0, 100);
  return title.length > 0 ? title : null;
}

async function get(url: string) {
  return fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; Vinylbox/1.0)" },
    cache: "no-store",
  });
}

async function spotify(url: string): Promise<PlaylistMeta> {
  const res = await get(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
  if (!res.ok) return EMPTY;
  const data = (await res.json()) as { title?: unknown; thumbnail_url?: unknown };
  return { title: cleanTitle(data.title), imageUrl: safeImage(data.thumbnail_url) };
}

async function deezer(url: string): Promise<PlaylistMeta> {
  const id = new URL(url).pathname.match(/\/playlist\/(\d+)/)?.[1];
  if (!id) return EMPTY;
  const res = await get(`https://api.deezer.com/playlist/${id}`);
  if (!res.ok) return EMPTY;
  const data = (await res.json()) as { title?: unknown; picture_xl?: unknown; error?: unknown };
  if (data.error) return EMPTY;
  return { title: cleanTitle(data.title), imageUrl: safeImage(data.picture_xl) };
}

function decodeEntities(text: string) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function appleMusic(url: string): Promise<PlaylistMeta> {
  const res = await get(url);
  if (!res.ok) return EMPTY;
  // The tags sit in <head>: no need to read the whole page.
  const html = (await res.text()).slice(0, 200_000);
  const og = (prop: string) =>
    html.match(new RegExp(`<meta[^>]+property="og:${prop}"[^>]+content="([^"]*)"`))?.[1];
  const rawTitle = og("title");
  return {
    // "Today’s Hits on Apple Music" → "Today’s Hits"
    title: cleanTitle(rawTitle && decodeEntities(rawTitle).replace(/\s+(on|sur) Apple Music$/i, "")),
    imageUrl: safeImage(og("image") && decodeEntities(og("image")!)),
  };
}

export async function fetchPlaylistMeta(
  platform: PlaylistPlatform,
  url: string,
): Promise<PlaylistMeta> {
  try {
    if (platform === "spotify") return await spotify(url);
    if (platform === "deezer") return await deezer(url);
    return await appleMusic(url);
  } catch {
    return EMPTY;
  }
}
