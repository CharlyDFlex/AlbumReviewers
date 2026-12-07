#!/usr/bin/env node
// Audits the catalog for likely AI-generated / content-farm albums, using
// the same rules as the imports (see artist-trust.mjs): every catalog artist
// is looked up on Deezer, and flagged when
//   - blocked: listed in data/ai-artists.json (known AI personas);
//   - hijack: a little-followed artist whose album is titled after another
//     catalog artist ("Green Day" by AUNG PHYO) — keyword-stuffed uploads
//     that searches used to drag in;
//   - farm: under MIN_TRUSTED_FANS fans but FARM_MIN_ALBUMS albums or more;
//   - low:  under MIN_TRUSTED_FANS fans;
//   - missing: not found on Deezer at all (often fine: old or obscure
//     artists imported from MusicBrainz/iTunes — listed for review only).
//
// Albums members have already rated, logged or put on their list are never
// deleted, only reported.
//
// Usage:
//   npm run audit:ai                       # report only, writes nothing
//   APPLY=1 npm run audit:ai               # delete the "blocked" and "hijack" albums
//   APPLY=1 LEVELS=blocked,hijack,farm ... # also the content farms
//
// The fan threshold alone also catches real niche artists (film composers,
// classical soloists...), so "farm" and "low" are opt-in: read the report
// before deleting them.
//   APPLY=1 LEVELS=farm,low,missing ...    # also artists missing from Deezer

import { Client } from "pg";
import { readFileSync, existsSync } from "node:fs";
import {
  isKnownAiArtist,
  isTrustedArtist,
  looksLikeContentFarm,
  MIN_TRUSTED_FANS,
  simplifyName,
} from "./artist-trust.mjs";

const APPLY = !!process.env.APPLY;
const LEVELS = (process.env.LEVELS ?? "blocked,hijack").split(",").map((s) => s.trim());
// Deezer allows 50 requests / 5 s; stay well under it.
const REQUEST_GAP_MS = 150;
// "hijack" only for really small artists: an established one may well name
// an album after someone else ("Lay Low" by Eddie Chacon).
const HIJACK_MAX_FANS = 500;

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
  throw new Error("DATABASE_URL introuvable (prisma/.env ou variable d'environnement).");
}

let lastRequest = 0;
async function deezer(path, attempt = 1) {
  const wait = lastRequest + REQUEST_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const res = await fetch(`https://api.deezer.com/${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${path}`);
  const data = await res.json();
  if (data?.error?.code === 4) {
    if (attempt > 4) throw new Error(`quota Deezer dépassé : ${path}`);
    await sleep(5000 * attempt);
    return deezer(path, attempt + 1);
  }
  if (data?.error) throw new Error(`${data.error.message ?? "erreur"} pour ${path}`);
  return data;
}

async function classify(name) {
  if (isKnownAiArtist(name)) return { level: "blocked", fans: null, deezerAlbums: null };
  const found = await deezer(`search/artist?q=${encodeURIComponent(name)}&limit=10`);
  const match = (found.data ?? [])
    .filter((a) => simplifyName(a.name) === simplifyName(name))
    .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0))[0];
  if (!match) return { level: "missing", fans: null, deezerAlbums: null };
  if (isTrustedArtist(match)) return { level: "ok", fans: match.nb_fan, deezerAlbums: match.nb_album };
  return {
    level: looksLikeContentFarm(match) ? "farm" : "low",
    fans: match.nb_fan ?? 0,
    deezerAlbums: match.nb_album ?? 0,
  };
}

