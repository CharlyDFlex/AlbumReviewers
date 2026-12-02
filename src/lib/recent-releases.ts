// "Recent releases" window shown on the home page and /albums/mois. Keep in
// sync with the default WEEKS of scripts/import-new-releases.mjs, which
// fills it.
export const RECENT_RELEASE_WEEKS = 5;

/** Release-date bounds (YYYY-MM-DD, both inclusive) of the window: the last
 * RECENT_RELEASE_WEEKS weeks up to today — announced future releases
 * excluded. */
export function recentReleaseRange(now = new Date()) {
  const to = now.toISOString().slice(0, 10);
  const from = new Date(now.getTime() - RECENT_RELEASE_WEEKS * 7 * 864e5)
    .toISOString()
    .slice(0, 10);
  return { from, to };
}
