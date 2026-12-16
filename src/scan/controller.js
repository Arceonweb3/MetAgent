// Scan controller: active token scan, 1.5s/6s live poll, backoff & collapse state
import { isContextAlive, KEYS } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { $ } from "../ui/shadow.js";
import { state, resetFilterState } from "../state.js";
import { extractAddressesFromURL, detectAddressKindFromURL, detectOtherChain, extractWalletFromURL, pumpProfileName, walletFromPumpProfile } from "../url.js";
import { setStatus, showLoading, syncFilterDot } from "../widget/controls.js";
import { createWidget, paintCollapsed } from "../widget/shell.js";
import { renderPoolsView, renderNoPools, renderError } from "../cards/render.js";
import { closeFilterModal } from "../filter/events.js";
import { normalizePoolsPayload, fetchAllMeteoraPools } from "./payload.js";
import { walletScan, leaveWalletMode } from "./wallet.js";

const POLL_INTERVAL_MS = 1500, UNFOCUSED_SLOWDOWN = 4, DEX_LISTING_WAIT_MS = 30000, PUMP_PROFILE_WAIT_MS = 15000;
let pollGeneration = 0, scanGeneration = 0, refreshGeneration = 0;
/** @type {{ url: string, mint: string, addressKind: string, startedAt: number, promise: Promise<{ ok: boolean, value?: any, error?: any }> } | null} */
let prefetchedScan = null;
/** @type {(() => void) | null} */
let stopProfileWatch = null;

export function prefetchScan(href = window.location.href) {
  prefetchedScan = null;
  if (extractWalletFromURL(href) || pumpProfileName(href)) return;
  const mint = extractAddressesFromURL(href)[0] || null;
  if (!mint) return;
  const addressKind = detectAddressKindFromURL(mint, href);
  prefetchedScan = {
    url: href, mint, addressKind, startedAt: performance.now(),
    promise: fetchAllMeteoraPools(mint, { addressKind, fast: true }).then((v) => ({ ok: true, value: v }), (e) => ({ ok: false, error: e })),
  };
}

/** @type {{ renderPoolsView: typeof renderPoolsView, renderNoPools: typeof renderNoPools, setStatus: typeof setStatus, startAutoPoll: (delay?: number) => void }} */
export const scanHooks = { renderPoolsView, renderNoPools, setStatus, startAutoPoll: () => {} };

export function applyPoolsResult(result, requestedMint) {
  const s = state;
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

  if (!pools.length) {
    if (result.partial) {
      renderError("DexScreener or Meteora didn't answer, so this token may still have pools.", { onRetry: retryScan });
      scanHooks.setStatus("Pool sources unavailable", "error");
    } else {
      scanHooks.renderNoPools(s.currentTokenMint, s.currentTokenSymbol, s.currentTokenName);
      scanHooks.setStatus("No pools", "idle");
    }
    return;
  }
  scanHooks.renderPoolsView();
  scanHooks.setStatus("Active", "success");
}

function acceptAsyncResult(result, mint) {
  logScanTiming(result);
  applyPoolsResult(result, mint);
  state.lastRefreshAt = Date.now();
  if (!state.autoPollTimer) scanHooks.startAutoPoll();
}

export function receivePoolsPush(msg) {
  const s = state;
  if (!msg?.data || !s.currentMint || msg.requestedAddr !== s.currentMint) return;
  const result = normalizePoolsPayload(msg.data);
  if (!result) return;
  const floorSeq = Math.max(s.lastPayloadSeq || 0, s.deferredResult?.result?.seq || 0);
  if ((result.seq && result.seq <= floorSeq) || (result.partial && (result.pools.length < s.cachedAllPools.length || !result.pools.length))) return;
  if (s.isFilterMenuOpen) { s.deferredResult = { result, mint: s.currentMint }; return; }
  acceptAsyncResult(result, s.currentMint);
}

export function applyDeferredResult() {
  const s = state, deferred = s.deferredResult;
  s.deferredResult = null;
  if (deferred && deferred.mint === s.currentMint) acceptAsyncResult(deferred.result, s.currentMint);
}

function logScanTiming(result) {
  if (!state.scanStartedAt) return;
  console.debug(`[MetAgent] ${result.pools.length} pools in ${Math.round(performance.now() - state.scanStartedAt)}ms (${result.stale ? "cached" : "fresh"})`);
  if (!result.stale) state.scanStartedAt = 0;
}

