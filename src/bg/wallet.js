/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: a wallet's LP history
   Entry point & query pager orchestrating DLMM + DAMM v2 streams
   (wallet/request.js, wallet/mappers.js, wallet/streams.js,
   wallet/summary.js). Newest event first, 5 positions per page.
   ────────────────────────────────────────────────────────────── */

import { WALLET_LP_PER_PAGE, walletPagerReach } from "../shared/protocol.js";
import { createCache } from "./cache.js";
import {
  PER_PAGE, RATE_RESERVE, ROUND_MS, walletConfig, nowSec,
  parseWalletLpRequest, isEmptyLp, lpSortKey, unfiltered,
} from "./wallet/request.js";
import { firstRound, pending, frontier, hostWait, uncap } from "./wallet/streams.js";
import { allTimeClosed, closedFeeTotals, summaryOf } from "./wallet/summary.js";

export { WALLET_LP_PER_PAGE, walletConfig, parseWalletLpRequest, isEmptyLp };

const generations = createCache({ max: 200 }); // wallet -> refresh count
const queries = createCache({ ttl: 5 * 60 * 1000, max: 20 });

function newQuery(wallet, filter, gen) {
  return {
    wallet, filter, gen,
    startedAt: nowSec(),    // anchors default closed-range start_time so caching & pagination stay consistent
    started: false,
    poolOnly: false,
    onProgress: null,
    positions: [],          // matching positions, any order (sorted when a page is read)
    emptyHidden: 0,         // matching open positions left out because they are empty (isEmptyLp)
    seen: new Set(),        // position addresses already read
    failed: new Set(),      // "DLMM" | "DAMM v2"
    scanCapped: false,      // the open lists were cut (the closed ones: dlmmListCapped, dammCapped)
    uncapped: false,        // countAll: the closed lists are read past the scan cap
    tries: new Map(),       // request key -> failed tries (MAX_TRIES)
    waitMs: 0,              // the last fill stopped for the rate limit: ms until the host may be asked
    feeTotals: null,        // promise of closedFeeTotals (unfiltered closed summary)
    feeTotalsSettled: false,
    feeTotalsValue: null,
    feeTotalsFailed: false,
    closedFetched: new Set(), // closed-list pools whose closed positions were asked for
    dlmmQueued: new Set(),  // closed-list pools already added to dlmmQueue
    dlmmQueue: [],          // closed-list pools not asked for yet, newest close first
    dlmmListPage: 0,
    dlmmListSize: 0,        // 0 = default POOL_LIST_SIZE (50); switches to FEE_LIST_SIZE (1000) when uncapped
    dlmmListDone: false,
    dlmmListCapped: false,
    dlmmListTotal: null,    // pools in the closed list (its totalCount), for the counting progress
    dlmmListPositions: null, // closed positions in those pools (its totalPositions): sizes the first batch
    dlmmListBound: Infinity, // newest close a pool not listed yet can have
    dlmmMore: new Map(),    // pool -> { meta, status, page, bound }: a pool with more than one page of positions
    dammCursor: null,
    dammPages: 0,
    dammDone: false,
    dammCapped: false,
    dammBound: Infinity,
    chain: Promise.resolve(),
  };
}

// Loads until `target` positions are certainly the newest and at least `count` are loaded (so the
// pager knows which pages exist), or every stream is read, or `budget` requests were made, or
// ROUND_MS passed. Stops early when the next request's host must wait (q.waitMs says how long).
async function fill(q, target, count = target, budget = walletConfig.requestsPerReply, { reserve = 0 } = {}) {
  if (!q.started) {
    q.started = true;
    await firstRound(q);
  }
  q.waitMs = 0;
  const until = Date.now() + ROUND_MS;
  let requests = 0;
  while (requests < budget && Date.now() <= until) {
    const top = frontier(q);
    if (top === -Infinity) break;
    // Strictly newer than anything unread: the same test as `settled` in pageOf (a tie could still sort in)
    if (Number.isFinite(target) && q.positions.length >= count && q.positions.filter((p) => lpSortKey(p) > top).length >= target) break;
    const tasks = pending(q);
    // When counting everything (target === Infinity), run DLMM and DAMM v2 streams in parallel (different hosts!)
    if (!Number.isFinite(target) && tasks.length > 1) {
      /** @type {Map<string, any>} */
      const byHost = new Map();
      for (const t of tasks) {
        const cur = byHost.get(t.host);
        if (!cur || t.bound > cur.bound) byHost.set(t.host, t);
      }
      const runnable = [];
      let minWait = 0;
      for (const t of byHost.values()) {
        const wait = hostWait(t.host, reserve);
        if (wait > 0) minWait = minWait ? Math.min(minWait, wait) : wait;
        else runnable.push(t);
      }
      if (!runnable.length) {
        q.waitMs = minWait;
        break;
      }
      const rem = budget - requests;
      const spentList = await Promise.all(runnable.map((t) => t.run({ budget: rem, reserve, until })));
      for (const s of spentList) requests += typeof s === "number" ? s : 1;
      if (q.waitMs > 0) break;
      continue;
    }
    const next = tasks.reduce((a, b) => (b.bound > a.bound ? b : a));
    const wait = hostWait(next.host, reserve);
    if (wait > 0) {
      q.waitMs = wait;
      break;
    }
    const need = Number.isFinite(count) ? Math.max(0, count - q.positions.length) : 0;
    const spent = await next.run({ budget: budget - requests, reserve, until, need });
    requests += typeof spent === "number" ? spent : 1;
    if (q.waitMs > 0) break;
  }
}

