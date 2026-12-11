/* ──────────────────────────────────────────────────────────────
   MetAgent — Wallet view controller
   Loads the wallet's LP history from the background (FETCH_WALLET_LP,
   src/bg/wallet.js) one page at a time, only when asked: page 1 when
   the wallet opens, the next one when the user clicks it. Settled
   pages stay in state.walletView, so going back costs no
   request; a page cut short (settled: false) stays on screen while
   it is asked for again, and is never served from that cache.
   Asking for a page past the end shows the last page. A
   filter change starts again at page 1. Once a page is on
   screen, its DLMM positions' strategies (Spot / Curve / Bid-Ask,
   FETCH_LP_STRATEGIES, src/bg/strategy.js) and its open DLMM
   positions' bins (FETCH_LP_BINS, src/bg/bins.js) fill in, and a summary
   that isn't complete yet (a time range on a long history) is
   counted on in rounds (countAll) while the page stays usable.
   The view is src/cards/wallet.js; src/scan/controller.js calls
   walletScan when the URL is a wallet page.
   ────────────────────────────────────────────────────────────── */

import { ask, MSG, WALLET_LP_REPLY_TIMEOUT_MS, LP_BINS_MAX_WIDTH, LP_BINS_MAX_ID, DAY_SEC, deepEqual, sleep } from "../shared/protocol.js";
import { state, newWalletView } from "../state.js";
import { setStatus } from "../widget/status.js";
import { renderWalletView, paintWalletProgress, paintWalletSummary, paintWalletView, clearWalletFrameTimers } from "../cards/wallet.js";

const WALLET_RANGE_SECONDS = Object.freeze({ "24h": DAY_SEC, "7d": 7 * DAY_SEC, "30d": 30 * DAY_SEC, "90d": 90 * DAY_SEC });
const DEFAULT_OPEN_REQUEST = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
const DEFAULT_CLOSED_REQUEST = Object.freeze({ ...DEFAULT_OPEN_REQUEST, status: "closed" });

// Views whose Closed page 1 was already asked for ahead of a click on the Closed tab
/** @type {WeakSet<object>} */
const closedPrefetched = new WeakSet();