async function refreshLive() {
  const s = state;
  if (s.isScanning || s.isRefreshing || !s.currentMint) return;
  const gen = ++refreshGeneration, targetAddr = s.currentMint;
  const addressKind = s.currentTokenMint === targetAddr ? "mint" : (s.currentAddressKind || "unknown");
  s.isRefreshing = true;
  try {
    const result = await fetchAllMeteoraPools(targetAddr, { addressKind, fast: false });
    if (gen !== refreshGeneration || targetAddr !== s.currentMint) return;
    if (!result || (result.partial && (result.pools.length < s.cachedAllPools.length || !result.pools.length))) {
      throw new Error("Incomplete data (rate limited or offline)");
    }
    s.pollFailures = 0;
    applyPoolsResult(result, targetAddr);
  } catch (err) {
    if (gen !== refreshGeneration || targetAddr !== s.currentMint) return;
    s.pollFailures = Math.min(s.pollFailures + 1, 4);
    const msg = err?.message || String(err);
    console.warn("[MetAgent] Refresh failed:", msg);
    if (s.pollFailures >= 2) scanHooks.setStatus(`Auto-refresh failing: ${msg}`, "error");
  } finally {
    if (gen === refreshGeneration) { s.isRefreshing = false; if (targetAddr === s.currentMint) s.lastRefreshAt = Date.now(); }
  }
}

const canAutoPoll = () => !state.isCollapsed && !document.hidden && !!state.currentMint;

/** @param {number} [delay] */
export function startAutoPoll(delay) {
  stopAutoPoll();
  if (!canAutoPoll()) return;
  const s = state, gen = pollGeneration;
  const base = (s.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3000) * (document.hasFocus() ? 1 : UNFOCUSED_SLOWDOWN);
  const wait = delay ?? base * 2 ** s.pollFailures;
  s.autoPollTimer = setTimeout(async () => {
    s.autoPollTimer = null;
    if (!isContextAlive()) return;
    if (!s.isFilterMenuOpen && !s.isScanning) await refreshLive();
    if (gen === pollGeneration) scanHooks.startAutoPoll();
  }, wait);
}
scanHooks.startAutoPoll = startAutoPoll;

export function onWindowFocus() {
  if (!state.autoPollTimer || !canAutoPoll()) return;
  const base = (state.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3000) * 2 ** state.pollFailures;
  scanHooks.startAutoPoll(Math.max(0, base - (Date.now() - state.lastRefreshAt)));
}

export function stopAutoPoll() {
  pollGeneration++;
  if (state.autoPollTimer) { clearTimeout(state.autoPollTimer); state.autoPollTimer = null; }
}

export function stopScanController() {
  stopAutoPoll(); scanGeneration++; refreshGeneration++;
  prefetchedScan = null;
  state.isScanning = false;
  state.isRefreshing = false;
  stopProfileWatch?.();
  leaveWalletMode();
}

export function setCollapsed(collapsed, { persist = true } = {}) {
  const s = state;
  s.isCollapsed = !!collapsed;
  if (persist) extStorage.set({ [KEYS.widgetCollapsed]: s.isCollapsed }).catch(() => {});
  paintCollapsed(s.isCollapsed);
  if (s.isCollapsed) { if (s.isFilterMenuOpen) closeFilterModal(); stopAutoPoll(); }
  else scanHooks.startAutoPoll(0);
}

export function toggleCollapse() { state.autoCollapsed = false; setCollapsed(!state.isCollapsed); }

function resetTokenSession() {
  const s = state;
  stopAutoPoll(); refreshGeneration++;
  Object.assign(s, {
    isRefreshing: false, pollFailures: 0, notifyDraft: null, currentTokenMint: null,
    currentTokenSymbol: null, currentTokenName: null, cachedAllPools: [], cachedMarketCap: null,
    cachedCoingeckoData: false, cachedRugCheck: null, rugGateDismissedMint: null,
    isRugDrawerOpen: false, lastPayloadSeq: 0, deferredResult: null,
  });
  resetFilterState(); syncFilterDot();
  if (s.isFilterMenuOpen) closeFilterModal();
}

function retryScan() { state.currentMint = null; scan(); }