// settled: the page can't change any more. Either everything is read, or the page is full and its
// oldest row is newer than any position still unread. An unsettled page may gain rows (or have
// rows pushed to the next page) once more is read: the view doesn't keep it and asks again.
function pageOf(q, page) {
  q.positions.sort((a, b) => lpSortKey(b) - lpSortKey(a) || (a.address < b.address ? -1 : 1));
  const start = (page - 1) * PER_PAGE;
  const positions = q.positions.slice(start, start + PER_PAGE);
  const top = frontier(q);
  return {
    positions,
    settled: top === -Infinity || (positions.length === PER_PAGE && lpSortKey(positions[PER_PAGE - 1]) > top),
    hasMore: q.positions.length > start + PER_PAGE || top !== -Infinity,
    lastPage: top === -Infinity ? Math.max(1, Math.ceil(q.positions.length / PER_PAGE)) : null,
    pagesKnown: Math.max(1, Math.ceil(q.positions.length / PER_PAGE)),
    failed: [...q.failed].sort(),
    scanCapped: q.scanCapped || q.dlmmListCapped || q.dammCapped,
    waitMs: q.waitMs,
  };
}

/**
 * One page of a wallet's LP history (request from parseWalletLpRequest). Resolves a
 * WalletLpReply (src/shared/protocol.js). onProgress({ done, total }) hears the open pools read.
 * readOn: the view asks again for a page cut short (settled: false), so the query continues.
 * countAll: the summary isn't complete yet; read on toward the end of the history (one more
 * round of requests), so the view can ask until it is.
 * @param {{ wallet: string, page: number, filter: any, fresh?: boolean, readOn?: boolean, countAll?: boolean, onProgress?: ((p: { done: number, total: number }) => void) | null }} opts
 */
export async function walletLpHistory({ wallet, page, filter, fresh, readOn = false, countAll = false, onProgress = null }) {
  if (fresh) generations.set(wallet, (generations.get(wallet) || 0) + 1);
  const gen = generations.get(wallet) || 0;
  const key = `${gen}|${wallet}|${filter.token}|${(filter.exclude || []).join(",")}|${filter.status}|${filter.from ?? ""}|${filter.to ?? ""}|${filter.showEmpty ? "empty" : ""}`;
  let q = queries.get(key);
  // Page 1 again after a failure (Retry, not reading on): start over, so the source that failed is asked again
  if (!q || (page === 1 && q.failed.size && !readOn)) {
    q = newQuery(wallet, filter, gen);
    queries.set(key, q);
  }
  // One page at a time per query: a second request waits, then reads what the first one loaded
  const run = q.chain.then(async () => {
    q.onProgress = onProgress;
    // The unfiltered closed summary's totals load alongside the page, in its first wave: they need
    // nothing from it (summaryOf reads the same answers from the cache)
    if (filter.status === "closed" && unfiltered(filter)) {
      closedFeeTotals(q);
      allTimeClosed(q);
    }
    try {
      // Enough positions to show this page, and to tell whether the pager's last number has any
      const reach = (walletPagerReach(page) - 1) * PER_PAGE + 1;
      await fill(q, page * PER_PAGE, reach);
      let waitForFees = false;
      if (countAll) {
        // If unfiltered closed fee totals are still loading from Page 1, await them first instead of
        // scanning individual closed pools unnecessarily; only fall back to per-pool counting if they failed.
        if (filter.status === "closed" && unfiltered(filter) && q.feeTotals && !q.feeTotalsFailed) {
          waitForFees = true;
          const totals = await closedFeeTotals(q);
          if (!totals) {
            uncap(q);
            await fill(q, Infinity, Infinity, walletConfig.summaryRequests, { reserve: RATE_RESERVE });
          }
        } else {
          uncap(q);
          await fill(q, Infinity, Infinity, walletConfig.summaryRequests, { reserve: RATE_RESERVE });
        }
      }
      return { page, ...pageOf(q, page), summary: await summaryOf(q, { waitForFees }) };
    } finally {
      q.onProgress = null;
    }
  });
  q.chain = run.catch(() => {});
  const reply = await run;
  if (reply.failed.length === 2 && !reply.positions.length) {
    queries.delete(key);
    return { success: false, error: "Meteora's data API didn't answer. Try again shortly." };
  }
  return { success: true, ...reply };
}
