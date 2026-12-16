// Wallet LP API streams, caches, retry/rate-limit budgeting & merge frontier
import { DLMM_API, DLMM_PRO_API, DAMM_API, toFiniteNumber as num } from "../../shared/protocol.js";
import { baseTokenOf } from "../../shared/pools.js";
import { isPublicKey } from "../../shared/solana.js";
import { TIMEOUTS, fetchJson, pausedMs, rateRoom, mapLimit } from "../http.js";
import { createCache } from "../cache.js";
import {
  POOL_LIST_SIZE, POOL_ROWS_SIZE, PRO_LIST_SIZE, DAMM_PAGE_SIZE, OPEN_POOL_PAGES,
  CONCURRENCY, FIRST_BATCH_MAX, COUNT_CONCURRENCY, COUNT_LIST_PAGES, FEE_LIST_SIZE, MAX_TRIES, DAY, MAX_DAYS,
  walletConfig, nowSec, int, tokenOf, isEmptyLp, poolMatches, lpMatchesFilter,
} from "./request.js";
import { dlmmPoolMeta, dlmmLpPosition, dlmmProPoolMeta, dlmmProLpPosition, dammLpPosition } from "./mappers.js";
import { recallOpenPools, rememberOpenPools } from "./open-pools.js";

const answers = createCache({ ttl: 60000, max: 300 });
const closedPools = createCache({ ttl: 30 * 60 * 1000, max: 5000 });
const proPools = createCache({ ttl: (v) => (v ? 30 * 60 * 1000 : 0), max: 2000 });

export const fetchAnswer = async (url) => {
  const json = await fetchJson(url, { timeout: TIMEOUTS.walletLp });
  if (json == null || typeof json !== "object") throw new Error("No answer");
  return json;
};
export const get = (q, url) => answers.load(`${q.gen}|${url}`, () => fetchAnswer(url));

const fetchProPoolInfo = (pool) =>
  proPools.load(pool, () => fetchAnswer(`${DLMM_PRO_API}/pools/${encodeURIComponent(pool)}`).catch(() => null));

const closedPoolKey = (meta, url) => (meta.lastClosedAt == null ? null : `${meta.lastClosedAt}|${url}`);
const dlmmPoolUrl = (q, meta, status, page) =>
  `${DLMM_API}/positions/${encodeURIComponent(meta.pool)}/pnl?user=${q.wallet}&status=${status}&page=${page}&page_size=${POOL_ROWS_SIZE}`;
const proPoolUrl = (q, meta, status, page) =>
  `${DLMM_PRO_API}/wallets/${q.wallet}/positions/pools/${encodeURIComponent(meta.pool)}?status=${status}&page=${page}&page_size=${POOL_ROWS_SIZE}`;
const closedPoolKept = (q, meta, urlFor = dlmmPoolUrl) => {
  const key = closedPoolKey(meta, urlFor(q, meta, "closed", 1));
  return key != null && closedPools.has(key);
};

