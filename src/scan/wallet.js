// Wallet LP view controller: paginated fetches, strategy & bin hydration, summary counting
import { ask, MSG, WALLET_LP_REPLY_TIMEOUT_MS, DAY_SEC, deepEqual, sleep } from "../shared/protocol.js";
import { validBinRange } from "../shared/pools.js";
import { state, newWalletView } from "../state.js";
import { setStatus } from "../widget/controls.js";
import { renderWalletView, paintWalletProgress, paintWalletSummary, paintWalletView, clearWalletFrameTimers } from "../cards/wallet.js";
import { joinList } from "../cards/wallet/format.js";

const WALLET_RANGE_SECONDS = Object.freeze({ "24h": DAY_SEC, "7d": 7 * DAY_SEC, "30d": 30 * DAY_SEC, "90d": 90 * DAY_SEC });
const DEFAULT_OPEN_REQUEST = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
const DEFAULT_CLOSED_REQUEST = Object.freeze({ ...DEFAULT_OPEN_REQUEST, status: "closed" });
const STRATEGY_RETRY_MS = [4000, 35000];
const MAX_ROUNDS = 8, MAX_COUNT_ROUNDS = 300, COUNT_RETRIES = 3, COUNT_RETRY_MS = 5000, MAX_WAIT_MS = 65000;

/** @type {WeakSet<object>} */
const closedPrefetched = new WeakSet();
/** @type {WeakMap<object, Map<string, number>>} */
const strategyRetryNotBefore = new WeakMap();
/** @type {{ wallet: string, promise: Promise<any> } | null} */
let prefetchedWallet = null;
const retryTimers = new Set();

function prefetchClosed(v, wallet) {
  if (closedPrefetched.has(v)) return;
  closedPrefetched.add(v);
  ask({ type: MSG.FETCH_WALLET_LP, wallet, page: 1, filter: DEFAULT_CLOSED_REQUEST, fresh: false, readOn: false },
    { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch(() => {});
}

export function prefetchWallet(wallet) {
  if (!wallet) return;
  const promise = ask({
    type: MSG.FETCH_WALLET_LP, wallet, page: 1, filter: DEFAULT_OPEN_REQUEST, fresh: false, readOn: false,
  }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch((err) => ({ success: false, error: err?.message || "No answer from MetAgent's background" }));
  prefetchedWallet = { wallet, promise };
}

function scheduleRetry(fn, ms) {
  const id = setTimeout(() => { retryTimers.delete(id); fn(); }, ms);
  retryTimers.add(id);
  return id;
}

function clearRetryTimers() {
  for (const id of retryTimers) clearTimeout(id);
  retryTimers.clear();
}

export function walletRequestFilter(f, now = Date.now()) {
  const exclude = (f.hide || []).map((h) => h.term);
  /** @type {{ token: string, exclude: string[], status: string, from: number | null, to: number | null, showEmpty: boolean }} */
  const out = { token: f.token || "", exclude, status: f.status || "open", from: null, to: null, showEmpty: f.showEmpty === true };
  const seconds = WALLET_RANGE_SECONDS[f.range];
  if (seconds) out.from = Math.floor(now / 1000) - seconds;
  else if (f.range === "custom") {
    const day = (value, end) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
      const ms = new Date(`${value}T${end ? "23:59:59" : "00:00:00"}`).getTime();
      return Number.isFinite(ms) ? Math.max(0, Math.min(4e9, Math.floor(ms / 1000))) : null;
    };
    out.from = day(f.from, false);
    out.to = day(f.to, true);
    if (out.from != null && out.to != null && out.from > out.to) [out.from, out.to] = [day(f.to, false), day(f.from, true)];
  }
  return out;
}

const handlers = {
  onFilter: (filter) => setFilter(filter),
  onUnit: (unit) => { const v = state.walletView; if (v && (unit === "usd" || unit === "sol") && v.unit !== unit) { v.unit = unit; paint(); } },
  onPage: (n) => loadPage(n),
  onRefresh: () => refresh(),
  onRetry: () => loadPage(state.walletView?.page || 1),
  onMore: () => loadPage(state.walletView?.page || 1, { readOn: true }),
};

const paint = () => renderWalletView(state.wallet, handlers);

/** @param {Record<string, any>} msg @returns {Promise<any>} */
async function tryAsk(msg) {
  try { return await ask(msg, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }); } catch { return null; }
}

function retryNotBeforeOf(v) {
  let map = strategyRetryNotBefore.get(v);
  if (!map) strategyRetryNotBefore.set(v, (map = new Map()));
  return map;
}

async function loadBins({ paintLoading = true } = {}) {
  const s = state, v = s.walletView, reply = v?.pages[v.page];
  if (!reply) return;
  const epoch = v.epoch, wanted = [];
  for (const p of reply.positions) {
    if (p.type !== "DLMM" || p.status !== "open" || !Number.isInteger(p.lowerBinId) || !Number.isInteger(p.upperBinId) || v.bins[p.address] !== undefined) continue;
    if (validBinRange(p)) wanted.push(p);
    else v.bins[p.address] = null;
  }
  if (!wanted.length) return;
  wanted.forEach((p) => { v.bins[p.address] = "loading"; });
  if (paintLoading) paintWalletView();
  const answer = await tryAsk({
    type: MSG.FETCH_LP_BINS,
    positions: wanted.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })),
  });
  if (s.walletView !== v || v.epoch !== epoch) return;
  let again = 0;
  for (const p of wanted) {
    const got = answer?.success ? answer.bins?.[p.address] ?? null : null;
    v.bins[p.address] = got;
    if (got) continue;
    const tries = (v.binTries[p.address] || 0) + 1;
    v.binTries[p.address] = tries;
    if (tries <= STRATEGY_RETRY_MS.length) again = Math.max(again, tries);
  }
  paintWalletView();
  if (again) {
    scheduleRetry(() => {
      if (s.walletView !== v || v.epoch !== epoch) return;
      for (const p of wanted) if (v.bins[p.address] === null && v.binTries[p.address] <= STRATEGY_RETRY_MS.length) delete v.bins[p.address];
      loadBins();
    }, STRATEGY_RETRY_MS[again - 1]);
  }
}

