/* ──────────────────────────────────────────────────────────────
   MetAgent — Unified Wallet View Controller
   Drives the shared wallet view for both:
     - Solana (Meteora DLMM + DAMM v2): paged FETCH_WALLET_LP +
       lazy FETCH_LP_STRATEGIES & FETCH_LP_BINS + countSummary
     - EVM (Delta / Uniswap V3 + V4 + Ladders): on-chain
       FETCH_WALLET_POSITIONS across enabled EVM chains with
       client-side filtering, chain chips & pagination
   View preferences (unit, hide dust/empty, hidden tokens) are
   strictly session-only (never persisted).
   ────────────────────────────────────────────────────────────── */

import {
  ask, MSG, WALLET_LP_REPLY_TIMEOUT_MS, LP_BINS_MAX_WIDTH, LP_BINS_MAX_ID,
  isSameAddress, sleep,
} from "../shared/protocol.js";
import { EVM_CHAIN_SLUGS, isChainEnabled, isEvmChain } from "../shared/chains.js";
import { state, newWalletView } from "../state.js";
import { setStatus } from "../widget/status.js";
import { getEnabledChains } from "../widget/chains-store.js";
import { renderWalletView, paintWalletProgress, paintWalletView, clearWalletFrameTimers } from "../cards/wallet.js";

