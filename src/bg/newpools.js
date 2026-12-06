/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: the shared new-pool feed for watchlist checks
   Every 1-min watchlist check first reads the proxy's list of the
   20 newest Meteora pools (/v1/new-meteora-pools, one cached answer
   shared by every install). A watched token is scanned on its own
   only when:
   - a new pool of it is in the feed;
   - the feed was broken since its last full scan (first check, a
     failed feed, or a page that no longer overlaps the last one, so
     pools could have slipped between two pages);
   - its last full scan is older than FULL_SCAN_EVERY_MS: the fallback
     for pools CoinGecko lists late or never.
   Without the feed (CoinGecko down) every watched token is scanned,
   as before. Pure logic: no requests, no browser APIs. Times are this
   machine's clock only, so a wrong system clock can't open a gap.
   ────────────────────────────────────────────────────────────── */

// Every watched token still gets its own full scan at least this often
export const FULL_SCAN_EVERY_MS = 10 * 60_000;
// A scan result can be up to a few seconds old (reused scans): count it as a bit earlier
const SCAN_AGE_MARGIN_MS = 5_000;
// A new unbroken run of the feed counts from this long before its first page. Safe because one page
// reaches back much further (about 18 minutes of Meteora pools, measured 6 Dec 2026).
const FEED_REACH_MS = 60_000;

const stripNetwork = (id) => (typeof id === "string" ? id.replace(/^solana_/, "") : "");

/**
 * The proxy's megafilter answer as `{ pools: [{ address, mints }] }`, newest first, or null when it
 * is not a usable list. `mints` are the pool's base and quote token addresses.
 * @param {any} answer
 */
export function parseNewPools(answer) {
  if (!Array.isArray(answer?.data)) return null;
  const pools = [];
  for (const p of answer.data) {
    const address = p?.attributes?.address;
    if (typeof address !== "string" || !address) continue;
    const rel = p.relationships || {};
    const mints = [stripNetwork(rel.base_token?.data?.id), stripNetwork(rel.quote_token?.data?.id)].filter(Boolean);
    pools.push({ address, mints });
  }
  return { pools };
}

/** Remembers the feed between checks and plans which watched tokens to scan. */
export function createFeedTracker() {
  /** Local time since which the feed has been unbroken, or null @type {number | null} */
  let coveredSince = null;
  /** Pool addresses of the last page seen */
  let lastPage = new Set();
  /** Mint (lowercased) -> start time of its last successful full scan */
  const lastScan = new Map();

  return {
    /**
     * @param {{ pools: { address: string, mints: string[] }[] } | null} feed this check's feed, or null if it failed
     * @param {string[]} mints the watched tokens to consider
     * @param {number} now
     * @returns {{ scan: string[], skipped: number, feedHits: number }}
     */
    plan(feed, mints, now) {
      if (!feed || feed.pools.length === 0) {
        coveredSince = null;
        lastPage = new Set();
      } else {
        const page = new Set(feed.pools.map((p) => p.address));
        const overlaps = [...lastPage].some((a) => page.has(a));
        if (coveredSince == null || !overlaps) coveredSince = now - FEED_REACH_MS;
        lastPage = page;
      }

      const inFeed = new Set();
      for (const p of feed?.pools || []) for (const m of p.mints) inFeed.add(m.toLowerCase());

      const watched = new Set(mints.map((m) => m.toLowerCase()));
      for (const key of lastScan.keys()) if (!watched.has(key)) lastScan.delete(key); // unwatched

      const scan = [];
      let feedHits = 0;
      for (const mint of mints) {
        const key = mint.toLowerCase();
        const last = lastScan.get(key);
        const hit = inFeed.has(key);
        if (hit) feedHits++;
        const covered = coveredSince != null && last != null && last >= coveredSince && now - last < FULL_SCAN_EVERY_MS;
        if (hit || !covered) scan.push(mint);
      }
      return { scan, skipped: mints.length - scan.length, feedHits };
    },

    /** A full scan of `mint` that started at `startedAt` finished without an error. */
    scanned(mint, startedAt) {
      lastScan.set(mint.toLowerCase(), startedAt - SCAN_AGE_MARGIN_MS);
    },
  };
}
