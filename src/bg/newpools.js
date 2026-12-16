// Shared new-pool feed planner for 1-min watchlist checks (plans which tokens need a full scan)
import { stripSolanaNetwork } from "./parse.js";

export const FULL_SCAN_EVERY_MS = 10 * 60_000;
const SCAN_AGE_MARGIN_MS = 5_000;
const FEED_REACH_MS = 60_000;

/** @param {any} answer */
export function parseNewPools(answer) {
  if (!Array.isArray(answer?.data)) return null;
  const pools = [];
  for (const p of answer.data) {
    const address = p?.attributes?.address;
    if (typeof address !== "string" || !address) continue;
    const rel = p.relationships || {};
    const mints = [stripSolanaNetwork(rel.base_token?.data?.id), stripSolanaNetwork(rel.quote_token?.data?.id)].filter(Boolean);
    pools.push({ address, mints });
  }
  return { pools };
}

export function createFeedTracker() {
  /** @type {number | null} */
  let coveredSince = null;
  let lastPage = new Set();
  const lastScan = new Map();

  return {
    /** @param {{ pools: { address: string, mints: string[] }[] } | null} feed @param {string[]} mints @param {number} now */
    plan(feed, mints, now) {
      if (!feed?.pools.length) {
        coveredSince = null;
        lastPage = new Set();
      } else {
        const page = new Set(feed.pools.map((p) => p.address));
        const overlaps = [...lastPage].some((a) => page.has(a));
        if (coveredSince == null) coveredSince = now - FEED_REACH_MS;
        else if (!overlaps) coveredSince = now - SCAN_AGE_MARGIN_MS;
        lastPage = page;
      }

      const inFeed = new Set();
      for (const p of feed?.pools || []) for (const m of p.mints) inFeed.add(m.toLowerCase());
      const watched = new Set(mints.map((m) => m.toLowerCase()));
      for (const key of lastScan.keys()) if (!watched.has(key)) lastScan.delete(key);

      const scan = [];
      let feedHits = 0;
      for (const mint of mints) {
        const key = mint.toLowerCase(), last = lastScan.get(key), hit = inFeed.has(key);
        if (hit) feedHits++;
        const covered = coveredSince != null && last != null && last >= coveredSince && now - last < FULL_SCAN_EVERY_MS;
        if (hit || !covered) scan.push(mint);
      }
      return { scan, skipped: mints.length - scan.length, feedHits };
    },
    scanned: (mint, startedAt) => { lastScan.set(mint.toLowerCase(), startedAt - SCAN_AGE_MARGIN_MS); },
    forget: (mint) => { if (typeof mint === "string" && mint) lastScan.delete(mint.toLowerCase()); },
  };
}
