/* ──────────────────────────────────────────────────────────────
   MetAgent — Background wallet LP: API streams, caches & frontier
   Fetches open and closed DLMM / DAMM v2 streams, maintains the
   merge frontier, and applies retry & rate-limit budgeting.
   ────────────────────────────────────────────────────────────── */

import { DLMM_API, DAMM_API, toFiniteNumber as num } from "../../shared/protocol.js";
import { baseTokenOf } from "../../shared/pools.js";
import { isPublicKey } from "../../shared/solana.js";
import { TIMEOUTS, fetchJson, pausedMs, rateRoom, mapLimit } from "../http.js";
import { createCache } from "../cache.js";
import {
  POOL_LIST_SIZE, POOL_ROWS_SIZE, DAMM_PAGE_SIZE, OPEN_POOL_PAGES,
  CONCURRENCY, FIRST_BATCH_MAX, COUNT_CONCURRENCY, COUNT_LIST_PAGES, FEE_LIST_SIZE, MAX_TRIES, DAY, MAX_DAYS,
  walletConfig, nowSec, tokenOf, isEmptyLp, lpSortKey, poolMatches, lpMatchesFilter,
} from "./request.js";
import { dlmmPoolMeta, dlmmLpPosition, dammLpPosition } from "./mappers.js";
import { recallOpenPools, rememberOpenPools } from "./open-pools.js";

// The same URL asked again within 60s (the summary and the first page, a filter change) shares one
// answer. A failure is not kept. `gen` changes on Refresh, so a refresh never reads an old answer.
const answers = createCache({ ttl: 60000, max: 300 });

export const fetchAnswer = async (url) => {
  const json = await fetchJson(url, { timeout: TIMEOUTS.walletLp });
  if (json == null || typeof json !== "object") throw new Error("No answer");
  return json;
};

export function get(q, url) {
  return answers.load(`${q.gen}|${url}`, () => fetchAnswer(url));
}

// A closed pool's positions, kept across queries (90D then 30D, another search, Refresh): they can
// only change when the pool closes another position, which moves its `lastClosedAt`, part of the key.
// Counting a time range reads one per closed pool (1600 on a busy wallet), so the next range reuses them.
const closedPools = createCache({ ttl: 30 * 60 * 1000, max: 5000 });
const closedPoolKey = (meta, url) => (meta.lastClosedAt == null ? null : `${meta.lastClosedAt}|${url}`);
const dlmmPoolUrl = (q, meta, status, page) =>
  `${DLMM_API}/positions/${encodeURIComponent(meta.pool)}/pnl?user=${q.wallet}&status=${status}&page=${page}&page_size=${POOL_ROWS_SIZE}`;
// Whether a pool's closed positions are already kept (asking for them makes no request)
const closedPoolKept = (q, meta) => {
  const key = closedPoolKey(meta, dlmmPoolUrl(q, meta, "closed", 1));
  return key != null && closedPools.has(key);
};

async function attempt(q, source, fn, onFail) {
  try {
    await fn();
  } catch {
    q.failed.add(source);
    onFail?.();
  }
}

const daysBack = (f, at = nowSec()) => (f.from == null ? MAX_DAYS : Math.min(MAX_DAYS, Math.max(1, Math.ceil((at - f.from) / DAY))));
const wants = (q, status) => q.filter.status === "all" || q.filter.status === status;

function add(q, p) {
  if (!p.address || q.seen.has(p.address)) return;
  q.seen.add(p.address);
  if (!lpMatchesFilter(p, q.filter)) return;
  if (!q.filter.showEmpty && isEmptyLp(p)) q.emptyHidden++;
  else q.positions.push(p);
}

// A request that failed is asked again later, up to MAX_TRIES. A failure while the host is paused
// (after a 429) doesn't count: it never reached the host.
function again(q, key, url) {
  if (pausedMs(url) > 0) return true;
  const tries = (q.tries.get(key) || 0) + 1;
  q.tries.set(key, tries);
  return tries < MAX_TRIES;
}

// Pages of a closed list a query reads: the scan cap, or far more while counting a summary
const listPages = (q) => (q.uncapped ? COUNT_LIST_PAGES : walletConfig.scanPages);

// countAll: read the closed lists on past the scan cap. Switches /portfolio to page_size=1000
// (restarting from page 1; dlmmQueued + closedFetched deduplicate pools already seen).
export function uncap(q) {
  if (q.uncapped) return;
  q.uncapped = true;
  if (q.dlmmListCapped || !q.dlmmListDone) {
    q.dlmmListCapped = false;
    q.dlmmListDone = false;
    q.dlmmListPage = 0;
    q.dlmmListSize = FEE_LIST_SIZE;
  }
  if (q.dammCapped) Object.assign(q, { dammCapped: false, dammDone: false });
}

