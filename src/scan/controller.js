/* ──────────────────────────────────────────────────────────────
   MetAgent — Scan controller
   What the main window is doing: scanning the token in the URL,
   refreshing it every 1.5s (live poll; 6s while its window isn't
   focused), or paused (collapsed, tab hidden, filter window open). Results from the background are
   applied here, in order: a payload older than the one on screen
   is dropped (`seq`), an incomplete one never replaces better data.
   ────────────────────────────────────────────────────────────── */

import { isContextAlive, KEYS } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { $ } from "../ui/shadow.js";
import { state, resetFilterState } from "../state.js";
import {
  extractAddressesFromURL,
  detectAddressKindFromURL,
  detectOtherChain,
  extractWalletFromURL,
  pumpProfileName,
  walletFromPumpProfile,
} from "../url.js";
import { setStatus, showLoading, syncFilterDot } from "../widget/status.js";
import { createWidget, paintCollapsed } from "../widget/shell.js";
import { renderPoolsView, renderNoPools, renderError } from "../cards/render.js";
import { closeFilterModal } from "../filter/events.js";
import { closeSettingsModal } from "../settings/window.js";
import { closeNotificationsModal } from "../notifications/modal.js";
import { normalizePoolsPayload, fetchAllMeteoraPools } from "./payload.js";
import { walletScan, leaveWalletMode } from "./wallet.js";

const POLL_INTERVAL_MS = 1500;
// A visible tab in a window you aren't using (another window in front, a second monitor) polls
// 4× slower; it catches up as soon as its window gets focus (onWindowFocus)
const UNFOCUSED_SLOWDOWN = 4;
// How long a pool DexScreener hasn't listed yet shimmers in its DexScreener-only boxes.
// After that they show "—": some pools are never listed.
const DEX_LISTING_WAIT_MS = 30000;
// Increases whenever polling stops, so a poll that was already waiting doesn't reschedule itself
let pollGeneration = 0;
// Increases with every scan, so only the newest one may touch the loading state
let scanGeneration = 0;
// One-shot scan fired at document_start before document.body / storage finish, consumed by the first scan()
/** @type {{ url: string, mint: string, addressKind: string, startedAt: number, promise: Promise<{ ok: boolean, value?: any, error?: any }> } | null} */
let prefetchedScan = null;

/**
 * Fires the initial FETCH_POOLS request immediately at document_start (before DOM/storage are ready).
 * The first scan() consumes this exact promise if the URL still matches, avoiding any duplicate request.
 */
export function prefetchScan(href = window.location.href) {
  prefetchedScan = null;
  if (extractWalletFromURL(href) || pumpProfileName(href)) return;
  const mint = extractAddressesFromURL(href)[0] || null;
  if (!mint) return;
  const addressKind = detectAddressKindFromURL(mint, href);
  const startedAt = performance.now();
  const promise = fetchAllMeteoraPools(mint, { addressKind, fast: true }).then(
    (value) => ({ ok: true, value }),
    (error) => ({ ok: false, error })
  );
  prefetchedScan = { url: href, mint, addressKind, startedAt, promise };
}

// Hook table so unit tests can stub UI/poll side effects without global namespace patching
/** @type {{ renderPoolsView: typeof renderPoolsView, renderNoPools: typeof renderNoPools, setStatus: typeof setStatus, startAutoPoll: (delay?: number) => void }} */
export const scanHooks = {
  renderPoolsView,
  renderNoPools,
  setStatus,
  startAutoPoll: () => {},
};

/* ── Results ─────────────────────────────────────────────────── */