const DAY = 86400;
const WALLET_RANGE_SECONDS = Object.freeze({ "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY, "90d": 90 * DAY });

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

// The view's filter as the Solana background takes it: { token, exclude, status, from, to } in unix seconds (local dates)
export function walletRequestFilter(f, now = Date.now()) {
  const exclude = (f.hide || []).map((h) => h.term);
  const out = { token: f.token || "", exclude, status: f.status || "open", from: null, to: null, showEmpty: f.showEmpty === true };
  const seconds = WALLET_RANGE_SECONDS[f.range];
  if (seconds) {
    out.from = Math.floor(now / 1000) - seconds;
  } else if (f.range === "custom") {
    const day = (value, endOfDay) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
      const ms = new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}`).getTime();
      return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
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
  // USD / SOL (Solana) or USD / Native (EVM): session-only, repaints immediately
  onUnit: (unit) => {
    const v = state.walletView;
    if (!v) return;
    const allowed = v.chainKind === "evm" ? (unit === "usd" || unit === "native") : (unit === "usd" || unit === "sol");
    if (!allowed || v.unit === unit) return;
    v.unit = unit;
    paint();
  },
  onChain: (chain) => setEvmChain(chain),
  onPage: (n) => {
    const v = state.walletView;
    if (!v) return;
    if (v.chainKind === "evm") {
      v.page = Math.max(1, n);
      paint();
    } else {
      loadPage(n);
    }
  },
  onRefresh: () => refresh(),
  onRetry: () => {
    const v = state.walletView;
    if (!v) return;
    if (v.chainKind === "evm") loadEvmPositions({ refresh: true });
    else loadPage(v.page || 1);
  },
  // Keep searching (Solana): the page was cut short, so the background reads on (Retry would start over)
  onMore: () => loadPage(state.walletView?.page || 1, { readOn: true }),
};

function paint() {
  renderWalletView(state.wallet, handlers);
}

/* ── EVM Wallet Positions Flow ───────────────────────────────── */

function resolveInitialEvmChain(requestedChain) {
  const enabled = getEnabledChains();
  const enabledEvm = EVM_CHAIN_SLUGS.filter((slug) => isChainEnabled(slug, enabled));
  if (requestedChain && requestedChain !== "all" && isEvmChain(requestedChain) && isChainEnabled(requestedChain, enabled)) {
    return requestedChain;
  }
  if (enabledEvm.length === 1) return enabledEvm[0];
  return "all";
}

async function loadEvmPositions({ refresh = false } = {}) {
  const s = state;
  const v = s.walletView;
  const wallet = s.wallet;
  if (!v || !wallet || v.chainKind !== "evm") return;

  const seq = ++v.seq;
  v.loading = true;
  v.error = null;
  setStatus("Scanning", "loading");
  paint();

  let reply;
  try {
    reply = await ask({
      type: MSG.FETCH_WALLET_POSITIONS,
      wallet,
      chain: v.chain,
      refresh,
    }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
  } catch (err) {
    reply = { success: false, error: err?.message || "Wallet scan timed out. Please try again." };
  }

  if (s.walletView !== v || s.wallet !== wallet || seq !== v.seq) return;
  v.loading = false;

  if (reply?.success && reply.data) {
    v.data = reply.data;
    v.walletView = reply.data.walletView || null;
    v.coverage = reply.data.coverage || reply.data.walletView?.coverage || null;
    const count = reply.data.positions?.length || 0;
    const closedCount = reply.data.recentClosed?.length || 0;
    setStatus(count > 0 ? `${count} open` : (closedCount > 0 ? `${closedCount} closed` : "0 open"), count > 0 || closedCount > 0 ? "success" : "idle");
  } else {
    v.error = reply?.error || "Could not load LP positions";
    setStatus("Error", "error");
  }
  paint();
}

function setEvmChain(nextChain) {
  const v = state.walletView;
  if (!v || v.chainKind !== "evm") return;
  const target = nextChain === "all" ? "all" : (isEvmChain(nextChain) ? nextChain : "all");
  if (target === v.chain) return;
  v.chain = target;
  state.walletChain = target;
  v.data = null;
  v.walletView = null;
  v.coverage = null;
  v.page = 1;
  v.error = null;
  loadEvmPositions({ refresh: false });
}

/* ── Solana LP History Flow ──────────────────────────────────── */

// A strategy that failed to load (or loaded only in part) is asked again after these waits. The
// second outlasts the 30s an RPC that answered 429 is left alone (src/bg/http.js).
const STRATEGY_RETRY_MS = [4000, 35000];

const validBinRange = (p) =>
  Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) &&
  Math.abs(p.lowerBinId) <= LP_BINS_MAX_ID && Math.abs(p.upperBinId) <= LP_BINS_MAX_ID &&
  p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;

async function loadBins() {
  const s = state;
  const v = s.walletView;
  const reply = v?.pages[v.page];
  if (!reply) return;
  const epoch = v.epoch;
  const open = reply.positions.filter((p) => p.type === "DLMM" && p.status === "open" &&
    Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) && v.bins[p.address] === undefined);
  const wanted = [];
  for (const p of open) {
    if (validBinRange(p)) wanted.push(p);
    else v.bins[p.address] = null;
  }
  if (!wanted.length) return;
  wanted.forEach((p) => { v.bins[p.address] = "loading"; });
  paintWalletView();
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
      for (const p of wanted) if (v.bins[p.address] === null && v.binTries[p.address] <= STRATEGY_RETRY_MS.length) delete v.bins[p.address];
      loadBins();
    }, STRATEGY_RETRY_MS[again - 1]);
  }
}

async function loadStrategies() {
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
    if (!v.strategies[p.address]?.retry) v.strategies[p.address] = "loading";
  });
  paintWalletView();
  let answer;
  try {
    answer = await ask({
      type: MSG.FETCH_LP_STRATEGIES,
      positions: wanted.map((p) => ({
        address: p.address,
        closed: p.status === "closed",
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
    const got = answer?.success ? answer.strategies?.[p.address] ?? null : null;
    if ((got === null || got.retry) && tries <= STRATEGY_RETRY_MS.length) {
      v.strategies[p.address] = got || "loading";
      v.strategyRetry.add(p.address);
      again = Math.max(again, tries);
    } else {
      v.strategies[p.address] = got;
    }
  }
  paintWalletView();
  if (again) scheduleRetry(() => { if (s.walletView === v && v.epoch === epoch) loadStrategies(); }, STRATEGY_RETRY_MS[again - 1]);
}

function requestFilter(v) {
  v.request ??= walletRequestFilter(v.filter);
  return v.request;
}

const MAX_ROUNDS = 8;
const MAX_COUNT_ROUNDS = 300;
const COUNT_RETRIES = 3;
const COUNT_RETRY_MS = 5000;
const MAX_WAIT_MS = 65000;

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
    if (gone() || !v.summary || v.summary.complete) return;
    if (round >= MAX_COUNT_ROUNDS) return stop();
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
    v.summary = next.summary;
    if (next.walletView) v.walletView = next.walletView;
    if (next.coverage) v.coverage = next.coverage;
    if (next.settled) {
      v.pages[next.page] = next;
      if (next.lastPage != null && v.page > next.lastPage) {
        const last = v.pages[next.lastPage];
        if (last) v.pages[next.lastPage] = { ...last, lastPage: next.lastPage, hasMore: false };
        loadPage(next.lastPage);
        return;
      }
    }
    paint();
    if (next.waitMs > 0) await sleep(Math.min(next.waitMs, MAX_WAIT_MS));
  }
}

async function loadPage(page, { fresh = false, round = 0, readOn = round > 0 } = {}) {
  const s = state;
  const v = s.walletView;
  const wallet = s.wallet;
  if (!v || !wallet || v.chainKind !== "sol") return;
  if (!fresh && v.pages[page]?.settled) {
    v.page = page;
    v.error = null;
    paint();
    loadStrategies();
    loadBins();
    return;
  }
  const seq = ++v.seq;
  v.loading = true;
  v.progress = null;
  v.error = null;
  v.page = page;
  setStatus("Loading", "loading");
  paint();

  let reply;
  try {
    reply = await ask({
      type: MSG.FETCH_WALLET_LP,
      wallet,
      page,
      filter: requestFilter(v),
      fresh,
      readOn,
    }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
  } catch (err) {
    reply = { success: false, error: err?.message || "No answer from MetAgent's background" };
  }
  if (s.walletView !== v || s.wallet !== wallet || seq !== v.seq) return;
  if (reply?.success && reply.lastPage != null && page > reply.lastPage) {
    v.loading = false;
    v.progress = null;
    v.summary = reply.summary;
    if (reply.walletView) v.walletView = reply.walletView;
    if (reply.coverage) v.coverage = reply.coverage;
    const last = v.pages[reply.lastPage];
    if (last) v.pages[reply.lastPage] = { ...last, lastPage: reply.lastPage, hasMore: false };
    if (last?.settled) {
      setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
    }
    loadPage(reply.lastPage);
    if (last?.settled && !reply.summary?.complete) countSummary(v.seq);
    return;
  }
  const again = !!reply?.success && !reply.settled && round + 1 < MAX_ROUNDS;
  v.loading = again;
  v.progress = null;
  if (reply?.success) {
    v.pages[page] = reply;
    v.summary = reply.summary;
    if (reply.walletView) v.walletView = reply.walletView;
    if (reply.coverage) v.coverage = reply.coverage;
    if (!again) setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
  } else {
    v.error = reply?.error || "Request failed";
    setStatus(v.error, "error");
  }
  paint();
  if (reply?.success) {
    loadStrategies();
    loadBins();
  }
  if (again) {
    const wait = Math.min(reply.waitMs || 0, MAX_WAIT_MS);
    if (wait > 0) scheduleRetry(() => { if (s.walletView === v && s.wallet === wallet && seq === v.seq) loadPage(page, { round: round + 1 }); }, wait);
    else loadPage(page, { round: round + 1 });
  } else if (reply?.success && !reply.summary?.complete) {
    countSummary(seq);
  }
}

export function receiveWalletProgress(msg) {
  const v = state.walletView;
  if (!v?.loading || v.chainKind !== "sol" || msg.wallet !== state.wallet) return;
  if (!Number.isInteger(msg.done) || !Number.isInteger(msg.total)) return;
  v.progress = { done: msg.done, total: msg.total };
  paintWalletProgress();
}

function setFilter(filter) {
  const v = state.walletView;
  if (!v) return;
  if (JSON.stringify(filter) === JSON.stringify(v.filter)) return;
  if (v.chainKind === "evm") {
    v.filter = { ...filter };
    v.page = 1;
    paint();
    return;
  }
  clearRetryTimers();
  v.epoch++;
  v.filter = { ...filter };
  v.request = null;
  v.pages = {};
  v.summary = null;
  v.summaryStopped = false;
  loadPage(1);
}

function refresh() {
  const v = state.walletView;
  if (!v) return;
  if (v.chainKind === "evm") {
    v.page = 1;
    v.error = null;
    loadEvmPositions({ refresh: true });
    return;
  }
  clearRetryTimers();
  v.epoch++;
  v.pages = {};
  v.request = null;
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
 * Shows `wallet`'s LP history/positions in the widget (which must exist).
 * Supports both Solana (Meteora) and EVM (Delta Liquidity).
 */
export function walletScan(wallet, { chain = "solana", chainKind = "sol" } = {}) {
  const s = state;
  const kind = chainKind === "evm" ? "evm" : "sol";
  const resolvedChain = kind === "evm" ? resolveInitialEvmChain(chain) : "solana";
  s.mode = "wallet";
  s.walletChain = resolvedChain;
  if (s.widgetEl) s.widgetEl.dataset.mode = "wallet";

  if (isSameAddress(s.wallet, wallet) && s.walletView && s.walletView.chainKind === kind && s.walletView.chain === resolvedChain) {
    paint();
    if (kind === "evm") {
      if (!s.walletView.data && !s.walletView.loading) loadEvmPositions({ refresh: false });
    } else if (!s.walletView.pages[s.walletView.page]?.settled && !s.walletView.loading) {
      loadPage(s.walletView.page);
    }
    return;
  }

  clearRetryTimers();
  s.wallet = wallet;
  s.walletView = newWalletView(kind, resolvedChain);
  paint();
  if (kind === "evm") loadEvmPositions({ refresh: false });
  else loadPage(1);
}

export function leaveWalletMode() {
  clearRetryTimers();
  clearWalletFrameTimers();
  const s = state;
  s.mode = "token";
  s.wallet = null;
  s.walletView = null;
  if (s.widgetEl) delete s.widgetEl.dataset.mode;
}