// One pool's open or closed positions
async function fetchDlmmPool(q, meta, status, page = 1) {
  const url = dlmmPoolUrl(q, meta, status, page);
  const kept = status === "closed" ? closedPoolKey(meta, url) : null;
  const data = await (kept ? closedPools.load(kept, () => fetchAnswer(url)) : get(q, url));
  const rows = Array.isArray(data.positions) ? data.positions : [];
  const list = rows.map((row) => dlmmLpPosition(row, meta));
  list.forEach((p) => add(q, p));
  const key = `${status}|${meta.pool}`;
  if (data.hasNext === true && list.length) {
    q.dlmmMore.set(key, { meta, status, page: page + 1, bound: status === "open" ? Infinity : Math.min(...list.map(lpSortKey)) });
  } else {
    q.dlmmMore.delete(key);
  }
  return list.length;
}

function takePoolList(q, items) {
  for (const item of items) {
    const meta = dlmmPoolMeta(item);
    if (meta.lastClosedAt != null) q.dlmmListBound = meta.lastClosedAt;
    if (!isPublicKey(meta.pool) || q.closedFetched.has(meta.pool) || q.dlmmQueued.has(meta.pool)) continue;
    if (!poolMatches(baseTokenOf(meta.x, meta.y), meta.pool, q.filter)) continue;
    q.dlmmQueued.add(meta.pool);
    q.dlmmQueue.push(meta);
  }
}