// Stores a fetchAllMeteoraPools() result in state and renders it (used by scan, polls and pushes)
export function applyPoolsResult(result, requestedMint) {
  const s = state;
  // An update older than the data on screen (it arrived late, on another channel) is dropped,
  // and so is the same payload again (a poll answered from the 1.2s background cache)
  if (result.seq && result.seq <= s.lastPayloadSeq) return;
  if (result.seq) s.lastPayloadSeq = result.seq;
  s.deferredResult = null;
  const { tokenMint, tokenSymbol, tokenName, pools, marketCap, rugCheck } = result;
  s.currentTokenMint = tokenMint || requestedMint;
  s.currentTokenSymbol = tokenSymbol || s.currentTokenSymbol || null;
  s.currentTokenName = tokenName || s.currentTokenName || null;
  s.cachedAllPools = pools;
  s.cachedMarketCap = marketCap;
  s.cachedCoingeckoData = !!result.coingeckoData;
  s.cachedRugCheck = rugCheck || null;

  if (pools.length === 0) {
    // A source didn't answer (timeout, 429, 5xx): "no pools" would be a guess, and its Create
    // links could lead to a duplicate pool. Polling goes on and replaces this once they answer.
    if (result.partial) {
      renderError("DexScreener or Meteora didn't answer, so this token may still have pools.", { onRetry: retryScan });
      scanHooks.setStatus("Pool sources unavailable", "error");
      return;
    }
    scanHooks.renderNoPools(s.currentTokenMint, s.currentTokenSymbol, s.currentTokenName);
    scanHooks.setStatus("No pools", "idle");
    return;
  }
  scanHooks.renderPoolsView();
  scanHooks.setStatus("Active", "success");
}

// A POOLS_ENRICHED push from the background: the fresh result after a cached answer
export function receivePoolsPush(msg) {
  const s = state;
  if (!msg?.data || !s.currentMint || msg.requestedAddr !== s.currentMint) return;
  const result = normalizePoolsPayload(msg.data);
  if (!result) return;
  if (result.partial && result.pools.length < s.cachedAllPools.length) return;
  // Don't re-render under the open filter window: keep the update for when it closes
  if (s.isFilterMenuOpen) {
    s.deferredResult = { result, mint: s.currentMint };
    return;
  }
  logScanTiming(result);
  applyPoolsResult(result, s.currentMint);
  if (!s.autoPollTimer) scanHooks.startAutoPoll();
}

// Shows the update that arrived while the filter window was open (runs when it closes)
export function applyDeferredResult() {
  const s = state;
  const deferred = s.deferredResult;
  s.deferredResult = null;
  if (!deferred || deferred.mint !== s.currentMint) return;
  logScanTiming(deferred.result);
  applyPoolsResult(deferred.result, s.currentMint);
  if (!s.autoPollTimer) scanHooks.startAutoPoll();
}

// Time from the token click (scan start) to the cached and the fresh result, in the page console
// (Verbose level). The clock stops at the fresh one.
function logScanTiming(result) {
  const s = state;
  if (!s.scanStartedAt) return;
  const ms = Math.round(performance.now() - s.scanStartedAt);
  console.debug(`[MetAgent] ${result.pools.length} pools in ${ms}ms (${result.stale ? "cached" : "fresh"})`);
  if (!result.stale) s.scanStartedAt = 0;
}

/* ── Live refresh & 1.5-second auto-poll ────────────────────── */

// Silent background refresh of the active token (driven by the auto-poll below)
async function refreshLive() {
  const s = state;
  if (s.isScanning || s.isRefreshing || !s.currentMint) return;

  s.isRefreshing = true;

  const targetAddr = s.currentMint;
  const addressKind = s.currentTokenMint === targetAddr
    ? "mint"
    : (s.currentAddressKind || "unknown");
  try {
    const result = await fetchAllMeteoraPools(targetAddr, { addressKind, fast: false });
    // Abort if user navigated to a different token while request was in-flight
    if (targetAddr !== s.currentMint) return;

    // A rate-limited or failed request returns fewer pools (or 0 pools on a 0-pool page): keep showing the last good data
    if (!result || (result.partial && (result.pools.length < s.cachedAllPools.length || result.pools.length === 0))) {
      throw new Error("Incomplete data (rate limited or offline)");
    }

    s.pollFailures = 0;
    applyPoolsResult(result, targetAddr);
  } catch (err) {
    s.pollFailures = Math.min(s.pollFailures + 1, 4);
    console.warn("[MetAgent] Refresh failed:", err.message);
    // One failed poll is noise (the old data stays on screen); repeated failures are worth showing
    if (s.pollFailures >= 2) scanHooks.setStatus(`Auto-refresh failing: ${err.message}`, "error");
  } finally {
    s.isRefreshing = false;
    s.lastRefreshAt = Date.now();
  }
}