async function loadStrategies({ paintLoading = true } = {}) {
  const s = state, v = s.walletView, reply = v?.pages[v.page];
  if (!reply) return;
  const epoch = v.epoch, now = Date.now(), notBefore = retryNotBeforeOf(v);
  const wanted = reply.positions.filter((p) => {
    if (p.type !== "DLMM") return false;
    if (v.strategies[p.address] === undefined) return true;
    return v.strategyRetry.has(p.address) && now + 50 >= (notBefore.get(p.address) || 0);
  });
  if (!wanted.length) return;
  wanted.forEach((p) => {
    v.strategyRetry.delete(p.address);
    notBefore.delete(p.address);
    if (!v.strategies[p.address]?.retry) v.strategies[p.address] = "loading";
  });
  if (paintLoading) paintWalletView();
  const answer = await tryAsk({
    type: MSG.FETCH_LP_STRATEGIES,
    positions: wanted.map((p) => ({
      address: p.address, closed: p.status === "closed", wantPrice: p.depositEntryBin == null,
      pool: p.pool, createdAt: p.createdAt, binStep: p.binStep,
    })),
  });
  if (s.walletView !== v || v.epoch !== epoch) return;
  const afterNow = Date.now();
  let again = 0;
  for (const p of wanted) {
    const tries = (v.strategyTries[p.address] || 0) + 1;
    v.strategyTries[p.address] = tries;
    const got = answer?.success ? answer.strategies?.[p.address] ?? null : null;
    if ((got === null || got.retry) && tries <= STRATEGY_RETRY_MS.length) {
      v.strategies[p.address] = got || "loading";
      v.strategyRetry.add(p.address);
      notBefore.set(p.address, afterNow + STRATEGY_RETRY_MS[tries - 1]);
      again = Math.max(again, tries);
    } else {
      v.strategies[p.address] = got;
      notBefore.delete(p.address);
    }
  }
  paintWalletView();
  if (again) scheduleRetry(() => { if (s.walletView === v && v.epoch === epoch) loadStrategies(); }, STRATEGY_RETRY_MS[again - 1]);
}

const requestFilter = (v) => (v.request ??= walletRequestFilter(v.filter));

async function countSummary(seq) {
  const s = state, v = s.walletView, wallet = s.wallet;
  const gone = () => s.walletView !== v || s.wallet !== wallet || seq !== v.seq || v.loading;
  const stop = () => { v.summaryStopped = true; paint(); };
  let errors = 0;
  v.summaryStopped = false;
  for (let round = 0; ; round++) {
    if (gone() || !v.summary || v.summary.complete || v.summary.countable === false) return;
    if (round >= MAX_COUNT_ROUNDS) return stop();
    const next = await tryAsk({
      type: MSG.FETCH_WALLET_LP, wallet, page: v.page, filter: requestFilter(v), readOn: true, countAll: true,
    });
    if (gone()) return;
    if (!next?.success) {
      if (++errors > COUNT_RETRIES) return stop();
      await sleep(COUNT_RETRY_MS);
      continue;
    }
    errors = 0;
    const prev = v.pages[v.page], prevSettled = !!prev?.settled;
    const prevPager = prev ? `${prev.pagesKnown}|${prev.lastPage}|${prev.hasMore}|${prev.scanCapped}` : "";
    v.summary = next.summary;
    if (next.settled) {
      v.pages[next.page] = next;
      if (next.lastPage != null && v.page > next.lastPage) {
        const last = v.pages[next.lastPage];
        if (last) v.pages[next.lastPage] = { ...last, lastPage: next.lastPage, hasMore: false };
        loadPage(next.lastPage);
        return;
      }
    }
    const nextPager = next.settled ? `${next.pagesKnown}|${next.lastPage}|${next.hasMore}|${next.scanCapped}` : prevPager;
    if ((!prevSettled && next.settled) || nextPager !== prevPager) {
      if (!prevSettled && next.settled) { loadStrategies({ paintLoading: false }); loadBins({ paintLoading: false }); }
      paint();
    } else paintWalletSummary();
    if (next.waitMs > 0) await sleep(Math.min(next.waitMs, MAX_WAIT_MS));
  }
}

