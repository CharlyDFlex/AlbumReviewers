#!/usr/bin/env node
// Imports albums released in the last few weeks (5 by default), with their
// tracklists, from the Deezer API (public, no key needed). Feeds the
// "Sorties récentes" row on the home page and /albums/mois.
//
// Two sources, both filtered to the release window:
//   - charts: Deezer's album charts, overall and per genre — what's being
//     listened to right now;
//   - artists: the latest releases of every artist already in the catalog —
//     so new albums by artists members follow show up too.
//
// Connects directly to Postgres (DATABASE_URL, same as the other import
// scripts) since the anon key's RLS policies don't allow catalog writes.
// Safe to re-run: albums are deduped against the catalog by artist + title
// (normalized, so "Texas Sun" and "Texas Sun - EP" count as the same).
//
// AI-generated / content-farm albums are kept out (see artist-trust.mjs):
// chart entries need an established artist (MIN_TRUSTED_FANS Deezer fans),
// and artists already in the catalog are skipped if they look like a farm.
//
// Usage:
//   npm run import:releases
//   WEEKS=3 npm run import:releases           # shorter window
//   SOURCES=charts npm run import:releases    # charts only (faster)
//   DRY_RUN=1 npm run import:releases         # show what would be imported

import { Client } from "pg";
import { readFileSync, existsSync } from "node:fs";
import { normalizeGenre } from "./genre.mjs";
import { isKnownAiArtist, isTrustedArtist, looksLikeContentFarm } from "./artist-trust.mjs";

const WEEKS = Number(process.env.WEEKS) || 5;
const SOURCES = (process.env.SOURCES ?? "charts,artists").split(",").map((s) => s.trim());
const DRY_RUN = !!process.env.DRY_RUN;
const MIN_TRACK_COUNT = 4;
// Deezer allows 50 requests / 5 s; stay well under it.
const REQUEST_GAP_MS = 150;
// Deezer chart ids: overall (0) + main genres.
const CHART_GENRES = [0, 132, 116, 152, 113, 165, 85, 106, 466, 144, 129, 52, 84, 464, 169, 197, 98, 173];

// Deezer's genre names are French and coarser than the catalog's — map them
// onto the existing /albums filter buckets (same table as
// src/lib/search-import.ts).
const DEEZER_GENRES = {
  "Rap/Hip Hop": "Hip Hop",
  Classique: "Classical",
  "Films/Jeux vidéo": "Soundtrack",
  "Soul & Funk": "Soul",
  Latino: "Latin",
  Jeunesse: "Children's Music",
  "Chanson française": "Chanson Française",
  "Musique africaine": "Worldwide",
  "Musique arabe": "Worldwide",
  "Musique asiatique": "Worldwide",
  "Musique brésilienne": "Worldwide",
  "Musique indienne": "Worldwide",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envPath = "prisma/.env";
  if (existsSync(envPath)) {
    const line = readFileSync(envPath, "utf8")
      .split("\n")
      .find((l) => l.trim().startsWith("DATABASE_URL="));
    if (line) return line.slice(line.indexOf("=") + 1).trim().replace(/^"|"$/g, "");
  }
  throw new Error(
    "DATABASE_URL introuvable. Renseigne-le dans prisma/.env (voir prisma/.env.example) ou en variable d'environnement.",
  );
}

let lastRequest = 0;
async function deezer(path, attempt = 1) {
  const wait = lastRequest + REQUEST_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const res = await fetch(`https://api.deezer.com/${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${path}`);
  const data = await res.json();
  // Deezer reports quota errors in the body with a 200 status.
  if (data?.error?.code === 4) {
    if (attempt > 4) throw new Error(`quota Deezer dépassé : ${path}`);
    await sleep(5000 * attempt);
    return deezer(path, attempt + 1);
  }
  if (data?.error) throw new Error(`${data.error.message ?? "erreur"} pour ${path}`);
  return data;
}

function simplifyName(name) {
  return name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
}

// Not new music: compilations, anniversary reissues, remasters, covers.
const NOT_NEW = /greatest hits|best of|anniversary|remaster|\bperforms\b|tribute to/i;