function canAutoPoll() {
  const s = state;
  return !s.isCollapsed && !document.hidden && !!s.currentMint;
}

// Self-scheduling poll: the next refresh is only scheduled after the previous one finished,
// so requests never overlap. Every 1.5s with pools (3s without), 4× that while the window isn't
// focused (6s / 12s); failures double the wait up to 4 times (16× base: up to 24s / 48s focused,
// 96s / 192s unfocused).
// document.hasFocus() stays true while focus is in one of the page's iframes (DexScreener's chart).
export function startAutoPoll(delay) {
  stopAutoPoll();
  if (!canAutoPoll()) return;
  const s = state;
  const gen = pollGeneration;
  const baseInterval = (s.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3000) * (document.hasFocus() ? 1 : UNFOCUSED_SLOWDOWN);
  // pollFailures stops at 4 (refreshLive, scan), so the wait tops out at 16 × the base interval
  const wait = delay ?? baseInterval * 2 ** s.pollFailures;

  s.autoPollTimer = setTimeout(async () => {
    s.autoPollTimer = null;
    // The extension was reloaded: this copy is orphaned, stop for good
    if (!isContextAlive()) return;
    // Don't refresh under an open filter window or during a scan, but keep the loop alive
    if (!s.isFilterMenuOpen && !s.isScanning) {
      await refreshLive();
    }
    if (gen === pollGeneration) scanHooks.startAutoPoll();
  }, wait);
}
scanHooks.startAutoPoll = startAutoPoll;

// The window got focus: a slow (unfocused) poll waiting to run comes forward, respecting any active
// failure backoff so focusing never hammers a failing API. A refresh in flight schedules itself.
export function onWindowFocus() {
  if (!state.autoPollTimer || !canAutoPoll()) return;
  const base = (state.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3000) * 2 ** state.pollFailures;
  const since = Date.now() - state.lastRefreshAt;
  scanHooks.startAutoPoll(Math.max(0, base - since));
}

export function stopAutoPoll() {
  pollGeneration++;
  if (state.autoPollTimer) {
    clearTimeout(state.autoPollTimer);
    state.autoPollTimer = null;
  }
}

export function stopScanController() {
  stopAutoPoll();
  scanGeneration++;
  prefetchedScan = null;
  state.isScanning = false;
  stopProfileWatch?.();
  leaveWalletMode();
}

/* ── Collapse ────────────────────────────────────────────────── */

// The collapsed state is shared by every tab through extension storage (src/runtime/listeners.js)
export function setCollapsed(collapsed, { persist = true } = {}) {
  const s = state;
  s.isCollapsed = !!collapsed;
  if (persist) {
    // Not saved only when the extension was reloaded: this tab still folds, the others don't follow
    extStorage.set({ [KEYS.widgetCollapsed]: s.isCollapsed }).catch(() => {});
  }
  paintCollapsed(s.isCollapsed);

  if (s.isCollapsed) {
    if (s.isFilterMenuOpen) closeFilterModal();
    // Settings stays open: it doesn't depend on the pool view, and the gear works while collapsed
    if (s.isNotificationsOpen) closeNotificationsModal();
    stopAutoPoll();
  } else {
    // Data may be stale after being collapsed: refresh right away, then keep polling
    scanHooks.startAutoPoll(0);
  }
}

export function toggleCollapse() {
  state.autoCollapsed = false; // a manual choice wins over the automatic one
  setCollapsed(!state.isCollapsed);
}

/* ── Scan (single-flight) ────────────────────────────────────── */