const statusFor = (reply) => setStatus(reply.failed?.length ? `${joinList(reply.failed)} data unavailable` : "Active", reply.failed?.length ? "error" : "success");

async function loadPage(page, { fresh = false, round = 0, readOn = round > 0 } = {}) {
  const s = state, v = s.walletView, wallet = s.wallet;
  if (!v || !wallet) return;
  if (!fresh && v.pages[page]?.settled) {
    const seq = ++v.seq, cached = v.pages[page];
    Object.assign(v, { loading: false, progress: null, page, error: null });
    statusFor(cached);
    loadStrategies({ paintLoading: false });
    loadBins({ paintLoading: false });
    paint();
    if (v.summary && !v.summary.complete && v.summary.countable !== false && !v.summaryStopped) countSummary(seq);
    return;
  }
  const seq = ++v.seq;
  Object.assign(v, { loading: true, progress: null, error: null, page });
  setStatus("Loading", "loading");
  paint();

  const filter = requestFilter(v), pre = prefetchedWallet;
  prefetchedWallet = null;
  const usePrefetch = pre && !fresh && !readOn && page === 1 && pre.wallet === wallet && deepEqual(filter, DEFAULT_OPEN_REQUEST);

  let reply;
  try {
    reply = usePrefetch ? await pre.promise
      : await ask({ type: MSG.FETCH_WALLET_LP, wallet, page, filter, fresh, readOn }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
  } catch (err) { reply = { success: false, error: err?.message || "No answer from MetAgent's background" }; }
  if (s.walletView !== v || s.wallet !== wallet || seq !== v.seq) return;
  if (reply?.success && reply.lastPage != null && page > reply.lastPage) {
    Object.assign(v, { loading: false, progress: null, summary: reply.summary });
    const last = v.pages[reply.lastPage];
    if (last) v.pages[reply.lastPage] = { ...last, lastPage: reply.lastPage, hasMore: false };
    if (last?.settled) statusFor(reply);
    loadPage(reply.lastPage);
    return;
  }
  const again = !!reply?.success && !reply.settled && round + 1 < MAX_ROUNDS;
  Object.assign(v, { loading: again, progress: null });
  if (reply?.success) {
    v.pages[page] = reply;
    v.summary = reply.summary;
    if (!again) statusFor(reply);
  } else {
    v.error = reply?.error || "Request failed";
    setStatus(v.error, "error");
  }
  if (reply?.success && (reply.settled || !again)) {
    loadStrategies({ paintLoading: false });
    loadBins({ paintLoading: false });
  }
  paint();
  if (reply?.success && !again && page === 1 && deepEqual(filter, DEFAULT_OPEN_REQUEST)) prefetchClosed(v, wallet);
  if (again) {
    const wait = Math.min(reply.waitMs || 0, MAX_WAIT_MS);
    const next = () => { if (s.walletView === v && s.wallet === wallet && seq === v.seq) loadPage(page, { round: round + 1 }); };
    if (wait > 0) scheduleRetry(next, wait);
    else next();
  } else if (reply?.success && !reply.summary?.complete && reply.summary?.countable !== false) {
    countSummary(seq);
  }
}

export function receiveWalletProgress(msg) {
  const v = state.walletView;
  if (!v?.loading || msg.wallet !== state.wallet || !Number.isInteger(msg.done) || !Number.isInteger(msg.total)) return;
  v.progress = { done: msg.done, total: msg.total };
  paintWalletProgress();
}

function setFilter(filter) {
  const v = state.walletView;
  if (!v || deepEqual(filter, v.filter)) return;
  clearRetryTimers();
  Object.assign(v, { epoch: v.epoch + 1, filter: { ...filter }, request: null, pages: {}, summary: null, summaryStopped: false });
  loadPage(1);
}

function refresh() {
  const v = state.walletView;
  if (!v) return;
  clearRetryTimers();
  v.strategyRetry.clear();
  strategyRetryNotBefore.delete(v);
  Object.assign(v, {
    epoch: v.epoch + 1, pages: {}, request: null, summary: null, summaryStopped: false,
    strategies: {}, strategyTries: {}, bins: {}, binTries: {},
  });
  loadPage(1, { fresh: true });
}

export function walletScan(wallet) {
  const s = state;
  s.mode = "wallet";
  if (s.widgetEl) s.widgetEl.dataset.mode = "wallet";
  if (s.wallet === wallet && s.walletView) {
    paint();
    if (!s.walletView.pages[s.walletView.page]?.settled && !s.walletView.loading) loadPage(s.walletView.page);
    return;
  }
  clearRetryTimers();
  s.wallet = wallet;
  s.walletView = newWalletView();
  paint();
  loadPage(1);
}

export function leaveWalletMode() {
  clearRetryTimers(); clearWalletFrameTimers();
  prefetchedWallet = null;
  Object.assign(state, { mode: "token", wallet: null, walletView: null });
  if (state.widgetEl) delete state.widgetEl.dataset.mode;
}