// The next page of the closed-pool list. With a search, every page up to the cap is read at once
// after the first (its total says how many there are): the matches can be anywhere in the list.
async function fetchDlmmPoolList(q) {
  if (q.dlmmListPage >= listPages(q)) {
    q.dlmmListDone = true;
    q.dlmmListCapped = true;
    return 1;
  }
  const pageSize = q.dlmmListSize || POOL_LIST_SIZE;
  const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${pageSize}&days_back=${daysBack(q.filter, q.startedAt)}`;
  const first = ++q.dlmmListPage;
  let data;
  try {
    data = await get(q, url(first));
  } catch (err) {
    // Asked again later (the caller marks DLMM failed once the tries are used up)
    q.dlmmListPage--;
    if (again(q, `list|${pageSize}|${first}`, DLMM_API)) return 1;
    throw err;
  }
  if (first === 1) {
    q.dlmmListTotal = num(data.totalCount);
    q.dlmmListPositions = num(data.totalPositions);
  }
  const items = Array.isArray(data.pools) ? data.pools : [];
  takePoolList(q, items);
  if (data.hasNext !== true || !items.length) {
    q.dlmmListDone = true;
    return 1;
  }
  if (!q.filter.token || first !== 1) return 1;
  const pages = Math.ceil((num(data.totalCount) || 0) / (num(data.pageSize) || pageSize));
  // No usable total: read on page by page
  if (pages <= 1) return 1;
  const last = Math.min(pages, listPages(q));
  const rest = [];
  for (let page = 2; page <= last; page++) rest.push(page);
  // A page that fails doesn't throw away the ones that arrived: DLMM is reported as incomplete
  const settled = await Promise.allSettled(rest.map((page) => get(q, url(page))));
  for (const a of settled) {
    if (a.status === "fulfilled") takePoolList(q, Array.isArray(a.value?.pools) ? a.value.pools : []);
    else q.failed.add("DLMM");
  }
  q.dlmmListPage = last;
  q.dlmmListDone = true;
  if (pages > last) q.dlmmListCapped = true;
  return 1 + rest.length;
}

// Pools in the next closed batch: enough to hold the `need` positions the page still lacks, going by
// the list's positions per pool (with a margin), so a wallet with one position per pool fills page 1
// in one wave instead of several. At least CONCURRENCY, at most FIRST_BATCH_MAX.
function batchSize(q, need) {
  const perPool = q.dlmmListPositions && q.dlmmListTotal ? q.dlmmListPositions / q.dlmmListTotal : 0;
  if (!need || !(perPool > 0)) return CONCURRENCY;
  return Math.min(FIRST_BATCH_MAX, Math.max(CONCURRENCY, Math.ceil((1.5 * need) / perPool)));
}

// Closed-list pools in parallel. Returns how many network requests it made (pools already kept in
// `closedPools` cost 0 and don't consume budget). When `q.uncapped` (countAll), runs a continuous
// sliding-window worker pool up to `budget` / `until` / `reserve` instead of lockstep batches.
async function fetchQueuedPools(q, budget = Infinity, { reserve = 0, until = Infinity, need = 0 } = {}) {
  if (q.uncapped) {
    let requests = 0;
    const retry = [];
    const takeNext = () => {
      while (q.dlmmQueue.length) {
        const meta = q.dlmmQueue[0];
        if (q.closedFetched.has(meta.pool)) {
          q.dlmmQueue.shift();
          continue;
        }
        const kept = closedPoolKept(q, meta);
        if (!kept) {
          if (requests >= budget || Date.now() > until) return null;
          const wait = hostWait(DLMM_API, reserve);
          if (wait > 0) {
            q.waitMs = Math.max(q.waitMs, wait);
            return null;
          }
          requests++;
        }
        q.dlmmQueue.shift();
        q.closedFetched.add(meta.pool);
        return meta;
      }
      return null;
    };
    const worker = async () => {
      for (let meta = takeNext(); meta; meta = takeNext()) {
        try {
          await fetchDlmmPool(q, meta, "closed");
        } catch {
          if (again(q, `closed|${meta.pool}`, DLMM_API)) {
            q.closedFetched.delete(meta.pool);
            retry.push(meta);
          } else {
            q.failed.add("DLMM");
          }
        }
      }
    };
    const workers = Math.min(COUNT_CONCURRENCY, Math.max(1, q.dlmmQueue.length));
    await Promise.all(Array.from({ length: workers }, worker));
    if (retry.length) q.dlmmQueue.unshift(...retry);
    return requests;
  }

  const size = Math.max(1, Math.min(batchSize(q, need), budget));
  const batch = [];
  let requests = 0;
  while (q.dlmmQueue.length && requests < size) {
    const meta = q.dlmmQueue.shift();
    if (q.closedFetched.has(meta.pool)) continue;
    batch.push(meta);
    if (!closedPoolKept(q, meta)) requests++;
  }
  batch.forEach((meta) => q.closedFetched.add(meta.pool));
  const retry = [];
  await Promise.all(batch.map(async (meta) => {
    try {
      await fetchDlmmPool(q, meta, "closed");
    } catch {
      // Back to the front of the queue (it is among the newest left), unless its tries are used up
      if (again(q, `closed|${meta.pool}`, DLMM_API)) {
        q.closedFetched.delete(meta.pool);
        retry.push(meta);
      } else {
        q.failed.add("DLMM");
      }
    }
  }));
  q.dlmmQueue.unshift(...retry);
  return requests;
}

// Every open DAMM v2 position (of one pool, when `pool` is given), following next_cursor up to the
// scan cap like the closed list
async function fetchDammOpen(q, pool = null) {
  let cursor = null;
  for (let n = 0; n < walletConfig.scanPages; n++) {
    let url = `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=${DAMM_PAGE_SIZE}`;
    if (pool) url += `&pool=${pool}`;
    else if (q.filter.tokenIsAddress) url += `&token_mint=${q.filter.token}`;
    if (cursor) url += `&next_cursor=${encodeURIComponent(cursor)}`;
    const data = await get(q, url);
    const rows = Array.isArray(data.data) ? data.data : [];
    rows.forEach((row) => add(q, dammLpPosition(row, false)));
    cursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
    if (!cursor || !rows.length) return;
  }
  q.scanCapped = true;
}

// DAMM v2 closed_positions without start_time picks its own range: ask for the same span as DLMM
const dammClosedStart = (q) => q.filter.from ?? q.startedAt - MAX_DAYS * DAY;

async function fetchDammClosed(q) {
  if (q.dammPages >= listPages(q)) {
    q.dammDone = true;
    q.dammCapped = true;
    return 1;
  }
  const page = ++q.dammPages;
  let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${DAMM_PAGE_SIZE}&start_time=${dammClosedStart(q)}`;
  if (q.poolOnly) url += `&pool=${q.filter.token}`;
  if (q.dammCursor) url += `&next_cursor=${encodeURIComponent(q.dammCursor)}`;
  try {
    const data = await get(q, url);
    const rows = Array.isArray(data.data) ? data.data : [];
    const list = rows.map((row) => dammLpPosition(row, true));
    list.forEach((p) => add(q, p));
    q.dammCursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
    if (!q.dammCursor || !list.length) q.dammDone = true;
    else q.dammBound = Math.min(...list.map(lpSortKey));
  } catch {
    q.dammPages--;
    if (!again(q, `damm|${page}`, DAMM_API)) {
      q.failed.add("DAMM v2");
      q.dammDone = true;
    }
  }
  return 1;
}

