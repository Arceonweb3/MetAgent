/* ──────────────────────────────────────────────────────────────
   MetAgent — Scan controller
   What the main window is doing: scanning the token in the URL,
   refreshing it every 1.5s (live poll; 6s while its window isn't
   focused), or paused (collapsed, tab hidden, filter window open). Results from the background are
   applied here, in order: a payload older than the one on screen
   is dropped (`seq`), an incomplete one never replaces better data.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const POLL_INTERVAL_MS = 1500;
  // A visible tab in a window you aren't using (another window in front, a second monitor) polls
  // 4× slower; it catches up as soon as its window gets focus (MetAgent.onWindowFocus)
  const UNFOCUSED_SLOWDOWN = 4;
  // How long a pool DexScreener hasn't listed yet shimmers in its DexScreener-only boxes.
  // After that they show "—": some pools are never listed.
  const DEX_LISTING_WAIT_MS = 30000;
  // Increases whenever polling stops, so a poll that was already waiting doesn't reschedule itself
  let pollGeneration = 0;
  // Increases with every scan, so only the newest one may touch the loading state
  let scanGeneration = 0;

  /* ── Results ─────────────────────────────────────────────────── */

  // Stores a fetchAllMeteoraPools() result in state and renders it (used by scan, polls and pushes)
  MetAgent.applyPoolsResult = function(result, requestedMint) {
    const s = MetAgent.state;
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
    s.cachedRugCheck = rugCheck || null;

    if (pools.length === 0) {
      // A source didn't answer (timeout, 429, 5xx): "no pools" would be a guess, and its Create
      // links could lead to a duplicate pool. Polling goes on and replaces this once they answer.
      if (result.partial) {
        MetAgent.renderError("DexScreener or Meteora didn't answer, so this token may still have pools.", { onRetry: retryScan });
        MetAgent.setStatus("Pool sources unavailable", "error");
        return;
      }
      MetAgent.renderNoPools(s.currentTokenMint, s.currentTokenSymbol, s.currentTokenName);
      MetAgent.setStatus("No pools", "idle");
      return;
    }
    MetAgent.renderPoolsView();
    MetAgent.setStatus("Active", "success");
  };

  // A POOLS_ENRICHED push from the background: the fresh result after a cached answer
  MetAgent.receivePoolsPush = function(msg) {
    const s = MetAgent.state;
    if (!msg?.data || !s.currentMint || msg.requestedAddr !== s.currentMint) return;
    const result = MetAgent.normalizePoolsPayload(msg.data);
    if (!result) return;
    if (result.partial && result.pools.length < s.cachedAllPools.length) return;
    // Don't re-render under the open filter window: keep the update for when it closes
    if (s.isFilterMenuOpen) {
      s.deferredResult = { result, mint: s.currentMint };
      return;
    }
    logScanTiming(result);
    MetAgent.applyPoolsResult(result, s.currentMint);
    if (!s.autoPollTimer) MetAgent.startAutoPoll();
  };

  // Shows the update that arrived while the filter window was open (runs when it closes)
  MetAgent.applyDeferredResult = function() {
    const s = MetAgent.state;
    const deferred = s.deferredResult;
    s.deferredResult = null;
    if (!deferred || deferred.mint !== s.currentMint) return;
    logScanTiming(deferred.result);
    MetAgent.applyPoolsResult(deferred.result, s.currentMint);
    if (!s.autoPollTimer) MetAgent.startAutoPoll();
  };

  // Time from the token click (scan start) to the cached and the fresh result, in the page console
  // (Verbose level). The clock stops at the fresh one.
  function logScanTiming(result) {
    const s = MetAgent.state;
    if (!s.scanStartedAt) return;
    const ms = Math.round(performance.now() - s.scanStartedAt);
    console.debug(`[MetAgent] ${result.pools.length} pools in ${ms}ms (${result.stale ? "cached" : "fresh"})`);
    if (!result.stale) s.scanStartedAt = 0;
  }

  /* ── Live refresh & 1.5-second auto-poll ────────────────────── */

  // Silent background refresh of the active token (driven by the auto-poll below)
  MetAgent.refreshLive = async function() {
    const s = MetAgent.state;
    if (s.isScanning || s.isRefreshing || !s.currentMint) return;

    s.isRefreshing = true;

    const targetAddr = s.currentMint;
    const urlAddr = MetAgent.extractAddressesFromURL()[0];
    const addressKind = urlAddr === targetAddr
      ? MetAgent.detectAddressKindFromURL(targetAddr)
      : (s.currentTokenMint === targetAddr ? "mint" : "unknown");
    try {
      const result = await MetAgent.fetchAllMeteoraPools(targetAddr, { addressKind, fast: false });
      // Abort if user navigated to a different token while request was in-flight
      if (targetAddr !== s.currentMint) return;

      // A rate-limited or failed request returns fewer pools: keep showing the last good data
      if (result.partial && result.pools.length < s.cachedAllPools.length) {
        throw new Error("Incomplete data (rate limited or offline)");
      }

      s.pollFailures = 0;
      MetAgent.applyPoolsResult(result, targetAddr);
    } catch (err) {
      s.pollFailures = Math.min(s.pollFailures + 1, 4);
      console.warn("[MetAgent] Refresh failed:", err.message);
      // One failed poll is noise (the old data stays on screen); repeated failures are worth showing
      if (s.pollFailures >= 2) MetAgent.setStatus(`Auto-refresh failing: ${err.message}`, "error");
    } finally {
      s.isRefreshing = false;
      s.lastRefreshAt = Date.now();
    }
  };

  function canAutoPoll() {
    const s = MetAgent.state;
    return !s.isCollapsed && !document.hidden && !!s.currentMint;
  }

  // Self-scheduling poll: the next refresh is only scheduled after the previous one finished,
  // so requests never overlap. Every 1.5s with pools (3s without), 4× that while the window isn't
  // focused; failures double the wait up to 4 times: 1.5s → 3s → 6s → 12s → 24s.
  // document.hasFocus() stays true while focus is in one of the page's iframes (DexScreener's chart).
  MetAgent.startAutoPoll = function(delay) {
    MetAgent.stopAutoPoll();
    if (!canAutoPoll()) return;
    const s = MetAgent.state;
    const gen = pollGeneration;
    const baseInterval = (s.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3000) * (document.hasFocus() ? 1 : UNFOCUSED_SLOWDOWN);
    // pollFailures stops at 4 (refreshLive, scan), so the wait tops out at 16 × the base interval
    const wait = delay ?? baseInterval * 2 ** s.pollFailures;

    s.autoPollTimer = setTimeout(async () => {
      s.autoPollTimer = null;
      // The extension was reloaded: this copy is orphaned, stop for good
      if (!MetAgent.isContextAlive()) return;
      // Don't refresh under an open filter window or during a scan, but keep the loop alive
      if (!s.isFilterMenuOpen && !s.isScanning) {
        await MetAgent.refreshLive();
      }
      if (gen === pollGeneration) MetAgent.startAutoPoll();
    }, wait);
  };

  // The window got focus: a slow (unfocused) poll waiting to run comes forward, so the data is at most
  // one normal interval old. A refresh in flight schedules the next one at the normal pace itself.
  MetAgent.onWindowFocus = function() {
    if (!MetAgent.state.autoPollTimer || !canAutoPoll()) return;
    const since = Date.now() - MetAgent.state.lastRefreshAt;
    MetAgent.startAutoPoll(Math.max(0, POLL_INTERVAL_MS - since));
  };

  MetAgent.stopAutoPoll = function() {
    pollGeneration++;
    if (MetAgent.state.autoPollTimer) {
      clearTimeout(MetAgent.state.autoPollTimer);
      MetAgent.state.autoPollTimer = null;
    }
  };

  /* ── Collapse ────────────────────────────────────────────────── */

  // The collapsed state is shared by every tab through extension storage (src/runtime/listeners.js)
  MetAgent.setCollapsed = function(collapsed, { persist = true } = {}) {
    const s = MetAgent.state;
    s.isCollapsed = !!collapsed;
    if (persist) {
      // Not saved only when the extension was reloaded: this tab still folds, the others don't follow
      MetAgent.extStorage.set({ [MetAgent.KEYS.widgetCollapsed]: s.isCollapsed }).catch(() => {});
    }
    MetAgent.paintCollapsed(s.isCollapsed);

    if (s.isCollapsed) {
      if (s.isFilterMenuOpen) MetAgent.closeFilterModal();
      // Settings stays open: it doesn't depend on the pool view, and the gear works while collapsed
      if (s.isNotificationsOpen) MetAgent.closeNotificationsModal();
      MetAgent.stopAutoPoll();
    } else {
      // Data may be stale after being collapsed: refresh right away, then keep polling
      MetAgent.startAutoPoll(0);
    }
  };

  MetAgent.toggleCollapse = function() {
    MetAgent.state.autoCollapsed = false; // a manual choice wins over the automatic one
    MetAgent.setCollapsed(!MetAgent.state.isCollapsed);
  };

  /* ── Scan (single-flight) ────────────────────────────────────── */

  // A new token (or leaving one): forget its data, filters and per-token choices
  function resetTokenSession({ closeAllModals = false } = {}) {
    const s = MetAgent.state;
    MetAgent.stopAutoPoll();
    s.pollFailures = 0;
    s.notifyDraft = null;
    s.currentTokenMint = null;
    s.currentTokenSymbol = null;
    s.currentTokenName = null;
    s.cachedAllPools = [];
    s.cachedMarketCap = null;
    s.cachedRugCheck = null;
    s.rugGateDismissedMint = null;
    s.isRugDrawerOpen = false;
    s.lastPayloadSeq = 0;
    s.deferredResult = null;
    MetAgent.resetFilterState();
    MetAgent.syncFilterDot();
    if (s.isFilterMenuOpen) MetAgent.closeFilterModal();
    if (closeAllModals) {
      if (s.isSettingsOpen) MetAgent.closeSettingsModal();
      if (s.isNotificationsOpen) MetAgent.closeNotificationsModal();
    }
  }

  // The error screen's Retry: a cleared currentMint makes scan() reset the token session and fetch again
  function retryScan() {
    MetAgent.state.currentMint = null;
    MetAgent.scan();
  }

  // A wallet or profile page: the main window shows the wallet's LP history (src/scan/wallet.js)
  function showWallet(wallet, { closeAllModals, navigated }) {
    const s = MetAgent.state;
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
    if (!s.widgetEl?.isConnected) MetAgent.createWidget();
    // Folded by MetAgent on a page without a token: open it again. Folded by the user: open it only
    // for another wallet opened inside the page, like a token (a page load keeps the saved state).
    if (s.autoCollapsed) {
      s.autoCollapsed = false;
      MetAgent.setCollapsed(false, { persist: false });
    } else if (navigated && isNewWallet && s.isCollapsed) {
      MetAgent.setCollapsed(false);
    }
    MetAgent.walletScan(wallet);
  }

  // A pump.fun profile addressed by name: its header renders after the URL changes, so watch the
  // page until it shows the wallet, then scan again. One watch at a time (every scan() stops it,
  // so leaving the page ends it too); gives up after a while.
  const PUMP_PROFILE_WAIT_MS = 15000;
  let stopProfileWatch = null;
  function watchPumpProfile(name, { navigated, url }) {
    stopProfileWatch?.();
    const observer = new MutationObserver(() => {
      if (MetAgent.walletFromPumpProfile(document, name)) {
        stop();
        MetAgent.scan({ navigated, url });
      }
    });
    const timer = setTimeout(() => stop(), PUMP_PROFILE_WAIT_MS);
    function stop() {
      observer.disconnect();
      clearTimeout(timer);
      if (stopProfileWatch === stop) stopProfileWatch = null;
    }
    stopProfileWatch = stop;
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["alt"] });
  }

  // closeAllModals: also close settings/notifications when the token changes (URL navigation).
  // navigated: the URL changed inside the page (not the first scan after a page load).
  // url: the address to scan (the Navigation API knows it before window.location changes).
  MetAgent.scan = async function({ closeAllModals = false, navigated = false, url } = {}) {
    const s = MetAgent.state;
    const href = url || window.location.href;
    stopProfileWatch?.();
    const profileName = MetAgent.pumpProfileName(href);
    const wallet = MetAgent.extractWalletFromURL(href) || (profileName && MetAgent.walletFromPumpProfile(document, profileName));
    // Not rendered yet: carry on as a page without a token until the header shows the wallet
    if (profileName && !wallet) watchPumpProfile(profileName, { navigated, url: href });
    if (wallet) {
      showWallet(wallet, { closeAllModals, navigated });
      return;
    }
    if (s.mode === "wallet") MetAgent.leaveWalletMode();
    const mint = MetAgent.extractAddressesFromURL(href)[0] || null;
    let reopen = false;

    // Switching or leaving a token: reset filters and cached pool data. Clearing currentMint
    // also makes an in-flight scan drop its result (it no longer matches).
    if (mint !== s.currentMint) {
      // Opening another token in this page: show it, even if the user folded the widget on the last one.
      // A page load keeps the saved collapsed state.
      reopen = navigated && !!mint && s.isCollapsed && !s.autoCollapsed;
      s.currentMint = null;
      resetTokenSession({ closeAllModals });
    } else if (mint && (s.isScanning || (s.cachedAllPools.length > 0 && s.widgetEl && MetAgent.$("metagent-content")?.firstChild))) {
      // Same token: already being scanned, or already rendered with cached pools
      return;
    }

    // A new scan replaces any scan still in flight (its result is dropped when it arrives)
    const gen = ++scanGeneration;

    if (!mint) {
      s.isScanning = false;
      if (s.widgetEl) {
        const otherChain = MetAgent.detectOtherChain(href);
        MetAgent.setStatus(otherChain ? `${otherChain.toUpperCase()} token` : "No token", "idle");
        MetAgent.showLoading(false);
        MetAgent.renderNoPools(null, null, null, otherChain);
      }
      // Not a token page: fold the widget away (this tab only, not saved)
      if (!s.isCollapsed) {
        s.autoCollapsed = true;
        MetAgent.setCollapsed(true, { persist: false });
      }
      return;
    }

    s.isScanning = true;
    s.currentMint = mint;
    s.scanStartedAt = performance.now();
    s.dexListingWaitUntil = Date.now() + DEX_LISTING_WAIT_MS;

    // Send the request first; building the widget and the skeleton happens while it travels
    const request = MetAgent.fetchAllMeteoraPools(mint, {
      addressKind: MetAgent.detectAddressKindFromURL(mint, href),
      fast: true,
    });

    if (!s.widgetEl?.isConnected) {
      MetAgent.createWidget();
    }

    // Only show loading if no pools are currently displayed
    if (!s.cachedAllPools || s.cachedAllPools.length === 0) {
      MetAgent.showLoading(true);
    }
    MetAgent.setStatus("Loading", "loading");

    // Token page again: reopen the widget if we were the ones who folded it
    if (s.autoCollapsed) {
      s.autoCollapsed = false;
      MetAgent.setCollapsed(false, { persist: false });
    } else if (reopen) {
      // Saved like a hotkey expand, so a reload and the other tabs agree
      MetAgent.setCollapsed(false);
    }

    try {
      const result = await request;

      // If user navigated away during fetch, ignore results
      if (gen !== scanGeneration || mint !== s.currentMint) return;
      logScanTiming(result);

      MetAgent.applyPoolsResult(result, mint);
      s.lastRefreshAt = Date.now();
      MetAgent.startAutoPoll();
    } catch (err) {
      if (gen !== scanGeneration || mint !== s.currentMint) return;
      console.error("[MetAgent] Scan error:", err);
      MetAgent.renderError(err.message || "Network error", { onRetry: retryScan });
      MetAgent.setStatus(err.message || "Network error", "error");
      // Keep polling (with backoff): a timed-out scan is often still running in the background,
      // and the next poll joins it, so the error screen is replaced as soon as data arrives
      s.pollFailures = Math.min(s.pollFailures + 1, 4);
      MetAgent.startAutoPoll();
    } finally {
      if (gen === scanGeneration) {
        s.isScanning = false;
        MetAgent.showLoading(false);
      }
    }
  };
})();
