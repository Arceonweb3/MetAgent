/* ──────────────────────────────────────────────────────────────
   MetAgent — Main Content Script & Lifecycle Controller
   Assembles the modular components, mounts the floating widget,
   monitors URL changes, and coordinates single-flight scans.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(() => {
  "use strict";

  // Prevent double-injection within the same JS execution realm.
  // This must run before the DOM cleanup below, or a second injection would remove the live widget.
  if (window.__METAGENT_INJECTED__) return;
  window.__METAGENT_INJECTED__ = true;

  // Remove widgets left behind by an older copy of the script (e.g. after the extension was reloaded)
  try {
    document.querySelectorAll("#metagent-widget, [id^='metagent-'][class~='metagent-modal-overlay']").forEach((el) => el.remove());
  } catch {}

  const POLL_INTERVAL_MS = 1500;
  const POLL_MAX_INTERVAL_MS = 60000;
  const COLLAPSED_KEY = "metagent_widget_collapsed";
  let pollGeneration = 0;
  // Increases with every scan, so only the newest one may touch the loading state
  let scanGeneration = 0;

  // False once the extension was reloaded or removed: this copy of the script is orphaned
  MetAgent.isContextAlive = function() {
    try {
      return !!MetAgent.extApi?.runtime?.id;
    } catch {
      return false;
    }
  };

  function stopAllTimers() {
    MetAgent.stopAutoPoll();
    if (MetAgent.state.scanInterval) {
      clearInterval(MetAgent.state.scanInterval);
      MetAgent.state.scanInterval = null;
    }
  }

  MetAgent.createWidget = function() {
    try {
      const existing = document.querySelectorAll("#metagent-widget, [id^='metagent-widget']");
      existing.forEach((el) => el.remove());
    } catch {}

    const el = document.createElement("div");
    el.id = "metagent-widget";
    el.innerHTML = `
      <div class="metagent-header" id="metagent-header" title="Drag to reposition widget">
        <div class="metagent-brand">
          <img class="metagent-logo-img" src="${MetAgent.METAGENT_LOGO_BASE64}" width="15" height="15" alt="MetAgent" />
          <span class="metagent-title">MetAgent</span>
        </div>
        <div class="metagent-header-actions">
          <span class="metagent-status" id="metagent-status"></span>
          <!-- Separate Filter Menu Button with active dot -->
          <button class="metagent-btn-icon" id="metagent-btn-filter" title="Filter &amp; Sort Pools">
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
              <path d="M2 3.5h10M3.5 7h7M5.5 10.5h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <span class="metagent-filter-dot" id="metagent-filter-dot" style="display:none;"></span>
          </button>
          <!-- Notifications Button -->
          <button class="metagent-btn-icon" id="metagent-btn-notifications" title="Telegram Alerts &amp; Watchlist">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
            </svg>
          </button>
          <!-- Settings: strategies, wallet, backup, hotkeys. Collapsing is by hotkey only. -->
          <button class="metagent-btn-icon" id="metagent-btn-settings" title="Settings" aria-label="Settings">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="${MetAgent.GEAR_ICON_PATH}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
              <circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2"/>
            </svg>
          </button>
        </div>
      </div>

      <!-- Main Widget Body -->
      <div class="metagent-body" id="metagent-body">
        <div class="metagent-loading" id="metagent-loading" role="status" aria-label="Scanning for Meteora pools" style="display:none;">
          <div class="metagent-skel-card">
            <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
            <div class="metagent-skel-grid">${"<span class=\"metagent-skel metagent-skel-tile\"></span>".repeat(8)}</div>
          </div>
          <div class="metagent-skel-card">
            <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
            <div class="metagent-skel-grid">${"<span class=\"metagent-skel metagent-skel-tile\"></span>".repeat(8)}</div>
          </div>
        </div>
        <div class="metagent-content" id="metagent-content"></div>
      </div>
    `;

    MetAgent.paintTheme?.(el);
    document.body.appendChild(el);
    MetAgent.state.widgetEl = el;

    // Restore saved widget coordinates if present
    MetAgent.restoreWidgetPosition(el);

    // Initialize draggable window behavior
    MetAgent.setupDraggable(el, el.querySelector("#metagent-header"));

    // The modals are built when the browser is idle, so they don't delay the first scan.
    // Opening one before that builds it on demand (see the open*Modal functions).
    const buildModals = () => {
      if (!document.getElementById("metagent-modal-overlay")) MetAgent.createFilterModal();
      if (!document.getElementById("metagent-settings-overlay")) MetAgent.createSettingsModal();
      if (!document.getElementById("metagent-notifications-overlay")) MetAgent.createNotificationsModal();
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(buildModals, { timeout: 2000 });
    else setTimeout(buildModals, 300);

    // Attach header action listeners
    document.getElementById("metagent-btn-notifications")?.addEventListener("click", MetAgent.toggleNotificationsModal);
    document.getElementById("metagent-btn-filter")?.addEventListener("click", MetAgent.toggleFilterModal);
    document.getElementById("metagent-btn-settings")?.addEventListener("click", MetAgent.toggleSettingsModal);

    // Refresh tooltips with active shortcut keys
    MetAgent.updateHeaderTooltips();

    // Re-created widgets keep the shared collapsed state
    if (MetAgent.state.isCollapsed) MetAgent.setCollapsed(true, { persist: false });

    return el;
  };

  // (Draggable geometry and hotkey settings are modularized in src/widget/*.js)

  /* ── Shared result handling ─────────────────────────────────── */

  // Stores a fetchAllMeteoraPools() result in state and renders it (used by scan and the auto-poll)
  MetAgent.applyPoolsResult = function(result, requestedMint) {
    const s = MetAgent.state;
    // An update older than the data on screen (it arrived late, on another channel) is dropped
    if (result.seq && result.seq < s.lastPayloadSeq) return;
    if (result.seq) s.lastPayloadSeq = result.seq;
    s.deferredResult = null;
    const { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap, rugCheck } = result;
    s.currentTokenMint = tokenMint || requestedMint;
    s.currentTokenSymbol = tokenSymbol || s.currentTokenSymbol || null;
    s.currentTokenName = tokenName || s.currentTokenName || null;
    s.cachedAllPools = pools;
    s.cachedBenchmarkPrice = benchmarkPrice;
    s.cachedMarketCap = marketCap;
    s.cachedRugCheck = rugCheck || null;
    s.cachedRugPending = !rugCheck && !!result.rugPending;

    if (pools.length === 0) {
      MetAgent.renderNoPools(s.currentTokenMint, s.currentTokenSymbol, s.currentTokenName);
      MetAgent.setStatus("No pools", "idle");
      return;
    }
    MetAgent.renderPoolsView();
    MetAgent.setStatus("Active", "success");
  };

  // Shows the update that arrived while the filter modal was open (called when the modal closes)
  MetAgent.applyDeferredResult = function() {
    const s = MetAgent.state;
    const deferred = s.deferredResult;
    s.deferredResult = null;
    if (!deferred || deferred.mint !== s.currentMint) return;
    logScanTiming(deferred.result);
    MetAgent.applyPoolsResult(deferred.result, s.currentMint);
    if (!s.autoPollTimer) MetAgent.startAutoPoll();
  };

  /* ── Live Refresh & 1.5-Second Auto-Poll ────────────────────── */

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
    }
  };

  function canAutoPoll() {
    const s = MetAgent.state;
    return !s.isCollapsed && !document.hidden && !!s.currentMint;
  }

  // Self-scheduling poll: the next refresh is only scheduled after the previous one finished,
  // so requests never overlap. Every 1.5s with pools (3s without); failures double the wait
  // up to 4 times: 1.5s → 3s → 6s → 12s → 24s (3s → … → 48s without pools).
  MetAgent.startAutoPoll = function(delay) {
    MetAgent.stopAutoPoll();
    if (!canAutoPoll()) return;
    const s = MetAgent.state;
    const gen = pollGeneration;
    const baseInterval = s.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3000;
    const wait = delay ?? Math.min(POLL_MAX_INTERVAL_MS, baseInterval * 2 ** s.pollFailures);

    s.autoPollTimer = setTimeout(async () => {
      s.autoPollTimer = null;
      if (!MetAgent.isContextAlive()) {
        stopAllTimers();
        return;
      }
      // Don't refresh under an open filter modal or during a scan, but keep the loop alive
      if (!s.isFilterMenuOpen && !s.isScanning) {
        await MetAgent.refreshLive();
      }
      if (gen === pollGeneration) MetAgent.startAutoPoll();
    }, wait);
  };

  MetAgent.stopAutoPoll = function() {
    pollGeneration++;
    if (MetAgent.state.autoPollTimer) {
      clearTimeout(MetAgent.state.autoPollTimer);
      MetAgent.state.autoPollTimer = null;
    }
  };

  // Collapsed state is shared by every tab through extension storage (see storage.onChanged in init)
  MetAgent.setCollapsed = function(collapsed, { persist = true } = {}) {
    const s = MetAgent.state;
    s.isCollapsed = !!collapsed;
    const widget = s.widgetEl || document.getElementById("metagent-widget");
    const body = document.getElementById("metagent-body");

    if (persist) {
      try {
        MetAgent.extApi?.storage?.local?.set({ [COLLAPSED_KEY]: s.isCollapsed });
      } catch {}
    }

    // Ensure widget is anchored to bottom so it always compresses downwards to the bottom!
    if (widget) {
      const rect = widget.getBoundingClientRect();
      const bottom = Math.max(8, window.innerHeight - rect.bottom);
      widget.style.top = "auto";
      widget.style.bottom = `${bottom}px`;
    }

    if (s.isCollapsed) {
      if (body) body.style.display = "none";
      if (widget) widget.classList.add("metagent-is-collapsed");
      if (s.isFilterMenuOpen) MetAgent.closeFilterModal();
      // Settings stays open: it doesn't depend on the pool view, and the gear works while collapsed
      if (s.isNotificationsOpen) MetAgent.closeNotificationsModal();
      MetAgent.stopAutoPoll();
    } else {
      if (body) body.style.display = "";
      if (widget) {
        widget.classList.remove("metagent-is-collapsed");
        // When expanding, make sure expanded widget stays within top viewport boundary
        const pad = 8;
        const currentBottom = parseFloat(widget.style.bottom) || 14;
        const maxBottom = Math.max(pad, window.innerHeight - widget.offsetHeight - pad);
        if (currentBottom > maxBottom) {
          widget.style.bottom = `${maxBottom}px`;
        }
      }
      // Data may be stale after being collapsed: refresh right away, then keep polling
      MetAgent.startAutoPoll(0);
    }
  };

  MetAgent.toggleCollapse = function() {
    MetAgent.state.autoCollapsed = false; // a manual choice wins over the automatic one
    MetAgent.setCollapsed(!MetAgent.state.isCollapsed);
  };

  // The pill shows a short state, never a message: Scanning… / Active / Idle / Error.
  // For errors the full text goes into the tooltip.
  const STATUS_LABELS = { active: "Scanning…", success: "Active", idle: "Idle", error: "Error" };
  let statusBase = { text: "", type: "idle" };
  let statusFlashTimer = null;

  function paintStatus(text, type) {
    const el = document.getElementById("metagent-status");
    if (!el) return;
    el.textContent = STATUS_LABELS[type] || STATUS_LABELS.idle;
    el.className = `metagent-status metagent-status-${STATUS_LABELS[type] ? type : "idle"}`;
    if (type === "error" && text) el.title = text;
    else el.removeAttribute("title");
  }

  MetAgent.setStatus = function(text, type = "idle") {
    clearTimeout(statusFlashTimer);
    statusBase = { text, type };
    paintStatus(text, type);
  };

  // Short-lived error for a failed user action: shows "Error", then returns to the previous state
  MetAgent.flashStatusError = function(detail, ms = 2500) {
    clearTimeout(statusFlashTimer);
    paintStatus(detail, "error");
    statusFlashTimer = setTimeout(() => paintStatus(statusBase.text, statusBase.type), ms);
  };

  MetAgent.showLoading = function(show) {
    const loading = document.getElementById("metagent-loading");
    const content = document.getElementById("metagent-content");
    if (loading) loading.style.display = show ? "flex" : "none";
    if (content) {
      // cards.css sets display:flex !important on the content, so a plain inline value would lose
      if (!show && content.firstChild) content.style.setProperty("display", "flex", "important");
      else if (show) content.style.setProperty("display", "none", "important");
    }
  };

  /* ── Main Scan Loop (Single-Flight Protected) ───────────────── */

  function resetTokenSession({ closeAllModals = false } = {}) {
    const s = MetAgent.state;
    MetAgent.stopAutoPoll();
    s.pollFailures = 0;
    s.notifyDraft = null;
    s.currentTokenMint = null;
    s.currentTokenSymbol = null;
    s.currentTokenName = null;
    s.cachedAllPools = [];
    s.cachedBenchmarkPrice = null;
    s.cachedMarketCap = null;
    s.cachedRugCheck = null;
    s.cachedRugPending = false;
    s.rugGateDismissedMint = null;
    s.isRugDrawerOpen = false;
    s.lastPayloadSeq = 0;
    s.deferredResult = null;
    MetAgent.resetFilterState();
    if (s.isFilterMenuOpen) MetAgent.closeFilterModal();
    if (closeAllModals) {
      if (s.isSettingsOpen) MetAgent.closeSettingsModal();
      if (s.isNotificationsOpen) MetAgent.closeNotificationsModal();
    }
  }

  // closeAllModals: also close settings/notifications when the token changes (URL navigation).
  // url: the address to scan (the Navigation API knows it before window.location changes).
  MetAgent.scan = async function({ closeAllModals = false, url } = {}) {
    const s = MetAgent.state;
    const href = url || window.location.href;
    const mint = MetAgent.extractAddressesFromURL(href)[0] || null;

    // Switching or leaving a token: reset filters and cached pool data. Clearing currentMint
    // also makes an in-flight scan drop its result (it no longer matches).
    if (mint !== s.currentMint) {
      s.currentMint = null;
      resetTokenSession({ closeAllModals });
    } else if (mint && (s.isScanning || (s.cachedAllPools.length > 0 && s.widgetEl && document.getElementById("metagent-content")?.firstChild))) {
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

    // Send the request first; building the widget and the skeleton happens while it travels
    const request = MetAgent.fetchAllMeteoraPools(mint, {
      addressKind: MetAgent.detectAddressKindFromURL(mint, href),
      fast: true,
    });

    if (!s.widgetEl || !document.getElementById("metagent-widget")) {
      MetAgent.createWidget();
    }

    // Only show loading if no pools are currently displayed
    if (!s.cachedAllPools || s.cachedAllPools.length === 0) {
      MetAgent.showLoading(true);
    }
    MetAgent.setStatus("Scanning…", "active");

    // Token page again: reopen the widget if we were the ones who folded it
    if (s.autoCollapsed) {
      s.autoCollapsed = false;
      MetAgent.setCollapsed(false, { persist: false });
    }

    try {
      const result = await request;

      // If user navigated away during fetch, ignore results
      if (gen !== scanGeneration || mint !== s.currentMint) return;
      logScanTiming(result);

      MetAgent.applyPoolsResult(result, mint);
      MetAgent.startAutoPoll();
    } catch (err) {
      if (gen !== scanGeneration || mint !== s.currentMint) return;
      console.error("[MetAgent] Scan error:", err);
      MetAgent.renderError(err.message || "Network error");
      MetAgent.setStatus(err.message || "Network error", "error");
    } finally {
      if (gen === scanGeneration) {
        s.isScanning = false;
        MetAgent.showLoading(false);
      }
    }
  };

  // Time from the token click (scan start) to each result, in the page console (Verbose level)
  function logScanTiming(result) {
    const s = MetAgent.state;
    if (!s.scanStartedAt) return;
    const ms = Math.round(performance.now() - s.scanStartedAt);
    const kind = result.stale ? "cached" : result.rugPending ? "early" : `phase ${result.phase}`;
    console.debug(`[MetAgent] ${result.pools.length} pools in ${ms}ms (${kind})`);
    if (!result.stale && !result.rugPending && result.phase !== 1) s.scanStartedAt = 0;
  }

  /* ── Initialization ────────────────────────────────────────── */

  function init(startCollapsed) {
    MetAgent.state.isCollapsed = !!startCollapsed;
    MetAgent.loadSavedHotkeys();
    MetAgent.createWidget();
    MetAgent.scan();

    // Global keyboard shortcuts (defined in src/widget/hotkeys.js)
    MetAgent.setupGlobalHotkeys();

    // Keep widget clamped to viewport if browser window is resized
    window.addEventListener("resize", () => {
      const w = MetAgent.state.widgetEl;
      if (!w || !w.style.left || w.style.left === "auto") return;
      const pad = 8;
      // Clamp the wanted position (not the current one), so the widget drifts back when the window grows again
      const want = MetAgent.state.desiredPos || {
        right: Math.max(pad, window.innerWidth - w.getBoundingClientRect().right),
        bottom: Math.max(pad, window.innerHeight - w.getBoundingClientRect().bottom)
      };
      MetAgent.state.desiredPos = want;
      const maxLeft = Math.max(pad, window.innerWidth - w.offsetWidth - pad);
      const left = Math.max(pad, Math.min(maxLeft, window.innerWidth - w.offsetWidth - want.right));
      const bottom = Math.max(pad, Math.min(window.innerHeight - pad - w.offsetHeight, want.bottom));
      w.style.left = `${left}px`;
      w.style.top = "auto";
      w.style.bottom = `${bottom}px`;
    });

    // SPA navigation: Navigation API + popstate + a 150ms polling fallback. (Patching history.pushState
    // wouldn't help: content scripts run in an isolated world, so the page's router never calls our copy.)
    let lastUrl = window.location.href;
    const onUrlMaybeChanged = (href = window.location.href) => {
      if (href === lastUrl) return;
      lastUrl = href;
      MetAgent.scan({ closeAllModals: true, url: href });
    };

    try {
      // The event fires before the URL changes and before the page renders the new route: scanning the
      // destination right away saves that render time. A cancelled navigation is fixed by the polling below.
      window.navigation?.addEventListener("navigate", (e) => {
        // A download (e.g. the Settings backup export) also fires "navigate" but never leaves the page;
        // treating it as a route change would close Settings and reset the token session
        if (e.downloadRequest != null) return;
        const dest = e.destination?.url;
        if (dest) onUrlMaybeChanged(dest);
        else setTimeout(onUrlMaybeChanged, 0);
      });
    } catch {}

    window.addEventListener("popstate", () => onUrlMaybeChanged());

    // Fallback for browsers without the Navigation API: poll the URL every 150ms
    MetAgent.state.scanInterval = setInterval(() => {
      if (!MetAgent.isContextAlive()) {
        stopAllTimers();
        return;
      }
      onUrlMaybeChanged();
    }, 150);
    // Keep the background service worker awake while the user is active here: Chrome stops it
    // after ~30s idle, and restarting it delays the next token click
    let lastWarmPing = 0;
    const warmBackground = () => {
      const now = Date.now();
      if (now - lastWarmPing < 20000 || document.hidden || !MetAgent.isContextAlive()) return;
      lastWarmPing = now;
      try {
        MetAgent.extApi.runtime.sendMessage({ type: "METAGENT_PING" })?.catch?.(() => {});
      } catch {}
    };
    warmBackground();
    for (const ev of ["pointermove", "pointerdown", "keydown", "scroll"]) {
      window.addEventListener(ev, warmBackground, { passive: true, capture: true });
    }

    // Pause polling while the tab is in the background
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        MetAgent.stopAutoPoll();
      } else {
        MetAgent.startAutoPoll(0);
      }
    });

    // Get tab ID for scoped notifications
    if (MetAgent.extApi && MetAgent.extApi.runtime) {
      MetAgent.extApi.runtime.sendMessage({ action: "get_tab_id" }, (res) => {
        if (MetAgent.extApi?.runtime?.lastError) return;
        if (res && res.tabId) MetAgent.state.tabId = res.tabId;
      });
      
      // Listen for runtime events (ping, progressive Phase 2 enrichment, notifications, tab blinking)
      MetAgent.extApi.runtime.onMessage.addListener((msg, _, sendResponse) => {
        if (msg.type === "METAGENT_PING" && sendResponse) {
          sendResponse({ alive: true });
          return false;
        }
        if (msg.action === "metagent_pools_enriched" && msg.data) {
          const s = MetAgent.state;
          if (!s.currentMint || msg.requestedAddr !== s.currentMint) return;
          const normalized = MetAgent.normalizePoolsPayload(msg.data);
          if (!normalized) return;
          if (normalized.partial && normalized.pools.length < s.cachedAllPools.length) return;
          // Don't re-render under the open filter modal: keep the update for when it closes
          if (s.isFilterMenuOpen) {
            s.deferredResult = { result: normalized, mint: s.currentMint };
            return;
          }
          logScanTiming(normalized);
          MetAgent.applyPoolsResult(normalized, s.currentMint);
          if (!s.autoPollTimer) MetAgent.startAutoPoll();
          return;
        }
        if (msg.action === "metagent_pool_created") {
          // Only blink the tab that requested it (or fallback to all if tabId wasn't passed)
          if (msg.tabId && MetAgent.state.tabId && msg.tabId !== MetAgent.state.tabId) {
            return;
          }
          
          startTitleBlink();
        }
        if (msg.action === "metagent_tg_error") {
          MetAgent.flashStatusError(`Telegram error: ${msg.error}`, 5000);
          MetAgent.flashTestTelegramButton("Failed ✕");
        }
        if (msg.action === "metagent_tg_success") {
          MetAgent.flashTestTelegramButton("Delivered ✓");
        }
      });
    }

    if (MetAgent.extApi?.storage?.onChanged) {
      MetAgent.extApi.storage.onChanged.addListener((changes, area) => {
        // Collapse / expand made in another tab
        if (area === "local" && changes[COLLAPSED_KEY]) {
          const collapsed = !!changes[COLLAPSED_KEY].newValue;
          if (collapsed !== MetAgent.state.isCollapsed && MetAgent.state.widgetEl) {
            MetAgent.setCollapsed(collapsed, { persist: false });
          }
        }
        // Hotkeys saved in Settings (this or another tab) apply right away
        if (area === "local" && changes.metagent_hotkeys) MetAgent.loadSavedHotkeys();
        if ((area === "local" || area === "sync") && changes.metagent_pending_notifs) {
          // Single place that refreshes watchlist UI after any watchlist write (this tab, other tabs, background).
          // Only the list is re-rendered: reloading the Telegram inputs here would overwrite what the user is typing.
          const updated = changes.metagent_pending_notifs.newValue || [];
          MetAgent.syncNotifyButtonState(updated);
          if (MetAgent.state.isNotificationsOpen) MetAgent.renderWatchlist(updated);
        }
      });
    }
  }

  // One shared title blinker, so overlapping alerts can't stack timers or lose the page title
  let blinkTimer = null;
  function startTitleBlink() {
    if (blinkTimer) return;
    const originalTitle = document.title;
    let blinkCount = 0;
    const stop = () => {
      clearInterval(blinkTimer);
      blinkTimer = null;
      document.title = originalTitle;
      document.removeEventListener("click", stop);
    };
    document.addEventListener("click", stop);
    // Stop after 5 seconds if already in active tab
    if (!document.hidden) setTimeout(() => { if (blinkTimer) stop(); }, 5000);
    blinkTimer = setInterval(() => {
      document.title = (blinkCount % 2 === 0) ? "(1) Pool Found!" : originalTitle;
      blinkCount++;
      if (blinkCount > 50) stop();
    }, 800);
  }

  // Read the shared collapsed state immediately (zero artificial startup delay)
  try {
    MetAgent.extApi.storage.local.get([COLLAPSED_KEY], (res) => init(res?.[COLLAPSED_KEY] === true));
  } catch {
    init(false);
  }
})();