async function main() {
  const client = new Client({ connectionString: loadDatabaseUrl(), ssl: { rejectUnauthorized: false } });
  await client.connect();

  // Every artist with its albums and how much members used each album.
  const { rows } = await client.query(`
    select ar.id as artist_id, ar.name as artist_name, al.id as album_id, al.title,
           (select count(*) from public.album_ratings r where r.album_id = al.id)::int
         + (select count(*) from public.listens l where l.album_id = al.id)::int
         + (select count(*) from public.watchlist w where w.album_id = al.id)::int as activity
      from public.artists ar
      left join public.albums al on al.artist_id = ar.id
     order by ar.name, al.title`);
  const artists = new Map();
  for (const r of rows) {
    if (!artists.has(r.artist_id)) artists.set(r.artist_id, { id: r.artist_id, name: r.artist_name, albums: [] });
    if (r.album_id) artists.get(r.artist_id).albums.push({ id: r.album_id, title: r.title, activity: r.activity });
  }
  console.log(`${artists.size} artistes à vérifier sur Deezer (seuil : ${MIN_TRUSTED_FANS} fans)...\n`);

  const flagged = [];
  let n = 0;
  for (const artist of artists.values()) {
    if (++n % 50 === 0) console.log(`  ${n}/${artists.size}...`);
    try {
      const result = await classify(artist.name);
      if (result.level !== "ok") flagged.push({ ...artist, ...result });
    } catch (err) {
      console.warn(`  ${artist.name} ignoré : ${err.message}`);
    }
  }

  // "hijack": album titled after another catalog artist.
  const artistNames = new Set([...artists.values()].map((a) => simplifyName(a.name)));
  for (const a of flagged) {
    if (a.level === "blocked" || a.level === "missing" || a.fans >= HIJACK_MAX_FANS) continue;
    const own = simplifyName(a.name);
    const hijacks = a.albums.filter((al) => {
      const t = simplifyName(al.title.replace(/\s+-\s+(ep|single)$/i, ""));
      return t.length >= 3 && t !== own && artistNames.has(t);
    });
    if (hijacks.length > 0) {
      a.level = "hijack";
      a.albums = hijacks;
    }
  }

  const labels = {
    hijack: "Titres détournés (album nommé d'après un autre artiste)",
    blocked: "Artistes IA connus (data/ai-artists.json)",
    farm: "Fermes à contenu probables (peu de fans, énormément d'albums)",
    low: `Artistes peu suivis (moins de ${MIN_TRUSTED_FANS} fans)`,
    missing: "Introuvables sur Deezer (souvent légitimes : à vérifier)",
  };
  const toDelete = [];
  for (const level of ["blocked", "hijack", "farm", "low", "missing"]) {
    const group = flagged.filter((a) => a.level === level);
    console.log(`\n=== ${labels[level]} : ${group.length} artistes ===`);
    for (const a of group) {
      const stats = a.fans == null ? "" : ` (${a.fans} fans, ${a.deezerAlbums} albums sur Deezer)`;
      console.log(`- ${a.name}${stats}`);
      for (const al of a.albums) {
        const kept = al.activity > 0;
        console.log(`    ${kept ? "• conservé (activité des membres)" : "•"} ${al.title}`);
        if (!kept && LEVELS.includes(level)) toDelete.push(al.id);
      }
      if (a.albums.length === 0) console.log("    (aucun album)");
    }
  }

  console.log(`\n${toDelete.length} albums ${APPLY ? "à supprimer" : "seraient supprimés avec APPLY=1"} (niveaux : ${LEVELS.join(", ")}).`);
  if (APPLY && toDelete.length > 0) {
    await client.query("begin");
    try {
      // Tracks, ratings etc. go with them (on delete cascade).
      const del = await client.query("delete from public.albums where id = any($1::uuid[])", [toDelete]);
      // Flagged artists left without any album.
      const flaggedIds = flagged.filter((a) => LEVELS.includes(a.level)).map((a) => a.id);
      const orphans = await client.query(
        `delete from public.artists ar
          where ar.id = any($1::uuid[])
            and not exists (select 1 from public.albums al where al.artist_id = ar.id)`,
        [flaggedIds],
      );
      await client.query("commit");
      console.log(`Supprimés : ${del.rowCount} albums, ${orphans.rowCount} artistes devenus vides.`);
    } catch (err) {
      await client.query("rollback");
      throw err;
    }
  }
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