// Once the Open tab's page 1 is on screen, the background reads Closed page 1 too (the same query the
// Closed tab sends), so a click on Closed is answered from what is already loaded. The reply isn't
// needed here: the background keeps the query, and the tab's own request joins it.
function prefetchClosed(v, wallet) {
  if (closedPrefetched.has(v)) return;
  closedPrefetched.add(v);
  ask({ type: MSG.FETCH_WALLET_LP, wallet, page: 1, filter: DEFAULT_CLOSED_REQUEST, fresh: false, readOn: false },
    { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch(() => {});
}

// One-shot page-1 fetch started at document_start before DOM/storage settle, consumed by loadPage(1)
/** @type {{ wallet: string, promise: Promise<any> } | null} */
let prefetchedWallet = null;

/** Starts fetching Page 1 (open tab) for `wallet` immediately at document_start. */
export function prefetchWallet(wallet) {
  if (!wallet) return;
  const promise = ask({
    type: MSG.FETCH_WALLET_LP,
    wallet,
    page: 1,
    filter: DEFAULT_OPEN_REQUEST,
    fresh: false,
    readOn: false,
  }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch((err) => ({
    success: false,
    error: err?.message || "No answer from MetAgent's background",
  }));
  prefetchedWallet = { wallet, promise };
}

// Pending strategy / bin / page retry timers so refresh, filter change or leaving cancels them all
const retryTimers = new Set();

function scheduleRetry(fn, ms) {
  const id = setTimeout(() => {
    retryTimers.delete(id);
    fn();
  }, ms);
  retryTimers.add(id);
  return id;
}

function clearRetryTimers() {
  for (const id of retryTimers) clearTimeout(id);
  retryTimers.clear();
}

// The view's filter as the background takes it: { token, exclude, status, from, to } in unix seconds (local dates)
export function walletRequestFilter(f, now = Date.now()) {
  const exclude = (f.hide || []).map((h) => h.term);
  /** @type {{ token: string, exclude: string[], status: string, from: number | null, to: number | null, showEmpty: boolean }} */
  const out = { token: f.token || "", exclude, status: f.status || "open", from: null, to: null, showEmpty: f.showEmpty === true };
  const seconds = WALLET_RANGE_SECONDS[f.range];
  if (seconds) {
    out.from = Math.floor(now / 1000) - seconds;
  } else if (f.range === "custom") {
    const day = (value, endOfDay) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
      const ms = new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}`).getTime();
      if (!Number.isFinite(ms)) return null;
      // Clamp to the background's accepted [0, 4e9] window so local timezones at 1970-01-01 / 2096-10-02 stay valid
      return Math.max(0, Math.min(4e9, Math.floor(ms / 1000)));
    };
    out.from = day(f.from, false);
    out.to = day(f.to, true);
    // Dates entered the wrong way round: swap them rather than show nothing
    if (out.from != null && out.to != null && out.from > out.to) [out.from, out.to] = [day(f.to, false), day(f.from, true)];
  }
  return out;
}

const handlers = {
  onFilter: (filter) => setFilter(filter),
  // USD / SOL: every amount is in the replies already, so this only repaints
  onUnit: (unit) => {
    const v = state.walletView;
    if (!v || (unit !== "usd" && unit !== "sol") || v.unit === unit) return;
    v.unit = unit;
    paint();
  },
  onPage: (n) => loadPage(n),
  onRefresh: () => refresh(),
  onRetry: () => loadPage(state.walletView?.page || 1),
  // Keep searching: the page was cut short, so the background reads on (Retry would start over)
  onMore: () => loadPage(state.walletView?.page || 1, { readOn: true }),
};

function paint() {
  renderWalletView(state.wallet, handlers);
}

// A strategy that failed to load (or loaded only in part) is asked again after these waits. The
// second outlasts the 30s an RPC that answered 429 is left alone (src/bg/http.js).
const STRATEGY_RETRY_MS = [4000, 35000];

// The bins of the open DLMM positions on the page on screen (the bin chart), read on-chain in one
// call (src/bg/bins.js). Unknown → "loading" (shimmer) → LpBins, or null: the plain range bar. A null
// is asked again after the strategy waits (an RPC that was down or rate limited).
const validBinRange = (p) =>
  Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) &&
  Math.abs(p.lowerBinId) <= LP_BINS_MAX_ID && Math.abs(p.upperBinId) <= LP_BINS_MAX_ID &&
  p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;

async function loadBins({ paintLoading = true } = {}) {
  const s = state;
  const v = s.walletView;
  const reply = v?.pages[v.page];
  if (!reply) return;
  const epoch = v.epoch;
  const open = reply.positions.filter((p) => p.type === "DLMM" && p.status === "open" &&
    Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) && v.bins[p.address] === undefined);
  const wanted = [];
  for (const p of open) {
    // Out-of-bounds bin IDs would make the background reject the whole batch; fall back to the plain bar
    if (validBinRange(p)) wanted.push(p);
    else v.bins[p.address] = null;
  }
  if (!wanted.length) return;
  wanted.forEach((p) => { v.bins[p.address] = "loading"; });
  if (paintLoading) paintWalletView();
  let answer;
  try {
    answer = await ask({
      type: MSG.FETCH_LP_BINS,
      positions: wanted.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })),
    }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
  } catch {
    answer = null;
  }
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
      // Only the ones still missing (and not given up on) are asked again
      for (const p of wanted) if (v.bins[p.address] === null && v.binTries[p.address] <= STRATEGY_RETRY_MS.length) delete v.bins[p.address];
      loadBins();
    }, STRATEGY_RETRY_MS[again - 1]);
  }
}

// The strategies of the DLMM positions on the page on screen that aren't known yet, or are due
// another try
async function loadStrategies({ paintLoading = true } = {}) {
  const s = state;
  const v = s.walletView;
  const reply = v?.pages[v.page];
  if (!reply) return;
  const epoch = v.epoch;
  const wanted = reply.positions.filter((p) => p.type === "DLMM" &&
    (v.strategies[p.address] === undefined || v.strategyRetry.has(p.address)));
  if (!wanted.length) return;
  wanted.forEach((p) => {
    v.strategyRetry.delete(p.address);
    // A partial result stays on screen while the rest loads
    if (!v.strategies[p.address]?.retry) v.strategies[p.address] = "loading";
  });
  if (paintLoading) paintWalletView();
  let answer;
  try {
    answer = await ask({
      type: MSG.FETCH_LP_STRATEGIES,
      positions: wanted.map((p) => ({
        address: p.address,
        closed: p.status === "closed",
        // The deposits name no entry price (no X deposited): the pool's price at the opening
        wantPrice: p.depositEntryBin == null,
        pool: p.pool,
        createdAt: p.createdAt,
        binStep: p.binStep,
      })),
    }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
  } catch {
    answer = null;
  }
  if (s.walletView !== v || v.epoch !== epoch) return;
  let again = 0;
  for (const p of wanted) {
    const tries = (v.strategyTries[p.address] || 0) + 1;
    v.strategyTries[p.address] = tries;
    // null: couldn't be told. retry: some of its transactions failed to load.
    const got = answer?.success ? answer.strategies?.[p.address] ?? null : null;
    if ((got === null || got.retry) && tries <= STRATEGY_RETRY_MS.length) {
      v.strategies[p.address] = got || "loading";
      v.strategyRetry.add(p.address);
      again = Math.max(again, tries);
    } else {
      v.strategies[p.address] = got; // shows "—" for what is still unknown
    }
  }
  paintWalletView();
  if (again) scheduleRetry(() => { if (s.walletView === v && v.epoch === epoch) loadStrategies(); }, STRATEGY_RETRY_MS[again - 1]);
}

// The view's filter as sent. Kept per filter: "30D" is now − 30 days when it was chosen (or on
// Refresh), so every page and counting round is the same query in the background, which keys on it
function requestFilter(v) {
  v.request ??= walletRequestFilter(v.filter);
  return v.request;
}

// Asks again for a page cut short at most this often in a row; then the user can ask for more
const MAX_ROUNDS = 8;
// Rounds of countAll for one summary (each reads up to bg.WALLET_LP_SUMMARY_REQUESTS more). A
// 90-day range of a busy wallet is ~1600 pools: ~35 rounds plus any waits for the rate limit.
const MAX_COUNT_ROUNDS = 300;
// A round that failed (no answer, timeout) is tried again after a pause, this many times in a row
const COUNT_RETRIES = 3;
const COUNT_RETRY_MS = 5000;
// The longest wait the background can ask for (Meteora's rate-limit window is 10s; a Retry-After may be longer)
const MAX_WAIT_MS = 65000;

// The summary of the filter isn't complete: ask the background to read on, a round at a time, and
// repaint as the numbers grow. Waits when the background says the API needs a rest (waitMs), tries
// a failed round again, and says so when it stops early (summaryStopped). Ends when anything else
// is asked for (seq) or a page is loading (its loadPage starts counting again).
async function countSummary(seq) {
  const s = state;
  const v = s.walletView;
  const wallet = s.wallet;
  const gone = () => s.walletView !== v || s.wallet !== wallet || seq !== v.seq || v.loading;
  const stop = () => {
    v.summaryStopped = true;
    paint();
  };
  let errors = 0;
  v.summaryStopped = false;
  for (let round = 0; ; round++) {
    if (gone() || !v.summary || v.summary.complete || v.summary.countable === false) return;
    if (round >= MAX_COUNT_ROUNDS) return stop();
    /** @type {any} */
    let next = null;
    try {
      next = await ask({
        type: MSG.FETCH_WALLET_LP, wallet, page: v.page, filter: requestFilter(v), readOn: true, countAll: true,
      }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
    } catch {
      // no answer in time: tried again below
    }
    if (gone()) return;
    if (!next?.success) {
      if (++errors > COUNT_RETRIES) return stop();
      await sleep(COUNT_RETRY_MS);
      continue;
    }
    errors = 0;
    const prev = v.pages[v.page];
    const prevSettled = !!prev?.settled;
    const prevPager = prev ? `${prev.pagesKnown}|${prev.lastPage}|${prev.hasMore}|${prev.scanCapped}` : "";
    v.summary = next.summary;
    // Counting reads the page first, so it may settle a page cut short; it may also know more pages now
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
      // Settling a previously cut-short page can bring in new positions whose strategies/bins haven't loaded yet
      if (!prevSettled && next.settled) {
        loadStrategies({ paintLoading: false });
        loadBins({ paintLoading: false });
      }
      paint();
    } else {
      paintWalletSummary();
    }
    if (next.waitMs > 0) await sleep(Math.min(next.waitMs, MAX_WAIT_MS));
  }
}

// readOn: continue a page cut short (settled: false); the automatic rounds after the first do too
async function loadPage(page, { fresh = false, round = 0, readOn = round > 0 } = {}) {
  const s = state;
  const v = s.walletView;
  const wallet = s.wallet;
  if (!v || !wallet) return;
  // Already loaded for good: cancel any in-flight load and show it
  if (!fresh && v.pages[page]?.settled) {
    const seq = ++v.seq;
    const cached = v.pages[page];
    v.loading = false;
    v.progress = null;
    v.page = page;
    v.error = null;
    setStatus(cached.failed?.length ? `${cached.failed.join(" and ")} data unavailable` : "Active", cached.failed?.length ? "error" : "success");
    // Kick off strategies + bins with paintLoading: false so their loading state lands in one paint()
    loadStrategies({ paintLoading: false });
    loadBins({ paintLoading: false });
    paint();
    if (v.summary && !v.summary.complete && v.summary.countable !== false && !v.summaryStopped) countSummary(seq);
    return;
  }
  const seq = ++v.seq;
  v.loading = true;
  v.progress = null;
  v.error = null;
  v.page = page;
  setStatus("Loading", "loading");
  paint();

  const filter = requestFilter(v);
  const pre = prefetchedWallet;
  prefetchedWallet = null;
  const usePrefetch = pre && !fresh && !readOn && page === 1 && pre.wallet === wallet && deepEqual(filter, DEFAULT_OPEN_REQUEST);

  let reply;
  try {
    reply = usePrefetch
      ? await pre.promise
      : await ask({
          type: MSG.FETCH_WALLET_LP,
          wallet,
          page,
          filter,
          fresh,
          readOn, // continues a page cut short: the background mustn't start over
        }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
  } catch (err) {
    reply = { success: false, error: err?.message || "No answer from MetAgent's background" };
  }
  // Another wallet, filter or page was asked for meanwhile: that one paints
  if (s.walletView !== v || s.wallet !== wallet || seq !== v.seq) return;
  // A page past the end (its number was offered before the end was known): show the last one instead
  if (reply?.success && reply.lastPage != null && page > reply.lastPage) {
    v.loading = false;
    v.progress = null;
    v.summary = reply.summary;
    const last = v.pages[reply.lastPage];
    if (last) v.pages[reply.lastPage] = { ...last, lastPage: reply.lastPage, hasMore: false };
    if (last?.settled) {
      setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
    }
    loadPage(reply.lastPage);
    return;
  }
  // Cut short: show what is known and read on (the background's query continues where it stopped)
  const again = !!reply?.success && !reply.settled && round + 1 < MAX_ROUNDS;
  v.loading = again;
  v.progress = null;
  if (reply?.success) {
    v.pages[page] = reply;
    v.summary = reply.summary;
    if (!again) setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
  } else {
    v.error = reply?.error || "Request failed";
    setStatus(v.error, "error");
  }
  // Skip strategy/bin RPC fetches on provisional pages that are immediately followed by another round.
  // Mark their loading state BEFORE painting so page + strategy shimmer + bin shimmer coalesce into 1 paint.
  if (reply?.success && (reply.settled || !again)) {
    loadStrategies({ paintLoading: false });
    loadBins({ paintLoading: false });
  }
  paint();
  if (reply?.success && !again && page === 1 && deepEqual(filter, DEFAULT_OPEN_REQUEST)) prefetchClosed(v, wallet);
  if (again) {
    // The API is rate limited: ask again once it may be asked (the reply says when)
    const wait = Math.min(reply.waitMs || 0, MAX_WAIT_MS);
    if (wait > 0) scheduleRetry(() => { if (s.walletView === v && s.wallet === wallet && seq === v.seq) loadPage(page, { round: round + 1 }); }, wait);
    else loadPage(page, { round: round + 1 });
  } else if (reply?.success && !reply.summary?.complete && reply.summary?.countable !== false) {
    countSummary(seq);
  }
}

// The background reads a wallet's open pools before page 1 can be sorted: show how far it got
export function receiveWalletProgress(msg) {
  const v = state.walletView;
  if (!v?.loading || msg.wallet !== state.wallet) return;
  if (!Number.isInteger(msg.done) || !Number.isInteger(msg.total)) return;
  v.progress = { done: msg.done, total: msg.total };
  paintWalletProgress();
}

function setFilter(filter) {
  const v = state.walletView;
  if (!v) return;
  if (deepEqual(filter, v.filter)) return;
  clearRetryTimers();
  v.epoch++;
  v.filter = { ...filter };
  v.request = null;
  v.pages = {};
  v.summary = null;
  v.summaryStopped = false;
  loadPage(1);
}

// Refresh: forget the loaded pages and ask the background to skip its caches
function refresh() {
  const v = state.walletView;
  if (!v) return;
  clearRetryTimers();
  v.epoch++;
  v.pages = {};
  v.request = null; // a preset range moves to now
  v.summary = null;
  v.summaryStopped = false;
  v.strategies = {};
  v.strategyTries = {};
  v.strategyRetry.clear();
  v.bins = {};
  v.binTries = {};
  loadPage(1, { fresh: true });
}

/**
 * Shows `wallet`'s LP history in the widget (which must exist). The same wallet again keeps its
 * loaded pages and filter; another one starts fresh at page 1.
 */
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

// Back to the token views (another page than a wallet's)
export function leaveWalletMode() {
  clearRetryTimers();
  clearWalletFrameTimers();
  prefetchedWallet = null;
  const s = state;
  s.mode = "token";
  s.wallet = null;
  s.walletView = null;
  if (s.widgetEl) delete s.widgetEl.dataset.mode;
}
