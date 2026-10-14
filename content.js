/* ──────────────────────────────────────────────────────────────
   MetAgent — Main Content Script & Lifecycle Controller
   Assembles the modular components, mounts the floating widget,
   monitors URL changes, and coordinates single-flight scans.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(() => {
  "use strict";

  // Aggressive cleanup: remove any existing MetAgent widgets in the DOM
  try {
    document.querySelectorAll("#metagent-widget, #metagent-modal-overlay, [id^='metagent-widget']").forEach((el) => el.remove());
  } catch {}

  // Prevent double-injection within the same JS execution realm
  if (window.__METAGENT_INJECTED__) return;
  window.__METAGENT_INJECTED__ = true;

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
        <div class="metagent-loading" id="metagent-loading" style="display:none;">
          <div class="metagent-spinner"></div>
          <span>Scanning for Meteora pools…</span>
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

    return el;
  };

  // (Draggable geometry, hotkey settings, recent tokens history, and explicit token loader are modularized in src/widget/*.js)

  /* ── Live Refresh & 30-Second Auto-Poll ─────────────────────── */

  MetAgent.refreshLive = async function(isSilent = false) {
    const s = MetAgent.state;
    if (s.isScanning || s.isRefreshing || !s.currentMint) return;

    s.isRefreshing = true;

    if (!isSilent) {
      MetAgent.setStatus("Refreshing…", "active");
    }

    const targetAddr = s.currentMint;
    try {
      const { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap } = await MetAgent.fetchAllMeteoraPools(targetAddr);
      // Abort if user navigated to a different token while request was in-flight
      if (targetAddr !== s.currentMint) return;

      s.currentTokenMint = tokenMint || targetAddr;
      s.currentTokenSymbol = tokenSymbol || s.currentTokenSymbol || null;
      s.currentTokenName = tokenName || s.currentTokenName || null;
      s.cachedAllPools = pools;
      s.cachedBenchmarkPrice = benchmarkPrice;
      s.cachedMarketCap = marketCap;

      if (pools.length === 0) {
        MetAgent.renderNoPools(tokenMint || targetAddr, tokenSymbol, tokenName);
        MetAgent.setStatus("No pools", "idle");
      } else {
        MetAgent.renderPoolsView();
        if (!isSilent) {
          MetAgent.setStatus("Refreshed ✓", "success");
          setTimeout(() => {
            if (s.currentMint === targetAddr && !s.isScanning) {
              MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
            }
          }, 1500);
        } else {
          MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
        }
        MetAgent.saveRecentToken(tokenMint || targetAddr, pools[0]?.baseToken?.symbol || tokenSymbol, pools.length);
      }
    } catch (err) {
      console.error("[MetAgent] Refresh error:", err);
      if (!isSilent) {
        MetAgent.setStatus("Refresh failed", "error");
        setTimeout(() => {
          if (s.currentMint === targetAddr && !s.isScanning) {
            const count = s.cachedAllPools?.length || 0;
            MetAgent.setStatus(`${count} pool${count !== 1 ? "s" : ""}`, "success");
          }
        }, 2000);
      }
    } finally {
      s.isRefreshing = false;
    }
  };

  MetAgent.startAutoPoll = function() {
    MetAgent.stopAutoPoll();
    MetAgent.state.autoPollTimer = setInterval(() => {
      const s = MetAgent.state;
      if (!s.isCollapsed && s.currentMint && !s.isScanning && !s.isFilterMenuOpen) {
        MetAgent.refreshLive(true /* silent auto-poll */);
      }
    }, 30000);
  };

  MetAgent.stopAutoPoll = function() {
    if (MetAgent.state.autoPollTimer) {
      clearInterval(MetAgent.state.autoPollTimer);
      MetAgent.state.autoPollTimer = null;
    }
  };

  MetAgent.toggleCollapse = function() {
    const s = MetAgent.state;
    s.isCollapsed = !s.isCollapsed;
    const widget = s.widgetEl || document.getElementById("metagent-widget");
    const body = document.getElementById("metagent-body");
    const overlay = document.getElementById("metagent-modal-overlay");
    const drawer = document.getElementById("metagent-recents-drawer");
    const btn = document.getElementById("metagent-toggle");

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
      if (overlay) {
        overlay.classList.remove("metagent-modal-open");
        overlay.style.display = "none";
        s.isFilterMenuOpen = false;
      }
      if (s.isSettingsOpen) {
        MetAgent.closeSettingsModal();
      }
      if (s.isNotificationsOpen) {
        MetAgent.closeNotificationsModal();
      }
      btn?.classList.add("metagent-collapsed");
      MetAgent.stopAutoPoll();
    } else {
      if (widget) {
        widget.classList.remove("metagent-is-collapsed");
        // When expanding, make sure expanded widget stays within top viewport boundary
        const pad = 8;
        const currentBottom = parseFloat(widget.style.bottom) || 14;
        const estHeight = 386;
        const maxBottom = Math.max(pad, window.innerHeight - estHeight - pad);
        if (currentBottom > maxBottom) {
          widget.style.bottom = `${maxBottom}px`;
        }
      }
      if (body) body.style.display = "";
      btn?.classList.remove("metagent-collapsed");
      if (s.currentMint && s.cachedAllPools.length > 0) {
        MetAgent.startAutoPoll();
      }
    }
  };

  MetAgent.setStatus = function(text, type = "info") {
    const el = document.getElementById("metagent-status");
    if (!el) return;
    el.textContent = text;
    el.className = `metagent-status metagent-status-${type}`;
  };

  MetAgent.showLoading = function(show) {
    const loading = document.getElementById("metagent-loading");
    const content = document.getElementById("metagent-content");
    if (loading) loading.style.display = show ? "flex" : "none";
    if (content) {
      if (!show && content.innerHTML) content.style.display = "flex";
      else if (show) content.style.display = "none";
    }
  };

  /* ── Main Scan Loop (Single-Flight Protected) ───────────────── */

  MetAgent.scan = async function() {
    const s = MetAgent.state;
    if (s.isScanning) return;

    const addrs = MetAgent.extractAddressesFromURL();
    if (addrs.length === 0) {
      s.currentMint = null;
      s.currentTokenMint = null;
      s.cachedAllPools = [];
      s.cachedBenchmarkPrice = null;
      s.cachedMarketCap = null;
      MetAgent.resetFilterState();
      if (s.isFilterMenuOpen) {
        MetAgent.closeFilterModal();
      }
      if (s.widgetEl) {
        MetAgent.setStatus("No token", "idle");
        MetAgent.showLoading(false);
        MetAgent.renderNoPools(null);
      }
      return;
    }

    const mint = addrs[0];

    // If navigating to a different token, reset filter state to default
    if (mint !== s.currentMint) {
      MetAgent.resetFilterState();
      if (s.isFilterMenuOpen) {
        MetAgent.closeFilterModal();
      }
      s.currentTokenMint = null;
      s.cachedAllPools = [];
      s.cachedBenchmarkPrice = null;
      s.cachedMarketCap = null;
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
      const { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap } = await MetAgent.fetchAllMeteoraPools(mint);

      // If user navigated away during fetch, ignore results
      if (mint !== s.currentMint) return;

      s.currentTokenMint = tokenMint || mint;
      s.currentTokenSymbol = tokenSymbol || null;
      s.currentTokenName = tokenName || null;
      s.cachedAllPools = pools;
      s.cachedBenchmarkPrice = benchmarkPrice;
      s.cachedMarketCap = marketCap;

      if (pools.length === 0) {
        MetAgent.renderNoPools(tokenMint || mint, tokenSymbol, tokenName);
        MetAgent.setStatus("No pools", "idle");
      } else {
        MetAgent.renderPoolsView();
        MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
        MetAgent.saveRecentToken(tokenMint || mint, pools[0]?.baseToken?.symbol || tokenSymbol, pools.length);
        MetAgent.startAutoPoll();
      }
    } catch (err) {
      console.error("[MetAgent] Scan error:", err);
      MetAgent.renderError(err.message || "Network error");
      MetAgent.setStatus("Error", "error");
    } finally {
      s.isScanning = false;
      MetAgent.showLoading(false);
    }
  };

  /* ── Initialization ────────────────────────────────────────── */

  function init() {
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
        s.currentMint = null;
        s.currentTokenSymbol = null;
        s.currentTokenName = null;
        s.cachedAllPools = [];
        s.cachedBenchmarkPrice = null;
        s.cachedMarketCap = null;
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
          setTimeout(MetAgent.scan, 120);
        };
      }
      const origReplace = history.replaceState;
      if (origReplace) {
        history.replaceState = function (...args) {
          origReplace.apply(this, args);
          handleTokenNavigation();
          setTimeout(MetAgent.scan, 120);
        };
      }
    } catch (e) {
      // History mutation may be restricted in sandboxed iframes
    }

    // Polling for URL changes every 1 second fallback
    let lastUrl = window.location.href;
    MetAgent.state.scanInterval = setInterval(() => {
      if (window.location.href !== lastUrl) {
        lastUrl = window.location.href;
        handleTokenNavigation();
        MetAgent.scan();
      }
    }, 1000);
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
          
          let blinkCount = 0;
          let blinkInterval = null;
          let originalTitle = document.title;
          if (originalTitle === "(1) Pool Found!") originalTitle = "Meteora Pool"; // fallback
          
          const stopBlinking = () => {
            if (blinkInterval) {
              clearInterval(blinkInterval);
              blinkInterval = null;
              document.title = originalTitle;
            }
            document.removeEventListener("click", stopBlinking);
          };
          
          // Stop if clicked
          document.addEventListener("click", stopBlinking);
          
          // Stop after 5 seconds if already in active tab
          if (!document.hidden) {
            setTimeout(stopBlinking, 5000);
          }
          
          blinkInterval = setInterval(() => {
            document.title = (blinkCount % 2 === 0) ? "(1) Pool Found!" : originalTitle;
            blinkCount++;
            if (blinkCount > 50) stopBlinking();
          }, 800);
        }
        if (msg.action === "metagent_tg_error") {
          MetAgent.setStatus(`Telegram Error: ${msg.error}`, "error");
          const tgBtn = document.getElementById("metagent-btn-test-telegram");
          if (tgBtn) {
            tgBtn.textContent = "Failed ✕";
            tgBtn.style.color = "#ef4444";
            setTimeout(() => {
              tgBtn.innerHTML = `
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
                </svg>
                Test Telegram
              `;
              tgBtn.style.color = "#38bdf8";
            }, 2500);
          }
        }
        if (msg.action === "metagent_tg_success") {
          MetAgent.setStatus("Telegram test delivered ✓", "success");
          const tgBtn = document.getElementById("metagent-btn-test-telegram");
          if (tgBtn) {
            tgBtn.textContent = "Delivered ✓";
            tgBtn.style.color = "#10b981";
            setTimeout(() => {
              tgBtn.innerHTML = `
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
                </svg>
                Test Telegram
              `;
              tgBtn.style.color = "#38bdf8";
            }, 2500);
          }
        }
      });
    }

    if (MetAgent.extApi?.storage?.onChanged) {
      MetAgent.extApi.storage.onChanged.addListener((changes, area) => {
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

  setTimeout(init, 300);
})();