// A new token (or leaving one): forget its data, filters and per-token choices
function resetTokenSession({ closeAllModals = false } = {}) {
  const s = state;
  stopAutoPoll();
  s.pollFailures = 0;
  s.notifyDraft = null;
  s.currentTokenMint = null;
  s.currentTokenSymbol = null;
  s.currentTokenName = null;
  s.cachedAllPools = [];
  s.cachedMarketCap = null;
  s.cachedCoingeckoData = false;
  s.cachedRugCheck = null;
  s.rugGateDismissedMint = null;
  s.isRugDrawerOpen = false;
  s.lastPayloadSeq = 0;
  s.deferredResult = null;
  resetFilterState();
  syncFilterDot();
  if (s.isFilterMenuOpen) closeFilterModal();
  if (closeAllModals) {
    if (s.isSettingsOpen) closeSettingsModal();
    if (s.isNotificationsOpen) closeNotificationsModal();
  }
}

// The error screen's Retry: a cleared currentMint makes scan() reset the token session and fetch again
function retryScan() {
  state.currentMint = null;
  scan();
}

// A wallet or profile page: the main window shows the wallet's LP history (src/scan/wallet.js)
function showWallet(wallet, { closeAllModals, navigated }) {
  const s = state;
  const isNewWallet = s.mode !== "wallet" || s.wallet !== wallet;
  // Drops a token scan still in flight
  scanGeneration++;
  s.isScanning = false;
  if (isNewWallet) {
    s.currentMint = null;
    resetTokenSession({ closeAllModals });
  }
  // Set before the widget is built, so it is never painted at the token views' size first
  s.mode = "wallet";
  if (!s.widgetEl?.isConnected) createWidget();
  // Folded by MetAgent on a page without a token: open it again. Folded by the user: open it only
  // for another wallet opened inside the page, like a token (a page load keeps the saved state).
  if (s.autoCollapsed) {
    s.autoCollapsed = false;
    setCollapsed(false, { persist: false });
  } else if (navigated && isNewWallet && s.isCollapsed) {
    setCollapsed(false);
  }
  walletScan(wallet);
}

// A pump.fun profile addressed by name: its header renders after the URL changes, so watch the
// page until it shows the wallet, then scan again. One watch at a time (every scan() stops it,
// so leaving the page ends it too); gives up after a while.
const PUMP_PROFILE_WAIT_MS = 15000;
/** @type {(() => void) | null} */
let stopProfileWatch = null;
function watchPumpProfile(name, { navigated, url }) {
  stopProfileWatch?.();
  const root = document.body || document.documentElement;
  if (!root) return;
  const schedule = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  const cancel = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;
  /** @type {number | null} */
  let frameId = null;
  const check = () => {
    frameId = null;
    if (!isContextAlive()) {
      stop();
      return;
    }
    if (walletFromPumpProfile(document, name)) {
      stop();
      scan({ navigated, url });
    }
  };
  const observer = new MutationObserver(() => {
    if (frameId != null) return;
    frameId = schedule(check);
  });
  const timer = setTimeout(() => stop(), PUMP_PROFILE_WAIT_MS);
  function stop() {
    if (frameId != null) {
      cancel(frameId);
      frameId = null;
    }
    observer.disconnect();
    clearTimeout(timer);
    if (stopProfileWatch === stop) stopProfileWatch = null;
  }
  stopProfileWatch = stop;
  observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["alt"] });
}

/**
 * closeAllModals: also close settings/notifications when the token changes (URL navigation).
 * navigated: the URL changed inside the page (not the first scan after a page load).
 * url: the address to scan (the Navigation API knows it before window.location changes).
 * @param {{ closeAllModals?: boolean, navigated?: boolean, url?: string }} [opts]
 */