function normalizeTitle(title) {
  return title
    .toLowerCase()
    .replace(/\s+-\s+(ep|single)$/, "")
    // "X (Deluxe Edition)" is the same release as "X"
    .replace(/\s*[([][^)\]]*(deluxe|expanded|edition|version|bonus)[^)\]]*[)\]]\s*$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function inWindow(releaseDate, from, to) {
  return typeof releaseDate === "string" && releaseDate >= from && releaseDate <= to;
}

// --- Collect candidates --------------------------------------------------------

async function collectFromCharts(from, to, candidates) {
  const ids = new Set();
  for (const genre of CHART_GENRES) {
    try {
      const data = await deezer(`chart/${genre}/albums?limit=100`);
      for (const a of data.data ?? []) ids.add(a.id);
    } catch (err) {
      console.warn(`  classement ${genre} ignoré : ${err.message}`);
    }
  }
  console.log(`Classements : ${ids.size} albums distincts, vérification des dates...`);
  for (const id of ids) {
    if (candidates.has(id)) continue;
    try {
      const album = await deezer(`album/${id}`);
      if (inWindow(album.release_date, from, to)) candidates.set(id, { album, catalogArtistId: null });
    } catch (err) {
      console.warn(`  album ${id} ignoré : ${err.message}`);
    }
  }
}

async function collectFromCatalogArtists(client, from, to, candidates) {
  const { rows: artists } = await client.query("select id, name from public.artists order by name");
  console.log(`Artistes du catalogue : ${artists.length}, recherche de leurs nouveautés...`);
  for (const artist of artists) {
    try {
      // Only the exact artist (same name modulo case/accents/punctuation),
      // most-followed one first — never a same-named tribute act.
      const found = await deezer(`search/artist?q=${encodeURIComponent(artist.name)}&limit=10`);
      const match = (found.data ?? [])
        .filter((a) => simplifyName(a.name) === simplifyName(artist.name))
        .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0))[0];
      if (!match || looksLikeContentFarm(match)) continue;
      const releases = await deezer(`artist/${match.id}/albums?limit=50`);
      for (const r of releases.data ?? []) {
        if (!inWindow(r.release_date, from, to) || candidates.has(r.id)) continue;
        const album = await deezer(`album/${r.id}`);
        candidates.set(r.id, { album, catalogArtistId: artist.id });
      }
    } catch (err) {
      console.warn(`  ${artist.name} ignoré : ${err.message}`);
    }
  }
}

// --- Import ----------------------------------------------------------------------

const artistStats = new Map(); // Deezer artist id -> { nb_fan, nb_album } | null
async function getArtistStats(deezerArtistId) {
  if (!artistStats.has(deezerArtistId)) {
    artistStats.set(deezerArtistId, await deezer(`artist/${deezerArtistId}`).catch(() => null));
  }
  return artistStats.get(deezerArtistId);
}

