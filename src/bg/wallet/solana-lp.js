/* ──────────────────────────────────────────────────────────────
   MetAgent — Background wallet adapter: Solana (Meteora LP history)
   Entry point & query pager orchestrating DLMM + DAMM v2 streams
   (request.js, mappers.js, streams.js, summary.js) and mapping the
   output onto the shared WalletView model (shared/wallet-model.js).
   Newest event first, 5 positions per page.
   ────────────────────────────────────────────────────────────── */

import { WALLET_LP_PER_PAGE, walletPagerReach } from "../../shared/protocol.js";
import { buildWalletView, normalizeSolanaPosition, solanaCoverageNote } from "../../shared/wallet-model.js";
import { createCache } from "../cache.js";
import {
  PER_PAGE, RATE_RESERVE, ROUND_MS, walletConfig, nowSec,
  parseWalletLpRequest, isEmptyLp, lpSortKey, unfiltered,
} from "./request.js";
import { firstRound, pending, frontier, hostWait, uncap } from "./streams.js";
import { closedFeeTotals, summaryOf } from "./summary.js";

export { WALLET_LP_PER_PAGE, walletConfig, parseWalletLpRequest, isEmptyLp };

const generations = createCache({ max: 200 }); // wallet -> refresh count
const queries = createCache({ ttl: 5 * 60 * 1000, max: 20 });

function newQuery(wallet, filter, gen) {
  return {
    wallet, filter, gen,
    startedAt: nowSec(),    // anchors default closed-range start_time so caching & pagination stay consistent
    started: false,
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
    feeTotalsFailed: false,
    closedFetched: new Set(), // closed-list pools whose closed positions were asked for
    dlmmQueue: [],          // closed-list pools not asked for yet, newest close first
    dlmmListPage: 0,
    dlmmListDone: false,
    dlmmListCapped: false,
    dlmmListTotal: null,    // pools in the closed list (its totalCount), for the counting progress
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
    if (q.positions.length >= count && q.positions.filter((p) => lpSortKey(p) > top).length >= target) break;
    const next = pending(q).reduce((a, b) => (b.bound > a.bound ? b : a));
    const wait = hostWait(next.host, reserve);
    if (wait > 0) {
      q.waitMs = wait;
      break;
    }
    const spent = await next.run();
    requests += typeof spent === "number" ? spent : 1;
  }
}

// settled: the page can't change any more. Either everything is read, or the page is full and its
// oldest row is newer than any position still unread. An unsettled page may gain rows (or have
// rows pushed to the next page) once more is read: the view doesn't keep it and asks again.
function pageOf(q, page) {
  q.positions.sort((a, b) => lpSortKey(b) - lpSortKey(a) || (a.address < b.address ? -1 : 1));
  const start = (page - 1) * PER_PAGE;
  const positions = q.positions.slice(start, start + PER_PAGE).map(normalizeSolanaPosition);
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
 * One page of a Solana wallet's Meteora LP history (request from parseWalletLpRequest).
 * Resolves a WalletLpReply + shared `walletView` model. onProgress({ done, total }) hears
 * the open pools read.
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
    // The unfiltered closed summary's totals load alongside the page
    if (filter.status === "closed" && unfiltered(filter)) closedFeeTotals(q);
    try {
      // Enough positions to show this page, and to tell whether the pager's last number has any
      const reach = (walletPagerReach(page) - 1) * PER_PAGE + 1;
      await fill(q, page * PER_PAGE, reach);
      if (countAll) {
        uncap(q);
        await fill(q, Infinity, Infinity, walletConfig.summaryRequests, { reserve: RATE_RESERVE });
      }
      const pageData = pageOf(q, page);
      const summary = await summaryOf(q);
      const coverage = solanaCoverageNote();
      return {
        page,
        ...pageData,
        summary,
        coverage,
        walletView: buildWalletView({
          chain: "solana",
          address: wallet,
          positions: pageData.positions,
          totals: summary,
          coverage,
        }),
      };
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