export async function scan({ closeAllModals = false, navigated = false, url = undefined } = {}) {
  const s = state;
  const href = url || window.location.href;
  stopProfileWatch?.();
  const profileName = pumpProfileName(href);
  const wallet = extractWalletFromURL(href) || (profileName && walletFromPumpProfile(document, profileName));
  // Not rendered yet: carry on as a page without a token until the header shows the wallet
  if (profileName && !wallet) watchPumpProfile(profileName, { navigated, url: href });
  if (wallet) {
    showWallet(wallet, { closeAllModals, navigated });
    return;
  }
  if (s.mode === "wallet") leaveWalletMode();
  const mint = extractAddressesFromURL(href)[0] || null;
  let reopen = false;

  // Switching or leaving a token: reset filters and cached pool data. Clearing currentMint
  // also makes an in-flight scan drop its result (it no longer matches).
  if (mint !== s.currentMint) {
    // Opening another token in this page: show it, even if the user folded the widget on the last one.
    // A page load keeps the saved collapsed state.
    reopen = navigated && !!mint && s.isCollapsed && !s.autoCollapsed;
    s.currentMint = null;
    resetTokenSession({ closeAllModals });
  } else if (mint && (s.isScanning || (s.cachedAllPools.length > 0 && s.widgetEl && $("metagent-content")?.firstChild))) {
    // Same token: already being scanned, or already rendered with cached pools
    return;
  }

  // A new scan replaces any scan still in flight (its result is dropped when it arrives)
  const gen = ++scanGeneration;

  if (!mint) {
    s.isScanning = false;
    if (s.widgetEl) {
      const otherChain = detectOtherChain(href);
      scanHooks.setStatus(otherChain ? `${otherChain.toUpperCase()} token` : "No token", "idle");
      showLoading(false);
      scanHooks.renderNoPools(null, null, null, otherChain);
    }
    // Not a token page: fold the widget away (this tab only, not saved)
    if (!s.isCollapsed) {
      s.autoCollapsed = true;
      setCollapsed(true, { persist: false });
    }
    return;
  }

  const pre = prefetchedScan;
  prefetchedScan = null;
  const usePrefetch = pre && pre.mint === mint && pre.url === href;
  const addressKind = usePrefetch ? pre.addressKind : detectAddressKindFromURL(mint, href);

  s.isScanning = true;
  s.currentMint = mint;
  s.currentAddressKind = addressKind;
  s.scanStartedAt = usePrefetch ? pre.startedAt : performance.now();
  s.dexListingWaitUntil = Date.now() + DEX_LISTING_WAIT_MS;

  // Send the request first (or adopt the document_start prefetch); building the widget and skeleton overlaps it
  const request = usePrefetch
    ? pre.promise.then((settled) => {
        if (settled.ok) return settled.value;
        throw settled.error;
      })
    : fetchAllMeteoraPools(mint, { addressKind, fast: true });

  if (!s.widgetEl?.isConnected) {
    createWidget();
  }

  // Only show loading if no pools are currently displayed
  if (!s.cachedAllPools || s.cachedAllPools.length === 0) {
    showLoading(true);
  }
  scanHooks.setStatus("Loading", "loading");

  // Token page again: reopen the widget if we were the ones who folded it
  if (s.autoCollapsed) {
    s.autoCollapsed = false;
    setCollapsed(false, { persist: false });
  } else if (reopen) {
    // Saved like a hotkey expand, so a reload and the other tabs agree
    setCollapsed(false);
  }

  try {
    const result = await request;

    // If user navigated away during fetch, ignore results
    if (gen !== scanGeneration || mint !== s.currentMint) return;
    logScanTiming(result);

    applyPoolsResult(result, mint);
    s.lastRefreshAt = Date.now();
    scanHooks.startAutoPoll();
  } catch (err) {
    if (gen !== scanGeneration || mint !== s.currentMint) return;
    console.error("[MetAgent] Scan error:", err);
    renderError(err.message || "Network error", { onRetry: retryScan });
    scanHooks.setStatus(err.message || "Network error", "error");
    // Keep polling (with backoff): a timed-out scan is often still running in the background,
    // and the next poll joins it, so the error screen is replaced as soon as data arrives
    s.pollFailures = Math.min(s.pollFailures + 1, 4);
    scanHooks.startAutoPoll();
  } finally {
    if (gen === scanGeneration) {
      s.isScanning = false;
      showLoading(false);
    }
  }
}