async function findOrCreateArtist(client, name) {
  const existing = await client.query("select id from public.artists where lower(name) = lower($1) limit 1", [name]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  if (DRY_RUN) return null;
  const inserted = await client.query("insert into public.artists (name) values ($1) returning id", [name]);
  return inserted.rows[0].id;
}

// Normalized titles of every album by this artist or by an artist whose
// name contains it ("Khruangbin & Leon Bridges" for "Khruangbin").
async function knownTitles(client, artistName) {
  const { rows } = await client.query(
    `select al.title from public.albums al
       join public.artists ar on ar.id = al.artist_id
      where lower(ar.name) like '%' || lower($1) || '%'`,
    [artistName.replace(/[%_\\]/g, "\\$&")],
  );
  return new Set(rows.map((r) => normalizeTitle(r.title)));
}

async function importAlbum(client, { album, catalogArtistId }, stats) {
  const tracks = album.tracks?.data ?? [];
  if (album.record_type === "single" || album.record_type === "compile") return;
  if ((album.nb_tracks ?? tracks.length) < MIN_TRACK_COUNT || tracks.length === 0) return;

  const artistName = album.artist?.name?.trim();
  const title = album.title?.trim();
  if (!artistName || !title || NOT_NEW.test(title)) return;
  if (isKnownAiArtist(artistName)) {
    console.log(`  - ignoré (artiste IA connu) : ${artistName} — ${title}`);
    stats.untrusted++;
    return;
  }

  // Also checks this run's own imports, so a "(Deluxe Edition)" listed next
  // to the standard one is skipped even in DRY_RUN (nothing written yet).
  const key = `${simplifyName(artistName)}|${normalizeTitle(title)}`;
  if (stats.seen.has(key) || (await knownTitles(client, artistName)).has(normalizeTitle(title))) {
    stats.skipped++;
    return;
  }
  stats.seen.add(key);

  // Chart entries (no catalog artist) must come from an established artist.
  if (!catalogArtistId && album.artist?.id && !isTrustedArtist(await getArtistStats(album.artist.id))) {
    console.log(`  - ignoré (artiste peu suivi, possible contenu IA) : ${artistName} — ${title}`);
    stats.untrusted++;
    return;
  }

  const genreName = album.genres?.data?.[0]?.name;
  const genre = genreName ? (DEEZER_GENRES[genreName] ?? normalizeGenre(genreName)) : null;
  console.log(`  + ${album.release_date}  ${artistName} — ${title}${genre ? `  [${genre}]` : ""}`);
  stats.inserted++;
  if (DRY_RUN) return;

  const artistId = catalogArtistId ?? (await findOrCreateArtist(client, artistName));
  await client.query("begin");
  try {
    const inserted = await client.query(
      `insert into public.albums (artist_id, title, cover_url, release_date, genre)
       values ($1, $2, $3, $4, $5) returning id`,
      [artistId, title, album.cover_xl ?? null, album.release_date, genre],
    );
    const albumId = inserted.rows[0].id;
    // Sequential numbering across discs: track_number is unique per album.
    const ordered = [...tracks].sort(
      (a, b) => (a.disk_number ?? 1) - (b.disk_number ?? 1) || (a.track_position ?? 0) - (b.track_position ?? 0),
    );
    for (const [i, t] of ordered.entries()) {
      await client.query(
        `insert into public.tracks (album_id, track_number, title, duration_seconds)
         values ($1, $2, $3, $4)`,
        [albumId, i + 1, t.title ?? "Untitled", typeof t.duration === "number" ? t.duration : null],
      );
    }
    await client.query("commit");
    stats.tracks += ordered.length;
  } catch (err) {
    await client.query("rollback");
    stats.inserted--;
    console.error(`    échec pour "${title}" : ${err.message}`);
  }
}

async function main() {
  const today = new Date();
  const to = today.toISOString().slice(0, 10);
  const from = new Date(today.getTime() - WEEKS * 7 * 864e5).toISOString().slice(0, 10);
  console.log(`Sorties du ${from} au ${to} (${WEEKS} semaines)${DRY_RUN ? " — simulation, rien n'est écrit" : ""}\n`);

  const client = new Client({ connectionString: loadDatabaseUrl(), ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Deezer album id -> { album, catalogArtistId }
  const candidates = new Map();
  if (SOURCES.includes("charts")) await collectFromCharts(from, to, candidates);
  if (SOURCES.includes("artists")) await collectFromCatalogArtists(client, from, to, candidates);
  console.log(`\n${candidates.size} sorties trouvées dans la période, import...`);

  const stats = { inserted: 0, skipped: 0, untrusted: 0, tracks: 0, seen: new Set() };
  // Newest first; on the same day the shorter title first, so the standard
  // edition wins over its "(Deluxe Edition)".
  const sorted = [...candidates.values()].sort(
    (a, b) =>
      b.album.release_date.localeCompare(a.album.release_date) ||
      a.album.title.length - b.album.title.length,
  );
  for (const candidate of sorted) await importAlbum(client, candidate, stats);

  await client.end();
  console.log("\nTerminé.");
  console.log(`  ${stats.inserted} albums ${DRY_RUN ? "à ajouter" : "ajoutés"}, ${stats.skipped} déjà présents, ${stats.untrusted} écartés (artiste peu suivi).`);
  if (!DRY_RUN) console.log(`  ${stats.tracks} morceaux ajoutés.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
