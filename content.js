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

  const POLL_INTERVAL_MS = 5000;
  const POLL_MAX_INTERVAL_MS = 60000;
  const COLLAPSED_KEY = "metagent_widget_collapsed";
  let pollGeneration = 0;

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
          <!-- Recently Scanned Tokens Drawer Button -->
          <button class="metagent-btn-icon" id="metagent-btn-recents" title="Recently Scanned Tokens">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.3"/>
              <path d="M8 4.5V8.2L10.5 9.7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            </svg>
          </button>
          <!-- Separate Filter Menu Button with active dot -->
          <button class="metagent-btn-icon" id="metagent-btn-filter" title="Filter &amp; Sort Pools">
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
              <path d="M2 3.5h10M3.5 7h7M5.5 10.5h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <span class="metagent-filter-dot" id="metagent-filter-dot" style="display:none;"></span>
          </button>
          <!-- Hotkeys & Settings Button (Crisp Keyboard Vector Icon) -->
          <button class="metagent-btn-icon" id="metagent-btn-settings" title="Hotkey &amp; Shortcut Settings">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <rect x="1.75" y="3.25" width="12.5" height="9.5" rx="2" stroke="currentColor" stroke-width="1.3" fill="none"/>
              <circle cx="4.5" cy="6.2" r="0.75" fill="currentColor"/>
              <circle cx="8" cy="6.2" r="0.75" fill="currentColor"/>
              <circle cx="11.5" cy="6.2" r="0.75" fill="currentColor"/>
              <circle cx="4.5" cy="9.3" r="0.75" fill="currentColor"/>
              <path d="M6.75 9.3h2.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
              <circle cx="11.5" cy="9.3" r="0.75" fill="currentColor"/>
            </svg>
          </button>
          <!-- Notifications Button -->
          <button class="metagent-btn-icon" id="metagent-btn-notifications" title="Telegram Alerts &amp; Watchlist">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
            </svg>
          </button>
          <button class="metagent-btn-icon" id="metagent-toggle" title="Collapse / Expand (Alt+M)">
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <path d="M2 4L6 8L10 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      </div>

      <!-- Recent Tokens Drawer (Collapsible) -->
      <div class="metagent-recents-drawer" id="metagent-recents-drawer" style="display:none;">
        <div class="metagent-recents-head">
          <span>Recent Tokens</span>
          <button class="metagent-recents-clear" id="metagent-recents-clear">Clear</button>
        </div>
        <div class="metagent-recents-list" id="metagent-recents-list"></div>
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

    document.body.appendChild(el);
    MetAgent.state.widgetEl = el;

    // Restore saved widget coordinates if present
    MetAgent.restoreWidgetPosition(el);

    // Initialize draggable window behavior
    MetAgent.setupDraggable(el, el.querySelector("#metagent-header"));

    // Initialize the centered filter and settings modals
    MetAgent.createFilterModal();
    MetAgent.createSettingsModal();
    MetAgent.createNotificationsModal();

    // Attach header action listeners
    document.getElementById("metagent-toggle")?.addEventListener("click", MetAgent.toggleCollapse);
    document.getElementById("metagent-btn-notifications")?.addEventListener("click", MetAgent.toggleNotificationsModal);
    document.getElementById("metagent-header")?.addEventListener("dblclick", (e) => {
      if (!e.target.closest("button, a, input, select, .metagent-recents-drawer")) {
        MetAgent.toggleCollapse();
      }
    });
    document.getElementById("metagent-btn-filter")?.addEventListener("click", MetAgent.toggleFilterModal);
    document.getElementById("metagent-btn-settings")?.addEventListener("click", MetAgent.toggleSettingsModal);
    document.getElementById("metagent-btn-recents")?.addEventListener("click", MetAgent.toggleRecentsDrawer);
    document.getElementById("metagent-recents-clear")?.addEventListener("click", MetAgent.clearRecents);

    // Refresh tooltips with active shortcut keys
    MetAgent.updateHeaderTooltips();

    // Re-created widgets keep the shared collapsed state
    if (MetAgent.state.isCollapsed) MetAgent.setCollapsed(true, { persist: false });

    return el;
  };

  // (Draggable geometry, hotkey settings, recent tokens history, and explicit token loader are modularized in src/widget/*.js)

  /* ── Shared result handling ─────────────────────────────────── */

  // Stores a fetchAllMeteoraPools() result in state and renders it (used by scan, refresh and explicit loads)
  MetAgent.applyPoolsResult = function(result, requestedMint, { saveRecent = false } = {}) {
    const s = MetAgent.state;
    const { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap, rugCheck } = result;
    s.currentTokenMint = tokenMint || requestedMint;
    s.currentTokenSymbol = tokenSymbol || s.currentTokenSymbol || null;
    s.currentTokenName = tokenName || s.currentTokenName || null;
    s.cachedAllPools = pools;
    s.cachedBenchmarkPrice = benchmarkPrice;
    s.cachedMarketCap = marketCap;
    s.cachedRugCheck = rugCheck || null;

    if (pools.length === 0) {
      MetAgent.renderNoPools(s.currentTokenMint, s.currentTokenSymbol, s.currentTokenName);
      MetAgent.setStatus("No pools", "idle");
      return;
    }
    MetAgent.renderPoolsView();
    MetAgent.setStatus("Active", "success");
    if (saveRecent) MetAgent.saveRecentToken(s.currentTokenMint, s.currentTokenSymbol, pools.length);
  };

  /* ── Live Refresh & 5-Second Auto-Poll ──────────────────────── */

  // Returns true when fresh data was applied
  MetAgent.refreshLive = async function(isSilent = false) {
    const s = MetAgent.state;
    if (s.isScanning || s.isRefreshing || !s.currentMint) return false;

    s.isRefreshing = true;

    if (!isSilent) {
      MetAgent.setStatus("Refreshing…", "active");
    }

    const targetAddr = s.currentMint;
    try {
      const result = await MetAgent.fetchAllMeteoraPools(targetAddr);
      // Abort if user navigated to a different token while request was in-flight
      if (targetAddr !== s.currentMint) return false;

      // A rate-limited or failed request returns fewer pools: keep showing the last good data
      if (result.partial && result.pools.length < s.cachedAllPools.length) {
        throw new Error("Incomplete data (rate limited or offline)");
      }

      s.pollFailures = 0;
      MetAgent.applyPoolsResult(result, targetAddr);
      return true;
    } catch (err) {
      s.pollFailures = Math.min(s.pollFailures + 1, 4);
      console.warn("[MetAgent] Refresh failed:", err.message);
      if (!isSilent) {
        // Back to the pre-refresh state first, so the flash doesn't restore to "Scanning…"
        MetAgent.setStatus("", s.cachedAllPools.length > 0 ? "success" : "idle");
        MetAgent.flashStatusError(`Refresh failed: ${err.message}`);
      } else if (s.pollFailures >= 2) {
        // One failed poll is noise (the old data stays on screen); repeated failures are worth showing
        MetAgent.setStatus(`Auto-refresh failing: ${err.message}`, "error");
      }
      return false;
    } finally {
      s.isRefreshing = false;
    }
  };

  function canAutoPoll() {
    const s = MetAgent.state;
    return !s.isCollapsed && !document.hidden && !!s.currentMint && s.cachedAllPools.length > 0;
  }

  // Self-scheduling poll: the next refresh is only scheduled after the previous one finished,
  // so requests never overlap. Failures back off 5s → 10s → 20s → 40s → 60s.
  MetAgent.startAutoPoll = function(delay) {
    MetAgent.stopAutoPoll();
    if (!canAutoPoll()) return;
    const s = MetAgent.state;
    const gen = pollGeneration;
    const wait = delay ?? Math.min(POLL_MAX_INTERVAL_MS, POLL_INTERVAL_MS * 2 ** s.pollFailures);

    s.autoPollTimer = setTimeout(async () => {
      s.autoPollTimer = null;
      if (!MetAgent.isContextAlive()) {
        stopAllTimers();
        return;
      }
      // Don't refresh under an open filter modal or during a scan, but keep the loop alive
      if (!s.isFilterMenuOpen && !s.isScanning) {
        await MetAgent.refreshLive(true /* silent auto-poll */);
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
    const drawer = document.getElementById("metagent-recents-drawer");
    const btn = document.getElementById("metagent-toggle");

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
      if (drawer) {
        drawer.style.display = "none";
        s.isRecentsOpen = false;
      }
      if (s.isFilterMenuOpen) MetAgent.closeFilterModal();
      if (s.isSettingsOpen) MetAgent.closeSettingsModal();
      if (s.isNotificationsOpen) MetAgent.closeNotificationsModal();
      btn?.classList.add("metagent-collapsed");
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
      btn?.classList.remove("metagent-collapsed");
      // Data may be stale after being collapsed: refresh right away, then keep polling
      MetAgent.startAutoPoll(0);
    }
  };

  MetAgent.toggleCollapse = function() {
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
      if (!show && content.innerHTML) content.style.setProperty("display", "flex", "important");
      else if (show) content.style.setProperty("display", "none", "important");
    }
  };

  /* ── Main Scan Loop (Single-Flight Protected) ───────────────── */

  MetAgent.scan = async function() {
    const s = MetAgent.state;
    const addrs = MetAgent.extractAddressesFromURL();

    // Leaving a token must not wait for an in-flight scan; its result is dropped (currentMint is cleared)
    if (s.isScanning && addrs.length > 0) return;

    if (addrs.length === 0) {
      s.currentMint = null;
      s.currentTokenMint = null;
      s.cachedAllPools = [];
      s.cachedBenchmarkPrice = null;
      s.cachedMarketCap = null;
      s.cachedRugCheck = null;
      s.rugGateDismissedMint = null;
      s.isRugDrawerOpen = false;
      MetAgent.resetFilterState();
      if (s.isFilterMenuOpen) {
        MetAgent.closeFilterModal();
      }
      if (s.widgetEl) {
        const otherChain = MetAgent.detectOtherChain();
        MetAgent.setStatus(otherChain ? `${otherChain.toUpperCase()} token` : "No token", "idle");
        MetAgent.showLoading(false);
        MetAgent.renderNoPools(null, null, null, otherChain);
      }
      return;
    }

    const mint = addrs[0];

    // If navigating to a different token, reset filter state to default
    if (mint !== s.currentMint) {
      MetAgent.stopAutoPoll();
      MetAgent.resetFilterState();
      if (s.isFilterMenuOpen) {
        MetAgent.closeFilterModal();
      }
      s.currentTokenMint = null;
      s.currentTokenSymbol = null;
      s.currentTokenName = null;
      s.pollFailures = 0;
      s.cachedAllPools = [];
      s.cachedBenchmarkPrice = null;
      s.cachedMarketCap = null;
      s.cachedRugCheck = null;
      s.rugGateDismissedMint = null;
      s.isRugDrawerOpen = false;
    } else if (s.cachedAllPools.length > 0 && s.widgetEl && document.getElementById("metagent-content")?.innerHTML) {
      // If already rendered for this exact mint and we have cached pools, don't re-scan
      return;
    }

    s.isScanning = true;
    s.currentMint = mint;

    // Ensure widget exists
    if (!s.widgetEl || !document.getElementById("metagent-widget")) {
      MetAgent.createWidget();
    }

    // Only show loading if no pools are currently displayed
    if (!s.cachedAllPools || s.cachedAllPools.length === 0) {
      MetAgent.showLoading(true);
    }
    MetAgent.setStatus("Scanning…", "active");

    try {
      const result = await MetAgent.fetchAllMeteoraPools(mint);

      // If user navigated away during fetch, ignore results
      if (mint !== s.currentMint) return;

      MetAgent.applyPoolsResult(result, mint, { saveRecent: true });
      MetAgent.startAutoPoll();
    } catch (err) {
      console.error("[MetAgent] Scan error:", err);
      MetAgent.renderError(err.message || "Network error");
      MetAgent.setStatus(err.message || "Network error", "error");
    } finally {
      s.isScanning = false;
      MetAgent.showLoading(false);
      // User moved to another token while this scan was running: start the new one right away
      const next = MetAgent.extractAddressesFromURL()[0];
      if (next && next !== s.currentMint) setTimeout(MetAgent.scan, 0);
    }
  };

  /* ── Initialization ────────────────────────────────────────── */

  function init(startCollapsed) {
    MetAgent.state.isCollapsed = !!startCollapsed;
    MetAgent.loadSavedHotkeys();
    MetAgent.createWidget();
    MetAgent.scan();

    function handleTokenNavigation() {
      const s = MetAgent.state;
      const addrs = MetAgent.extractAddressesFromURL();
      const newMint = addrs[0] || null;

      // When switching to a different token (or navigating away from a token),
      // reset filters to default and clear cached pool data
      if (newMint !== s.currentMint) {
        MetAgent.stopAutoPoll();
        s.pollFailures = 0;
        s.notifyDraft = null;
        s.currentMint = null;
        s.currentTokenSymbol = null;
        s.currentTokenName = null;
        s.cachedAllPools = [];
        s.cachedBenchmarkPrice = null;
        s.cachedMarketCap = null;
        s.cachedRugCheck = null;
        s.rugGateDismissedMint = null;
        s.isRugDrawerOpen = false;
        MetAgent.resetFilterState();
        if (s.isFilterMenuOpen) {
          MetAgent.closeFilterModal();
        }
        if (s.isSettingsOpen) {
          MetAgent.closeSettingsModal();
        }
        if (s.isNotificationsOpen) {
          MetAgent.closeNotificationsModal();
        }
      }
    }

    // Initialize global keyboard shortcuts & drawer outside-click listener (defined in src/widget/hotkeys.js)
    if (MetAgent.setupGlobalHotkeys) {
      MetAgent.setupGlobalHotkeys();
    }

    // Keep widget clamped to viewport if browser window is resized
    window.addEventListener("resize", () => {
      const w = MetAgent.state.widgetEl;
      if (!w || !w.style.left || w.style.left === "auto") return;
      const rect = w.getBoundingClientRect();
      const pad = 8;
      const maxLeft = Math.max(pad, window.innerWidth - w.offsetWidth - pad);
      const left = Math.max(pad, Math.min(maxLeft, rect.left));
      const bottom = Math.max(pad, Math.min(window.innerHeight - pad - w.offsetHeight, window.innerHeight - rect.bottom));
      w.style.left = `${left}px`;
      w.style.top = "auto";
      w.style.bottom = `${bottom}px`;
    });

    // Instant SPA navigation hooks: popstate + pushState / replaceState
    window.addEventListener("popstate", () => {
      handleTokenNavigation();
      MetAgent.scan();
    });

    try {
      const origPush = history.pushState;
      if (origPush) {
        history.pushState = function (...args) {
          origPush.apply(this, args);
          handleTokenNavigation();
          setTimeout(MetAgent.scan, 0);
        };
      }
      const origReplace = history.replaceState;
      if (origReplace) {
        history.replaceState = function (...args) {
          origReplace.apply(this, args);
          handleTokenNavigation();
          setTimeout(MetAgent.scan, 0);
        };
      }
    } catch (e) {
      // History mutation may be restricted in sandboxed iframes
    }

    // Polling for URL changes every 1 second fallback
    let lastUrl = window.location.href;
    MetAgent.state.scanInterval = setInterval(() => {
      if (!MetAgent.isContextAlive()) {
        stopAllTimers();
        return;
      }
      if (window.location.href !== lastUrl) {
        lastUrl = window.location.href;
        handleTokenNavigation();
        MetAgent.scan();
      }
    }, 1000);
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
      
      // Listen for runtime events (ping, notifications, tab blinking)
      MetAgent.extApi.runtime.onMessage.addListener((msg, _, sendResponse) => {
        if (msg.type === "METAGENT_PING" && sendResponse) {
          sendResponse({ alive: true });
          return false;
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
          MetAgent.flashTestTelegramButton?.("Failed ✕");
        }
        if (msg.action === "metagent_tg_success") {
          MetAgent.flashTestTelegramButton?.("Delivered ✓");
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
        if ((area === "local" || area === "sync") && changes.metagent_pending_notifs) {
          const updated = changes.metagent_pending_notifs.newValue || [];
          if (MetAgent.syncNotifyButtonState) {
            MetAgent.syncNotifyButtonState(updated);
          }
          if (MetAgent.state.isNotificationsOpen && MetAgent.loadNotificationsData) {
            MetAgent.loadNotificationsData();
          }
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

  // Read the shared collapsed state first so the widget doesn't flash open in collapsed tabs
  setTimeout(() => {
    try {
      MetAgent.extApi.storage.local.get([COLLAPSED_KEY], (res) => init(res?.[COLLAPSED_KEY] === true));
    } catch {
      init(false);
    }
  }, 300);
})();