// Every open DLMM pool, all its pages: page 1 tells how many there are, the rest come at once
async function fetchDlmmOpenPools(q) {
  const f = q.filter;
  const mintParam = f.tokenIsAddress && !q.poolOnly ? `&token_mint=${f.token}` : "";
  const url = (page) => `${DLMM_API}/portfolio/open?user=${q.wallet}&page=${page}&page_size=${POOL_LIST_SIZE}${mintParam}`;
  const firstP = get(q, url(1));
  firstP.catch(() => {}); // awaited below: no unhandled rejection while the early asks start
  // Unfiltered: the pools open last time are asked for alongside the list (their answers wait in the cache)
  const unfilteredList = !f.token;
  const { asked: early, pending } = unfilteredList ? await prefetchOpenPools(q) : { asked: new Set(), pending: new Set() };
  const first = await firstP;
  const lists = [first];
  const totalPages = Math.ceil((num(first.totalCount) || 0) / (num(first.pageSize) || POOL_LIST_SIZE));
  const pages = Math.min(OPEN_POOL_PAGES, totalPages);
  // More pages than are read (or more, with no usable total): the open positions are incomplete
  if (first.hasNext === true && (totalPages > OPEN_POOL_PAGES || pages <= 1)) q.scanCapped = true;
  let listComplete = !q.scanCapped;
  if (first.hasNext === true && pages > 1) {
    const rest = await Promise.allSettled(Array.from({ length: pages - 1 }, (_, i) => get(q, url(i + 2))));
    for (const a of rest) {
      if (a.status === "fulfilled") lists.push(a.value);
      else {
        q.failed.add("DLMM");
        listComplete = false;
      }
    }
  }
  const allMetas = lists.flatMap((d) => (Array.isArray(d.pools) ? d.pools : [])).map(dlmmPoolMeta).filter((meta) => isPublicKey(meta.pool));
  if (unfilteredList && listComplete) rememberOpenPools(q.wallet, allMetas.map((meta) => meta.pool));
  const metas = allMetas.filter((meta) => poolMatches(baseTokenOf(meta.x, meta.y), meta.pool, f))
    // The pools already asked for first: a worker waiting on one sends nothing new, so at most
    // openConcurrency requests are on their way at once
    .sort((a, b) => Number(early.has(b.pool)) - Number(early.has(a.pool)));
  let done = 0;
  q.onProgress?.({ done, total: metas.length });
  // An early ask for a pool the list no longer names has no worker waiting on it: it keeps its slot
  const listed = new Set(metas.map((meta) => meta.pool));
  const orphans = [...pending].filter((pool) => !listed.has(pool)).length;
  await mapLimit(metas, Math.max(1, walletConfig.openConcurrency - orphans), async (meta) => {
    await attempt(q, "DLMM", () => fetchDlmmPool(q, meta, "open"));
    q.onProgress?.({ done: ++done, total: metas.length });
  });
}

// Asks for the open positions of the pools `q.wallet` had open last time, without waiting for the
// pool list. They share the host's openConcurrency slots with the list's pages (up to OPEN_POOL_PAGES
// at once). Only fills the answer cache: fetchDlmmPool reads the answers of the pools the list names,
// so a pool closed since contributes nothing. Resolves the pools asked for and those still on their way.
async function prefetchOpenPools(q) {
  const room = Math.max(0, walletConfig.openConcurrency - OPEN_POOL_PAGES);
  const pools = (await recallOpenPools(q.wallet)).slice(0, room);
  const pending = new Set(pools);
  for (const pool of pools) {
    const meta = { pool };
    // A failure is asked again on the list's turn
    get(q, dlmmPoolUrl(q, meta, "open", 1)).catch(() => {}).finally(() => pending.delete(pool));
  }
  return { asked: new Set(pools), pending };
}

