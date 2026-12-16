// Wallet LP history entry point & query pager orchestrating DLMM, DLMM Pro & DAMM v2 streams
import { WALLET_LP_PER_PAGE, walletPagerReach } from "../shared/protocol.js";
import { createCache } from "./cache.js";
import { PER_PAGE, RATE_RESERVE, ROUND_MS, walletConfig, nowSec, parseWalletLpRequest, isEmptyLp, lpSortKey, unfiltered } from "./wallet/request.js";
import { firstRound, pending, frontier, hostWait, uncap } from "./wallet/streams.js";
import { allTimeClosed, closedFeeTotals, summaryOf } from "./wallet/summary.js";

export { WALLET_LP_PER_PAGE, walletConfig, parseWalletLpRequest, isEmptyLp };

const generations = createCache({ max: 200 });
const queries = createCache({ ttl: 5 * 60 * 1000, max: 20 });

function newQuery(wallet, filter, gen) {
  return {
    wallet, filter, gen, startedAt: nowSec(), started: false, poolOnly: false,
    onProgress: null, positions: [], emptyHidden: 0, seen: new Set(), failed: new Set(),
    scanCapped: false, uncapped: false, tries: new Map(), waitMs: 0,
    feeTotals: null, feeTotalsSettled: false, feeTotalsValue: null, feeTotalsFailed: false,
    closedFetched: new Set(), dlmmQueued: new Set(), dlmmQueue: [],
    dlmmListPage: 0, dlmmListSize: 0, dlmmListDone: false, dlmmListCapped: false,
    dlmmListTotal: null, dlmmListPositions: null, dlmmListBound: Infinity, dlmmMore: new Map(),
    proTotals: null, proClosedFetched: new Set(), proQueued: new Set(), proQueue: [],
    proListPage: 0, proListDone: false, proListCapped: false,
    proListTotal: null, proListBound: Infinity, proMore: new Map(),
    dammCursor: null, dammPages: 0, dammDone: false, dammCapped: false, dammBound: Infinity,
    chain: Promise.resolve(),
  };
}

async function fill(q, target, count = target, budget = walletConfig.requestsPerReply, { reserve = 0 } = {}) {
  if (!q.started) { q.started = true; await firstRound(q); }
  q.waitMs = 0;
  const until = Date.now() + ROUND_MS;
  let requests = 0;
  while (requests < budget && Date.now() <= until) {
    const top = frontier(q);
    if (top === -Infinity) break;
    if (Number.isFinite(target) && q.positions.length >= count && q.positions.filter((p) => lpSortKey(p) > top).length >= target) break;
    const tasks = pending(q);
    if (!Number.isFinite(target) && tasks.length > 1) {
      /** @type {Map<string, any>} */
      const byHost = new Map();
      for (const t of tasks) { const cur = byHost.get(t.host); if (!cur || t.bound > cur.bound) byHost.set(t.host, t); }
      const runnable = [];
      let minWait = 0;
      for (const t of byHost.values()) {
        const wait = hostWait(t.host, reserve);
        if (wait > 0) minWait = minWait ? Math.min(minWait, wait) : wait;
        else runnable.push(t);
      }
      if (!runnable.length) { q.waitMs = minWait; break; }
      const rem = budget - requests;
      const spentList = await Promise.all(runnable.map((t) => t.run({ budget: rem, reserve, until })));
      for (const s of spentList) requests += typeof s === "number" ? s : 1;
      if (q.waitMs > 0) break;
      continue;
    }
    const next = tasks.reduce((a, b) => (b.bound > a.bound ? b : a));
    const wait = hostWait(next.host, reserve);
    if (wait > 0) { q.waitMs = wait; break; }
    const need = Number.isFinite(count) ? Math.max(0, count - q.positions.length) : 0;
    const spent = await next.run({ budget: budget - requests, reserve, until, need });
    requests += typeof spent === "number" ? spent : 1;
    if (q.waitMs > 0) break;
  }
}

function pageOf(q, page) {
  q.positions.sort((a, b) => lpSortKey(b) - lpSortKey(a) || (a.address < b.address ? -1 : 1));
  const start = (page - 1) * PER_PAGE, positions = q.positions.slice(start, start + PER_PAGE), top = frontier(q);
  return {
    positions,
    settled: top === -Infinity || (positions.length === PER_PAGE && lpSortKey(positions[PER_PAGE - 1]) > top),
    hasMore: q.positions.length > start + PER_PAGE || top !== -Infinity,
    lastPage: top === -Infinity ? Math.max(1, Math.ceil(q.positions.length / PER_PAGE)) : null,
    pagesKnown: Math.max(1, Math.ceil(q.positions.length / PER_PAGE)),
    failed: [...q.failed].sort(),
    scanCapped: q.scanCapped || q.dlmmListCapped || q.proListCapped || q.dammCapped,
    waitMs: q.waitMs,
  };
}

/** @param {{ wallet: string, page: number, filter: any, fresh?: boolean, readOn?: boolean, countAll?: boolean, onProgress?: ((p: { done: number, total: number }) => void) | null }} opts */
export async function walletLpHistory({ wallet, page, filter, fresh, readOn = false, countAll = false, onProgress = null }) {
  if (fresh) generations.set(wallet, (generations.get(wallet) || 0) + 1);
  const gen = generations.get(wallet) || 0;
  const key = `${gen}|${wallet}|${filter.token}|${(filter.exclude || []).join(",")}|${filter.status}|${filter.from ?? ""}|${filter.to ?? ""}|${filter.showEmpty ? "empty" : ""}`;
  let q = queries.get(key);
  if (!q || (page === 1 && q.failed.size && !readOn)) { q = newQuery(wallet, filter, gen); queries.set(key, q); }
  const run = q.chain.then(async () => {
    q.onProgress = onProgress;
    if (filter.status === "closed" && unfiltered(filter)) { closedFeeTotals(q); allTimeClosed(q); }
    try {
      await fill(q, page * PER_PAGE, (walletPagerReach(page) - 1) * PER_PAGE + 1);
      let waitForFees = false;
      if (countAll) {
        let scanPools = true;
        if (filter.status === "closed" && unfiltered(filter) && q.feeTotals && !q.feeTotalsFailed) {
          waitForFees = true;
          const [totals, exact] = await Promise.all([closedFeeTotals(q), allTimeClosed(q)]);
          scanPools = !totals || exact?.count == null;
        }
        if (scanPools) {
          uncap(q);
          await fill(q, Infinity, Infinity, walletConfig.summaryRequests, { reserve: RATE_RESERVE });
        }
      }
      return { page, ...pageOf(q, page), summary: await summaryOf(q, { waitForFees }) };
    } finally { q.onProgress = null; }
  });
  q.chain = run.catch(() => {});
  const reply = await run;
  if (reply.failed.length === 3 && !reply.positions.length) {
    queries.delete(key);
    return { success: false, error: "Meteora's data API didn't answer. Try again shortly." };
  }
  return { success: true, ...reply };
}