function showWallet(wallet, { navigated }) {
  const s = state, isNewWallet = s.mode !== "wallet" || s.wallet !== wallet;
  scanGeneration++;
  s.isScanning = false;
  if (isNewWallet) { s.currentMint = null; resetTokenSession(); }
  s.mode = "wallet";
  if (!s.widgetEl?.isConnected) createWidget();
  if (s.autoCollapsed) { s.autoCollapsed = false; setCollapsed(false, { persist: false }); }
  else if (navigated && isNewWallet && s.isCollapsed) setCollapsed(false);
  walletScan(wallet);
}

function watchPumpProfile(name, { navigated, url }) {
  stopProfileWatch?.();
  const root = document.body || document.documentElement;
  if (!root) return;
  const schedule = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  const cancel = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;
  let frameId = /** @type {number | null} */ (null);
  const stop = () => {
    if (frameId != null) { cancel(frameId); frameId = null; }
    observer.disconnect();
    clearTimeout(timer);
    if (stopProfileWatch === stop) stopProfileWatch = null;
  };
  const observer = new MutationObserver(() => {
    frameId ??= schedule(() => {
      frameId = null;
      if (!isContextAlive()) stop();
      else if (walletFromPumpProfile(document, name)) { stop(); scan({ navigated, url }); }
    });
  });
  const timer = setTimeout(stop, PUMP_PROFILE_WAIT_MS);
  stopProfileWatch = stop;
  observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["alt"] });
}

/** @param {{ navigated?: boolean, url?: string }} [opts] */
export async function scan({ navigated = false, url = undefined } = {}) {
  const s = state, href = url || window.location.href;
  stopProfileWatch?.();
  const profileName = pumpProfileName(href);
  const wallet = extractWalletFromURL(href) || (profileName && walletFromPumpProfile(document, profileName));
  if (profileName && !wallet) watchPumpProfile(profileName, { navigated, url: href });
  if (wallet) { showWallet(wallet, { navigated }); return; }
  if (s.mode === "wallet") leaveWalletMode();

  const mint = extractAddressesFromURL(href)[0] || null;
  let reopen = false;
  if (mint !== s.currentMint) {
    reopen = navigated && !!mint && s.isCollapsed && !s.autoCollapsed;
    s.currentMint = null;
    resetTokenSession();
  } else if (mint && (s.isScanning || (s.cachedAllPools.length > 0 && s.widgetEl && $("metagent-content")?.firstChild))) {
    return;
  }

  const gen = ++scanGeneration;
  if (!mint) {
    s.isScanning = false;
    if (s.widgetEl) {
      const otherChain = detectOtherChain(href);
      scanHooks.setStatus(otherChain ? `${otherChain.toUpperCase()} token` : "No token", "idle");
      showLoading(false);
      scanHooks.renderNoPools(null, null, null, otherChain);
    }
    if (!s.isCollapsed) { s.autoCollapsed = true; setCollapsed(true, { persist: false }); }
    return;
  }

  const pre = prefetchedScan; prefetchedScan = null;
  const usePrefetch = pre && pre.mint === mint && pre.url === href;
  const addressKind = usePrefetch ? pre.addressKind : detectAddressKindFromURL(mint, href);

  Object.assign(s, {
    isScanning: true, currentMint: mint, currentAddressKind: addressKind,
    scanStartedAt: usePrefetch ? pre.startedAt : performance.now(),
    dexListingWaitUntil: Date.now() + DEX_LISTING_WAIT_MS,
  });

  const request = usePrefetch
    ? pre.promise.then((settled) => { if (settled.ok) return settled.value; throw settled.error; })
    : fetchAllMeteoraPools(mint, { addressKind, fast: true });

  if (!s.widgetEl?.isConnected) createWidget();
  if (!s.cachedAllPools?.length) showLoading(true);
  scanHooks.setStatus("Loading", "loading");
  if (s.autoCollapsed) { s.autoCollapsed = false; setCollapsed(false, { persist: false }); }
  else if (reopen) setCollapsed(false);

  try {
    const result = await request;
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
    s.pollFailures = Math.min(s.pollFailures + 1, 4);
    scanHooks.startAutoPoll();
  } finally {
    if (gen === scanGeneration) { s.isScanning = false; showLoading(false); }
  }
}