// A search for an address: is it a pool this wallet used? Then only that pool is read.
async function checkPoolAddress(q) {
  const pool = q.filter.token;
  /** @type {{ pool: string, x: any, y: any, binStep: number | null, baseFeePct: number | null, lastClosedAt: number | null }} */
  const meta = { pool, x: tokenOf("", "?"), y: tokenOf("", "?"), binStep: null, baseFeePct: null, lastClosedAt: null };
  // DAMM v2 has no "any status" list: a pool where every position is closed shows only in the closed one
  const [dlmm, dammOpen, dammClosed] = await Promise.all([
    get(q, `${DLMM_API}/positions/${pool}/pnl?user=${q.wallet}&status=all&page_size=1`).catch(() => null),
    get(q, `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=1&pool=${pool}`).catch(() => null),
    get(q, `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=1&start_time=${dammClosedStart(q)}&pool=${pool}`).catch(() => null),
  ]);
  const rowsOf = (answer, key) => (Array.isArray(answer?.[key]) ? answer[key].length : 0);
  const dlmmRows = rowsOf(dlmm, "positions");
  const dammRows = rowsOf(dammOpen, "data") + rowsOf(dammClosed, "data");
  if (!dlmmRows && !dammRows) return false;
  q.poolOnly = true;
  if (dlmmRows) {
    // Its tokens and config: the pool list item would be best, but the open list (by mint) and the
    // position rows don't carry them; the pool itself does
    const info = await get(q, `${DLMM_API}/pools/${pool}`).catch(() => null);
    if (info) {
      meta.x = tokenOf(info.token_x?.address, info.token_x?.symbol);
      meta.y = tokenOf(info.token_y?.address, info.token_y?.symbol);
      meta.binStep = num(info.pool_config?.bin_step);
      meta.baseFeePct = num(info.pool_config?.base_fee_pct);
    }
    const statuses = q.filter.status === "all" ? ["open", "closed"] : [q.filter.status];
    await Promise.all(statuses.map((status) => attempt(q, "DLMM", () => fetchDlmmPool(q, meta, status))));
  }
  q.dlmmListDone = true;
  if (dammRows) {
    if (wants(q, "open")) await attempt(q, "DAMM v2", () => fetchDammOpen(q, pool));
    if (wants(q, "closed")) await fetchDammClosed(q);
    else q.dammDone = true;
  } else {
    q.dammDone = true;
  }
  return true;
}

// Open positions first (every one is needed for the newest-first order), plus the first page of
// each closed list
export async function firstRound(q) {
  const f = q.filter;
  if (f.tokenIsAddress && await checkPoolAddress(q)) return;
  const jobs = [];
  if (wants(q, "open")) {
    jobs.push(attempt(q, "DLMM", () => fetchDlmmOpenPools(q)));
    jobs.push(attempt(q, "DAMM v2", () => fetchDammOpen(q)));
  }
  if (wants(q, "closed")) {
    jobs.push(fetchDammClosed(q));
    jobs.push(attempt(q, "DLMM", () => fetchDlmmPoolList(q), () => { q.dlmmListDone = true; }));
  } else {
    q.dammDone = true;
    q.dlmmListDone = true;
  }
  await Promise.all(jobs);
}

// The streams that may still hold positions, each with the newest sort key it can still yield
export function pending(q) {
  const list = [];
  if (!q.dammDone) list.push({ bound: q.dammBound, host: DAMM_API, run: () => fetchDammClosed(q) });
  for (const [key, more] of q.dlmmMore) {
    list.push({
      bound: more.bound,
      host: DLMM_API,
      run: async () => {
        q.dlmmMore.delete(key);
        try {
          await fetchDlmmPool(q, more.meta, more.status, more.page);
        } catch {
          if (again(q, `more|${key}|${more.page}`, DLMM_API)) q.dlmmMore.set(key, more);
          else q.failed.add("DLMM");
        }
        return 1;
      },
    });
  }
  if (q.dlmmQueue.length) {
    list.push({
      bound: q.dlmmQueue[0].lastClosedAt ?? Infinity,
      host: DLMM_API,
      run: (opts) => fetchQueuedPools(q, opts?.budget, opts),
    });
  } else if (!q.dlmmListDone) {
    list.push({
      bound: q.dlmmListBound,
      host: DLMM_API,
      run: async () => {
        let n = 1;
        await attempt(q, "DLMM", async () => { n = await fetchDlmmPoolList(q); }, () => { q.dlmmListDone = true; });
        return n;
      },
    });
  }
  return list;
}

// The newest sort key a position not loaded yet can have; -Infinity when everything is loaded.
// Only closed positions are still unloaded, and one that closed before `from` can't match.
export function frontier(q) {
  // A position newer than `to` doesn't match, so the newest one that still can is at most `to`
  const top = Math.min(Math.max(-Infinity, ...pending(q).map((s) => s.bound)), q.filter.to ?? Infinity);
  return q.filter.from != null && top < q.filter.from ? -Infinity : top;
}

// ms to wait before asking the host: paused after a 429, or (reserve > 0) fewer than `reserve`
// requests left in its rate-limit window
export function hostWait(url, reserve) {
  const paused = pausedMs(url);
  if (paused > 0) return paused;
  const room = reserve > 0 ? rateRoom(url) : null;
  return room && room.remaining <= reserve ? room.resetMs + 250 : 0;
}