async function attempt(q, source, fn, onFail) {
  try { await fn(); } catch { q.failed.add(source); onFail?.(); }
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

function again(q, key, url) {
  if (pausedMs(url) > 0) return true;
  const tries = (q.tries.get(key) || 0) + 1;
  q.tries.set(key, tries);
  return tries < MAX_TRIES;
}

const listPages = (q) => (q.uncapped ? COUNT_LIST_PAGES : walletConfig.scanPages);

export function uncap(q) {
  if (q.uncapped) return;
  q.uncapped = true;
  if (q.dlmmListCapped || !q.dlmmListDone) {
    Object.assign(q, { dlmmListCapped: false, dlmmListDone: false, dlmmListPage: 0, dlmmListSize: FEE_LIST_SIZE, dlmmListBound: Infinity });
  }
  if (q.proListCapped || !q.proListDone) {
    Object.assign(q, { proListCapped: false, proListDone: false, proListPage: 0, proListBound: Infinity });
  }
  if (q.dammCapped) Object.assign(q, { dammCapped: false, dammDone: false });
}

function closedBound(list, fallback) {
  let min = Infinity;
  for (const p of list) {
    if (p.closedAt != null && p.closedAt > 0 && p.closedAt < min) min = p.closedAt;
  }
  return min < Infinity ? min : fallback;
}

async function fetchDlmmPool(q, meta, status, page = 1) {
  const url = dlmmPoolUrl(q, meta, status, page), kept = status === "closed" ? closedPoolKey(meta, url) : null;
  const data = await (kept ? closedPools.load(kept, () => fetchAnswer(url)) : get(q, url));
  const list = (Array.isArray(data.positions) ? data.positions : []).map((row) => dlmmLpPosition(row, meta));
  list.forEach((p) => add(q, p));
  const key = `${status}|${meta.pool}`;
  if (data.hasNext === true && list.length) {
    const prevBound = q.dlmmMore.get(key)?.bound ?? meta.lastClosedAt ?? Infinity;
    q.dlmmMore.set(key, { meta, status, page: page + 1, bound: status === "open" ? Infinity : closedBound(list, prevBound) });
  } else q.dlmmMore.delete(key);
  return list.length;
}

async function fetchDlmmProPool(q, meta, status, page = 1) {
  const url = proPoolUrl(q, meta, status, page), kept = status === "closed" ? closedPoolKey(meta, url) : null;
  const data = await (kept ? closedPools.load(kept, () => fetchAnswer(url)) : get(q, url));
  const list = (Array.isArray(data.data) ? data.data : []).map((row) => dlmmProLpPosition(row, meta));
  list.forEach((p) => add(q, p));
  const key = `${status}|${meta.pool}`;
  const curPage = num(data.current_page) ?? page, totalPages = num(data.pages) ?? 1;
  if (curPage < totalPages && list.length) {
    const prevBound = q.proMore.get(key)?.bound ?? meta.lastClosedAt ?? Infinity;
    q.proMore.set(key, { meta, status, page: page + 1, bound: status === "open" ? Infinity : closedBound(list, prevBound) });
  } else q.proMore.delete(key);
  return list.length;
}

async function hydrateProMetas(items, concurrency = CONCURRENCY) {
  const infos = new Array(items.length);
  await mapLimit(items.map((item, idx) => ({ item, idx })), concurrency, async ({ item, idx }) => {
    const pool = item?.pool_address;
    infos[idx] = isPublicKey(pool) ? await fetchProPoolInfo(pool) : null;
  });
  return items.map((item, idx) => dlmmProPoolMeta(item, infos[idx])).filter((m) => isPublicKey(m.pool));
}

function maybeProPoolMatch(item, f) {
  if (!isPublicKey(item?.pool_address)) return false;
  if (!f.tokenIsAddress) return true;
  if (item.pool_address === f.token) return true;
  const tx = item.token_x || "", ty = item.token_y || "";
  if (!tx || !ty) return true;
  return tx === f.token || ty === f.token;
}

async function takeProPoolList(q, items) {
  const cutoff = Math.max(q.filter.from ?? 0, q.startedAt - MAX_DAYS * DAY);
  const candidates = [];
  for (const item of items) {
    const lastAt = int(item?.last_activity_at);
    if (lastAt != null) q.proListBound = Math.min(q.proListBound, lastAt);
    const pool = item?.pool_address;
    if (!isPublicKey(pool) || q.proClosedFetched.has(pool) || q.proQueued.has(pool)) continue;
    if (lastAt != null && lastAt < cutoff) continue;
    if (!maybeProPoolMatch(item, q.filter)) continue;
    candidates.push(item);
  }
  if (!candidates.length) return;
  const metas = await hydrateProMetas(candidates, q.uncapped ? COUNT_CONCURRENCY : CONCURRENCY);
  let added = false;
  for (const meta of metas) {
    if (q.proClosedFetched.has(meta.pool) || q.proQueued.has(meta.pool)) continue;
    if (!poolMatches(baseTokenOf(meta.x, meta.y), meta.pool, q.filter)) continue;
    q.proQueued.add(meta.pool);
    q.proQueue.push(meta);
    added = true;
  }
  if (added) q.proQueue.sort(compareQueueDesc);
}

async function fetchDlmmProPoolList(q) {
  if (q.proListPage >= listPages(q)) { q.proListDone = true; q.proListCapped = true; return 1; }
  const pageSize = q.uncapped ? PRO_LIST_SIZE : POOL_LIST_SIZE;
  const url = (page) => `${DLMM_PRO_API}/wallets/${q.wallet}/positions/pools?status=closed&page=${page}&page_size=${pageSize}`;
  const first = ++q.proListPage;
  let data;
  try { data = await get(q, url(first)); }
  catch (err) {
    q.proListPage--;
    if (again(q, `prolist|${pageSize}|${first}`, DLMM_PRO_API)) return 1;
    throw err;
  }
  if (first === 1) q.proListTotal = num(data.total);
  const items = Array.isArray(data.data) ? data.data : [];
  await takeProPoolList(q, items);
  const curPage = num(data.current_page) ?? first, totalPages = num(data.pages) ?? 1;
  const cutoff = Math.max(q.filter.from ?? 0, q.startedAt - MAX_DAYS * DAY);
  if (curPage >= totalPages || !items.length || q.proListBound < cutoff) { q.proListDone = true; return 1; }
  if (!q.filter.token || first !== 1) return 1;
  const last = Math.min(totalPages, listPages(q)), rest = Array.from({ length: last - 1 }, (_, i) => i + 2);
  const results = new Array(rest.length);
  await mapLimit(rest.map((page, idx) => ({ page, idx })), q.uncapped ? COUNT_CONCURRENCY : CONCURRENCY, async ({ page, idx }) => {
    try { results[idx] = { ok: true, value: await get(q, url(page)) }; }
    catch { results[idx] = { ok: false, value: null }; }
  });
  for (const a of results) {
    if (a.ok) await takeProPoolList(q, Array.isArray(a.value?.data) ? a.value.data : []);
    else q.failed.add("DLMM Pro");
  }
  q.proListPage = last;
  q.proListDone = true;
  if (totalPages > last) q.proListCapped = true;
  return 1 + rest.length;
}

function takePoolList(q, items) {
  let added = false;
  for (const item of items) {
    const meta = dlmmPoolMeta(item);
    if (meta.lastClosedAt != null) q.dlmmListBound = meta.lastClosedAt;
    if (!isPublicKey(meta.pool) || q.closedFetched.has(meta.pool) || q.dlmmQueued.has(meta.pool)) continue;
    if (!poolMatches(baseTokenOf(meta.x, meta.y), meta.pool, q.filter)) continue;
    q.dlmmQueued.add(meta.pool);
    q.dlmmQueue.push(meta);
    added = true;
  }
  if (added) q.dlmmQueue.sort(compareQueueDesc);
}

async function fetchDlmmPoolList(q) {
  if (q.dlmmListPage >= listPages(q)) { q.dlmmListDone = true; q.dlmmListCapped = true; return 1; }
  const pageSize = q.dlmmListSize || POOL_LIST_SIZE;
  const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${pageSize}&days_back=${daysBack(q.filter, q.startedAt)}`;
  const first = ++q.dlmmListPage;
  let data;
  try { data = await get(q, url(first)); }
  catch (err) {
    q.dlmmListPage--;
    if (again(q, `list|${pageSize}|${first}`, DLMM_API)) return 1;
    throw err;
  }
  if (first === 1) { q.dlmmListTotal = num(data.totalCount); q.dlmmListPositions = num(data.totalPositions); }
  const items = Array.isArray(data.pools) ? data.pools : [];
  takePoolList(q, items);
  if (data.hasNext !== true || !items.length) { q.dlmmListDone = true; return 1; }
  if (!q.filter.token || first !== 1) return 1;
  const pages = Math.ceil((num(data.totalCount) || 0) / (num(data.pageSize) || pageSize));
  if (pages <= 1) return 1;
  const last = Math.min(pages, listPages(q)), rest = Array.from({ length: last - 1 }, (_, i) => i + 2);
  const results = new Array(rest.length);
  await mapLimit(rest.map((page, idx) => ({ page, idx })), q.uncapped ? COUNT_CONCURRENCY : CONCURRENCY, async ({ page, idx }) => {
    try { results[idx] = { ok: true, value: await get(q, url(page)) }; }
    catch { results[idx] = { ok: false, value: null }; }
  });
  for (const a of results) {
    if (a.ok) takePoolList(q, Array.isArray(a.value?.pools) ? a.value.pools : []);
    else q.failed.add("DLMM");
  }
  q.dlmmListPage = last;
  q.dlmmListDone = true;
  if (pages > last) q.dlmmListCapped = true;
  return 1 + rest.length;
}

function batchSize(q, need) {
  const perPool = q.dlmmListPositions && q.dlmmListTotal ? q.dlmmListPositions / q.dlmmListTotal : 0;
  return !need || !(perPool > 0) ? CONCURRENCY : Math.min(FIRST_BATCH_MAX, Math.max(CONCURRENCY, Math.ceil((1.5 * need) / perPool)));
}

const compareQueueDesc = (a, b) => {
  const ka = a.lastClosedAt ?? Infinity, kb = b.lastClosedAt ?? Infinity;
  return kb === ka ? 0 : kb > ka ? 1 : -1;
};

async function fetchQueuedPoolBatch(q, { queue, fetched, host, urlFor, runPool, label, retryKey, budget = Infinity, reserve = 0, until = Infinity, need = 0, perPoolEst = 0 }) {
  const retry = [];
  if (q.uncapped) {
    let requests = 0;
    const takeNext = () => {
      while (queue.length) {
        const meta = queue[0];
        if (fetched.has(meta.pool)) { queue.shift(); continue; }
        if (!closedPoolKept(q, meta, urlFor)) {
          if (requests >= budget || Date.now() > until) return null;
          const wait = hostWait(host, reserve);
          if (wait > 0) { q.waitMs = Math.max(q.waitMs, wait); return null; }
          requests++;
        }
        queue.shift();
        fetched.add(meta.pool);
        return meta;
      }
      return null;
    };
    const workers = Math.min(COUNT_CONCURRENCY, Math.max(1, queue.length));
    await Promise.all(Array.from({ length: workers }, async () => {
      for (let meta = takeNext(); meta; meta = takeNext()) await runQueuedPool(q, meta, retry, { fetched, host, runPool, label, retryKey });
    }));
    requeuePools(queue, retry);
    return requests;
  }

  const size = Math.max(1, Math.min(!need || !(perPoolEst > 0) ? CONCURRENCY : Math.min(FIRST_BATCH_MAX, Math.max(CONCURRENCY, Math.ceil((1.5 * need) / perPoolEst))), budget)), batch = [];
  let requests = 0;
  while (queue.length && requests < size) {
    const meta = queue.shift();
    if (fetched.has(meta.pool)) continue;
    batch.push(meta);
    if (!closedPoolKept(q, meta, urlFor)) requests++;
  }
  batch.forEach((meta) => fetched.add(meta.pool));
  await Promise.all(batch.map((meta) => runQueuedPool(q, meta, retry, { fetched, host, runPool, label, retryKey })));
  requeuePools(queue, retry);
  return requests;
}

async function runQueuedPool(q, meta, retry, { fetched, host, runPool, label, retryKey }) {
  try { await runPool(q, meta); }
  catch {
    if (again(q, `${retryKey}|${meta.pool}`, host)) { fetched.delete(meta.pool); retry.push(meta); }
    else q.failed.add(label);
  }
}

function requeuePools(queue, retry) {
  if (!retry.length) return;
  retry.sort(compareQueueDesc);
  queue.unshift(...retry);
  queue.sort(compareQueueDesc);
}

const fetchQueuedPools = (q, budget = Infinity, { reserve = 0, until = Infinity, need = 0 } = {}) =>
  fetchQueuedPoolBatch(q, {
    queue: q.dlmmQueue, fetched: q.closedFetched, host: DLMM_API, urlFor: dlmmPoolUrl,
    runPool: (qq, meta) => fetchDlmmPool(qq, meta, "closed"), label: "DLMM", retryKey: "closed",
    budget, reserve, until, need, perPoolEst: q.dlmmListPositions && q.dlmmListTotal ? q.dlmmListPositions / q.dlmmListTotal : 0,
  });

const fetchProQueuedPools = (q, budget = Infinity, { reserve = 0, until = Infinity, need = 0 } = {}) =>
  fetchQueuedPoolBatch(q, {
    queue: q.proQueue, fetched: q.proClosedFetched, host: DLMM_PRO_API, urlFor: proPoolUrl,
    runPool: (qq, meta) => fetchDlmmProPool(qq, meta, "closed"), label: "DLMM Pro", retryKey: "proclosed",
    budget, reserve, until, need,
  });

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

const dammClosedStart = (q) => q.filter.from ?? q.startedAt - MAX_DAYS * DAY;

async function fetchDammClosed(q) {
  if (q.dammPages >= listPages(q)) { q.dammDone = true; q.dammCapped = true; return 1; }
  const page = ++q.dammPages;
  let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${DAMM_PAGE_SIZE}&start_time=${dammClosedStart(q)}`;
  if (q.poolOnly) url += `&pool=${q.filter.token}`;
  if (q.dammCursor) url += `&next_cursor=${encodeURIComponent(q.dammCursor)}`;
  try {
    const data = await get(q, url);
    const list = (Array.isArray(data.data) ? data.data : []).map((row) => dammLpPosition(row, true));
    list.forEach((p) => add(q, p));
    q.dammCursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
    if (!q.dammCursor || !list.length) q.dammDone = true;
    else q.dammBound = closedBound(list, q.dammBound);
  } catch {
    q.dammPages--;
    if (!again(q, `damm|${page}`, DAMM_API)) { q.failed.add("DAMM v2"); q.dammDone = true; }
  }
  return 1;
}

async function fetchDlmmOpenPools(q) {
  const f = q.filter, mintParam = f.tokenIsAddress && !q.poolOnly ? `&token_mint=${f.token}` : "";
  const url = (page) => `${DLMM_API}/portfolio/open?user=${q.wallet}&page=${page}&page_size=${POOL_LIST_SIZE}${mintParam}`;
  const firstP = get(q, url(1));
  firstP.catch(() => {});
  const unfilteredList = !f.token;
  const { asked: early, pending } = unfilteredList ? await prefetchOpenPools(q) : { asked: new Set(), pending: new Set() };
  const first = await firstP, lists = [first];
  const totalPages = Math.ceil((num(first.totalCount) || 0) / (num(first.pageSize) || POOL_LIST_SIZE));
  const pages = Math.min(OPEN_POOL_PAGES, totalPages);
  if (first.hasNext === true && (totalPages > OPEN_POOL_PAGES || pages <= 1)) q.scanCapped = true;
  let listComplete = !q.scanCapped;
  if (first.hasNext === true && pages > 1) {
    const rest = await Promise.allSettled(Array.from({ length: pages - 1 }, (_, i) => get(q, url(i + 2))));
    for (const a of rest) {
      if (a.status === "fulfilled") lists.push(a.value);
      else { q.failed.add("DLMM"); listComplete = false; }
    }
  }
  const allMetas = lists.flatMap((d) => (Array.isArray(d.pools) ? d.pools : [])).map(dlmmPoolMeta).filter((m) => isPublicKey(m.pool));
  if (unfilteredList && listComplete) rememberOpenPools(q.wallet, allMetas.map((m) => m.pool));
  const metas = allMetas.filter((m) => poolMatches(baseTokenOf(m.x, m.y), m.pool, f))
    .sort((a, b) => Number(early.has(b.pool)) - Number(early.has(a.pool)));
  let done = 0;
  q.onProgress?.({ done, total: metas.length });
  const listed = new Set(metas.map((m) => m.pool));
  const orphans = [...pending].filter((pool) => !listed.has(pool)).length;
  await mapLimit(metas, Math.max(1, walletConfig.openConcurrency - orphans), async (meta) => {
    await attempt(q, "DLMM", () => fetchDlmmPool(q, meta, "open"));
    q.onProgress?.({ done: ++done, total: metas.length });
  });
}

async function prefetchOpenPools(q) {
  const pools = (await recallOpenPools(q.wallet)).slice(0, Math.max(0, walletConfig.openConcurrency - OPEN_POOL_PAGES));
  const pending = new Set(pools);
  for (const pool of pools) {
    get(q, dlmmPoolUrl(q, { pool }, "open", 1)).catch(() => {}).finally(() => pending.delete(pool));
  }
  return { asked: new Set(pools), pending };
}

async function fetchDlmmProOpenPools(q) {
  const url = (page) => `${DLMM_PRO_API}/wallets/${q.wallet}/positions/pools?status=open&page=${page}&page_size=${POOL_LIST_SIZE}`;
  const first = await get(q, url(1));
  const lists = [first];
  const totalPages = num(first.pages) ?? 1, pages = Math.min(OPEN_POOL_PAGES, totalPages);
  if (totalPages > OPEN_POOL_PAGES) q.scanCapped = true;
  if (pages > 1) {
    const rest = await Promise.allSettled(Array.from({ length: pages - 1 }, (_, i) => get(q, url(i + 2))));
    for (const a of rest) {
      if (a.status === "fulfilled") lists.push(a.value);
      else q.failed.add("DLMM Pro");
    }
  }
  const items = lists.flatMap((d) => (Array.isArray(d.data) ? d.data : [])).filter((it) => maybeProPoolMatch(it, q.filter));
  if (!items.length) return;
  const metas = (await hydrateProMetas(items, CONCURRENCY)).filter((m) => poolMatches(baseTokenOf(m.x, m.y), m.pool, q.filter));
  if (!metas.length) return;
  await mapLimit(metas, walletConfig.openConcurrency, async (meta) => {
    await attempt(q, "DLMM Pro", () => fetchDlmmProPool(q, meta, "open"));
  });
}

async function checkPoolAddress(q) {
  const pool = q.filter.token;
  /** @type {{ pool: string, x: any, y: any, binStep: number | null, baseFeePct: number | null, lastClosedAt: number | null }} */
  const meta = { pool, x: tokenOf("", "?"), y: tokenOf("", "?"), binStep: null, baseFeePct: null, lastClosedAt: null };
  const [dlmm, pro, dammOpen, dammClosed] = await Promise.all([
    get(q, `${DLMM_API}/positions/${pool}/pnl?user=${q.wallet}&status=all&page_size=1`).catch(() => null),
    get(q, `${DLMM_PRO_API}/wallets/${q.wallet}/positions/pools/${pool}?page=1&page_size=1`).catch(() => null),
    get(q, `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=1&pool=${pool}`).catch(() => null),
    get(q, `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=1&start_time=${dammClosedStart(q)}&pool=${pool}`).catch(() => null),
  ]);
  const rowsOf = (a, k) => (Array.isArray(a?.[k]) ? a[k].length : 0);
  const dlmmRows = rowsOf(dlmm, "positions"), proRows = rowsOf(pro, "data"), dammRows = rowsOf(dammOpen, "data") + rowsOf(dammClosed, "data");
  if (!dlmmRows && !proRows && !dammRows) return false;
  q.poolOnly = true;
  if (dlmmRows) {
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
  if (proRows) {
    const info = await fetchProPoolInfo(pool);
    const proMeta = dlmmProPoolMeta({ pool_address: pool }, info);
    const statuses = q.filter.status === "all" ? ["open", "closed"] : [q.filter.status];
    await Promise.all(statuses.map((status) => attempt(q, "DLMM Pro", () => fetchDlmmProPool(q, proMeta, status))));
  }
  q.proListDone = true;
  if (dammRows) {
    if (wants(q, "open")) await attempt(q, "DAMM v2", () => fetchDammOpen(q, pool));
    if (wants(q, "closed")) await fetchDammClosed(q);
    else q.dammDone = true;
  } else q.dammDone = true;
  return true;
}

export async function firstRound(q) {
  if (q.filter.tokenIsAddress && await checkPoolAddress(q)) return;
  const jobs = [];
  if (wants(q, "open")) {
    jobs.push(
      attempt(q, "DLMM", () => fetchDlmmOpenPools(q)),
      attempt(q, "DLMM Pro", () => fetchDlmmProOpenPools(q)),
      attempt(q, "DAMM v2", () => fetchDammOpen(q)),
    );
  }
  if (wants(q, "closed")) {
    jobs.push(
      fetchDammClosed(q),
      attempt(q, "DLMM", () => fetchDlmmPoolList(q), () => { q.dlmmListDone = true; }),
      attempt(q, "DLMM Pro", () => fetchDlmmProPoolList(q), () => { q.proListDone = true; }),
    );
  } else { q.dammDone = true; q.dlmmListDone = true; q.proListDone = true; }
  await Promise.all(jobs);
}

export function pending(q) {
  const list = [];
  if (!q.dammDone) list.push({ bound: q.dammBound, host: DAMM_API, run: () => fetchDammClosed(q) });
  for (const [key, more] of q.dlmmMore) {
    list.push({
      bound: more.bound, host: DLMM_API,
      run: async () => {
        q.dlmmMore.delete(key);
        try { await fetchDlmmPool(q, more.meta, more.status, more.page); }
        catch {
          if (again(q, `more|${key}|${more.page}`, DLMM_API)) q.dlmmMore.set(key, more);
          else q.failed.add("DLMM");
        }
        return 1;
      },
    });
  }
  for (const [key, more] of q.proMore) {
    list.push({
      bound: more.bound, host: DLMM_PRO_API,
      run: async () => {
        q.proMore.delete(key);
        try { await fetchDlmmProPool(q, more.meta, more.status, more.page); }
        catch {
          if (again(q, `promore|${key}|${more.page}`, DLMM_PRO_API)) q.proMore.set(key, more);
          else q.failed.add("DLMM Pro");
        }
        return 1;
      },
    });
  }
  if (q.dlmmQueue.length) {
    list.push({ bound: q.dlmmQueue[0].lastClosedAt ?? Infinity, host: DLMM_API, run: (opts) => fetchQueuedPools(q, opts?.budget, opts) });
  }
  if (q.proQueue.length) {
    list.push({ bound: q.proQueue[0].lastClosedAt ?? Infinity, host: DLMM_PRO_API, run: (opts) => fetchProQueuedPools(q, opts?.budget, opts) });
  }
  if (!q.dlmmListDone) {
    list.push({
      bound: q.dlmmListBound, host: DLMM_API,
      run: async () => {
        let n = 1;
        await attempt(q, "DLMM", async () => { n = await fetchDlmmPoolList(q); }, () => { q.dlmmListDone = true; });
        return n;
      },
    });
  }
  if (!q.proListDone) {
    list.push({
      bound: q.proListBound, host: DLMM_PRO_API,
      run: async () => {
        let n = 1;
        await attempt(q, "DLMM Pro", async () => { n = await fetchDlmmProPoolList(q); }, () => { q.proListDone = true; });
        return n;
      },
    });
  }
  return list;
}

export function frontier(q) {
  const top = Math.min(Math.max(-Infinity, ...pending(q).map((s) => s.bound)), q.filter.to ?? Infinity);
  return q.filter.from != null && top < q.filter.from ? -Infinity : top;
}

export function hostWait(url, reserve) {
  const paused = pausedMs(url);
  if (paused > 0) return paused;
  const room = reserve > 0 ? rateRoom(url) : null;
  return room && room.remaining <= reserve ? room.resetMs + 250 : 0;
}
