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
          <img class="metagent-logo-img" src="${MetAgent.METEORA_LOGO_BASE64}" width="15" height="15" alt="Meteora" />
          <span class="metagent-title">MetAgent</span>
        </div>
        <div class="metagent-header-actions">
          <span class="metagent-status" id="metagent-status"></span>
          <!-- Live Refresh Button -->
          <button class="metagent-btn-icon" id="metagent-btn-refresh" title="Refresh Live Data">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
              <path d="M13.65 2.35A7.5 7.5 0 1 0 15 8h-2a5.5 5.5 0 1 1-1.61-3.89L9 6.5H15V0.5l-1.35 1.85z"/>
            </svg>
          </button>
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
          <button class="metagent-btn-icon" id="metagent-toggle" title="Collapse / Expand (Alt+M)">
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <path d="M2 4L6 8L10 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </button>
          <button class="metagent-btn-icon metagent-btn-close" id="metagent-close" title="Close">
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
              <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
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

    // Attach header action listeners
    document.getElementById("metagent-toggle")?.addEventListener("click", MetAgent.toggleCollapse);
    document.getElementById("metagent-close")?.addEventListener("click", MetAgent.closeWidget);
    document.getElementById("metagent-header")?.addEventListener("dblclick", (e) => {
      if (!e.target.closest("button, a, input, select, .metagent-recents-drawer")) {
        MetAgent.toggleCollapse();
      }
    });
    document.getElementById("metagent-btn-filter")?.addEventListener("click", MetAgent.toggleFilterModal);
    document.getElementById("metagent-btn-settings")?.addEventListener("click", MetAgent.toggleSettingsModal);
    document.getElementById("metagent-btn-refresh")?.addEventListener("click", () => MetAgent.refreshLive(false));
    document.getElementById("metagent-btn-recents")?.addEventListener("click", MetAgent.toggleRecentsDrawer);
    document.getElementById("metagent-recents-clear")?.addEventListener("click", MetAgent.clearRecents);

    // Refresh tooltips with active shortcut keys
    MetAgent.updateHeaderTooltips();

    const api = MetAgent.extApi;
    api?.runtime?.onMessage?.addListener((msg, _, sendResponse) => {
      if (msg.type === "METAGENT_PING") sendResponse({ alive: true });
    });

    return el;
  };

  /* ── Draggable Window with Viewport Clamping & Bottom Anchoring ───── */

  MetAgent.setupDraggable = function(widget, header) {
    if (!widget || !header) return;

    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let initLeft = 0;
    let initTop = 0;

    header.addEventListener("mousedown", (e) => {
      if (e.target.closest("button, a, input, select, .metagent-recents-drawer")) return;
      if (e.button !== 0) return;

      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;

      const rect = widget.getBoundingClientRect();
      initLeft = rect.left;
      initTop = rect.top;

      widget.classList.add("metagent-is-dragging");
      document.body.style.userSelect = "none";

      const onMouseMove = (ev) => {
        if (!isDragging) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;

        let left = initLeft + dx;
        let top = initTop + dy;

        const pad = 8;
        const maxLeft = Math.max(pad, window.innerWidth - widget.offsetWidth - pad);
        const maxTop = Math.max(pad, window.innerHeight - widget.offsetHeight - pad);

        left = Math.max(pad, Math.min(maxLeft, left));
        top = Math.max(pad, Math.min(maxTop, top));

        // Anchor by bottom so the window always compresses/collapses downwards to the bottom!
        const bottom = Math.max(pad, window.innerHeight - (top + widget.offsetHeight));

        widget.style.top = "auto";
        widget.style.right = "auto";
        widget.style.left = `${left}px`;
        widget.style.bottom = `${bottom}px`;
      };

      const onMouseUp = () => {
        if (!isDragging) return;
        isDragging = false;
        widget.classList.remove("metagent-is-dragging");
        document.body.style.userSelect = "";
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);

        const rect = widget.getBoundingClientRect();
        const bottom = Math.max(8, window.innerHeight - rect.bottom);
        const left = Math.max(8, rect.left);

        widget.style.top = "auto";
        widget.style.right = "auto";
        widget.style.left = `${left}px`;
        widget.style.bottom = `${bottom}px`;

        try {
          const api = MetAgent.extApi;
          api?.storage?.local?.set({
            metagent_widget_pos: { left: left, bottom: bottom }
          });
        } catch {}
      };

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    });
  };

  MetAgent.restoreWidgetPosition = function(widget) {
    try {
      const api = MetAgent.extApi;
      api?.storage?.local?.get("metagent_widget_pos", (res) => {
        const pos = res?.metagent_widget_pos;
        if (pos && typeof pos.left === "number") {
          const pad = 8;
          const maxLeft = Math.max(pad, window.innerWidth - (widget.offsetWidth || 312) - pad);
          const left = Math.max(pad, Math.min(maxLeft, pos.left));

          let bottom = 14;
          if (typeof pos.bottom === "number") {
            const maxBottom = Math.max(pad, window.innerHeight - (widget.offsetHeight || 385) - pad);
            bottom = Math.max(pad, Math.min(maxBottom, pos.bottom));
          } else if (typeof pos.top === "number") {
            const widgetH = widget.offsetHeight || 385;
            bottom = Math.max(pad, window.innerHeight - (pos.top + widgetH));
          }

          widget.style.top = "auto";
          widget.style.right = "auto";
          widget.style.left = `${left}px`;
          widget.style.bottom = `${bottom}px`;
        }
      });
    } catch {}
  };

  /* ── Hotkey Preferences & Header Tooltips ─────────────────────── */

  MetAgent.updateHeaderTooltips = function() {
    const hk = MetAgent.state.hotkeys || MetAgent.defaultHotkeys;
    const btnToggle = document.getElementById("metagent-toggle");
    const btnFilter = document.getElementById("metagent-btn-filter");
    const btnRefresh = document.getElementById("metagent-btn-refresh");
    const btnRecents = document.getElementById("metagent-btn-recents");
    const btnSettings = document.getElementById("metagent-btn-settings");

    if (btnToggle) btnToggle.title = `Collapse / Expand (${hk.toggleWidget?.label || "Alt + M"})`;
    if (btnFilter) btnFilter.title = `Filter & Sort Pools (${hk.toggleFilter?.label || "Alt + F"})`;
    if (btnRefresh) btnRefresh.title = `Refresh Live Data (${hk.refreshPools?.label || "Alt + R"})`;
    if (btnRecents) btnRecents.title = `Recently Scanned Tokens (${hk.toggleRecents?.label || "Alt + H"})`;
    if (btnSettings) btnSettings.title = `Hotkey & Shortcut Settings`;
  };

  MetAgent.loadSavedHotkeys = function() {
    try {
      const api = MetAgent.extApi;
      api?.storage?.local?.get("metagent_hotkeys", (res) => {
        if (res?.metagent_hotkeys && typeof res.metagent_hotkeys === "object") {
          MetAgent.state.hotkeys = {
            ...MetAgent.defaultHotkeys,
            ...res.metagent_hotkeys
          };
          MetAgent.updateHeaderTooltips();
        }
      });
    } catch {}
  };

  MetAgent.saveHotkeys = function(newHotkeys) {
    MetAgent.state.hotkeys = { ...newHotkeys };
    try {
      const api = MetAgent.extApi;
      api?.storage?.local?.set({ metagent_hotkeys: newHotkeys });
    } catch {}
  };

  /* ── Recent Tokens History & Drawer ─────────────────────────── */

  MetAgent.saveRecentToken = function(mint, symbol, poolsCount) {
    if (!mint || !MetAgent.isValidSolanaAddress(mint)) return;
    try {
      const api = MetAgent.extApi;
      api?.storage?.local?.get("metagent_recent_tokens", (res) => {
        let recents = res?.metagent_recent_tokens || [];
        recents = recents.filter((item) => item.mint !== mint);
        recents.unshift({
          mint: mint,
          symbol: symbol || "Unknown",
          poolsCount: poolsCount || 0,
          timestamp: Date.now()
        });
        recents = recents.slice(0, 10);
        api?.storage?.local?.set({ metagent_recent_tokens: recents });
      });
    } catch {}
  };

  MetAgent.toggleRecentsDrawer = function() {
    const s = MetAgent.state;
    s.isRecentsOpen = !s.isRecentsOpen;
    const drawer = document.getElementById("metagent-recents-drawer");
    if (!drawer) return;

    if (s.isRecentsOpen) {
      MetAgent.renderRecentsDrawer();
      drawer.style.display = "block";
    } else {
      drawer.style.display = "none";
    }
  };

  MetAgent.clearRecents = function() {
    try {
      const api = MetAgent.extApi;
      api?.storage?.local?.remove("metagent_recent_tokens", () => {
        MetAgent.renderRecentsDrawer();
      });
    } catch {}
  };

  MetAgent.renderRecentsDrawer = function() {
    const listEl = document.getElementById("metagent-recents-list");
    if (!listEl) return;

    try {
      const api = MetAgent.extApi;
      api?.storage?.local?.get("metagent_recent_tokens", (res) => {
        const rawRecents = res?.metagent_recent_tokens || [];
        const s = MetAgent.state;

        // Check if a mint matches the token currently active on the page
        const isCurrentToken = (mint) => {
          if (!mint) return false;
          const m = mint.toLowerCase();
          if (s.currentMint && s.currentMint.toLowerCase() === m) return true;
          if (s.currentTokenMint && s.currentTokenMint.toLowerCase() === m) return true;
          if (Array.isArray(s.cachedAllPools)) {
            for (const p of s.cachedAllPools) {
              if (p._tokenMint && p._tokenMint.toLowerCase() === m) return true;
              if (p.baseToken?.address && p.baseToken.address.toLowerCase() === m) return true;
              if (p.address && p.address.toLowerCase() === m) return true;
            }
          }
          return false;
        };

        // Exclude the token that is currently the main token on the page, and limit to max 3 tokens
        const recents = rawRecents.filter((item) => !isCurrentToken(item.mint)).slice(0, 3);

        if (recents.length === 0) {
          listEl.innerHTML = `<div class="metagent-recents-empty">No other recently scanned tokens</div>`;
          return;
        }

        let html = "";
        recents.forEach((item) => {
          const timeStr = MetAgent.formatTimeAgo(item.timestamp);
          html += `
            <div class="metagent-recent-item" data-load-mint="${item.mint}" title="Scan Meteora pools for ${item.symbol || 'token'} (${item.mint})">
              <div class="metagent-recent-info">
                <span class="metagent-recent-symbol">${item.symbol || "SOL"}</span>
                <span class="metagent-recent-mint">${MetAgent.truncateAddr(item.mint)}</span>
              </div>
              <div class="metagent-recent-meta">
                <span class="metagent-recent-badge">${item.poolsCount} pool${item.poolsCount !== 1 ? "s" : ""}</span>
                <span class="metagent-recent-time">${timeStr}</span>
              </div>
            </div>
          `;
        });
        listEl.innerHTML = html;

        listEl.querySelectorAll("[data-load-mint]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const targetMint = btn.getAttribute("data-load-mint");
            if (targetMint) {
              MetAgent.toggleRecentsDrawer();
              MetAgent.loadTokenExplicitly(targetMint);
            }
          });
        });
      });
    } catch {
      listEl.innerHTML = `<div class="metagent-recents-empty">Unable to access recent storage</div>`;
    }
  };

  MetAgent.loadTokenExplicitly = async function(mint) {
    const s = MetAgent.state;
    if (s.isScanning) return;

    s.currentMint = mint;
    s.cachedAllPools = [];
    s.cachedBenchmarkPrice = null;
    s.cachedMarketCap = null;
    s.expandedCards.clear();
    MetAgent.resetFilterState();

    if (!s.widgetEl) MetAgent.createWidget();
    MetAgent.showLoading(true);
    MetAgent.setStatus("Scanning…", "active");

    try {
      const { tokenMint, pools, benchmarkPrice, marketCap } = await MetAgent.fetchAllMeteoraPools(mint);
      if (mint !== s.currentMint) return;

      s.currentTokenMint = tokenMint || mint;
      s.cachedAllPools = pools;
      s.cachedBenchmarkPrice = benchmarkPrice;
      s.cachedMarketCap = marketCap;

      if (pools.length === 0) {
        MetAgent.renderNoPools(tokenMint || mint);
        MetAgent.setStatus("No pools", "idle");
      } else {
        MetAgent.renderPoolsView();
        MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
        MetAgent.saveRecentToken(tokenMint || mint, pools[0]?.baseToken?.symbol, pools.length);
        MetAgent.startAutoPoll();
      }
    } catch (err) {
      MetAgent.renderError(err.message || "Network error");
      MetAgent.setStatus("Error", "error");
    } finally {
      s.isScanning = false;
      MetAgent.showLoading(false);
    }
  };

  /* ── Live Refresh & 30-Second Auto-Poll ─────────────────────── */

  MetAgent.refreshLive = async function(isSilent = false) {
    const s = MetAgent.state;
    if (s.isScanning || !s.currentMint) return;

    const refreshBtn = document.getElementById("metagent-btn-refresh");
    if (refreshBtn) {
      if (refreshBtn.disabled) return;
      refreshBtn.disabled = true;
      refreshBtn.classList.add("metagent-refreshing");
    }

    if (!isSilent) {
      MetAgent.setStatus("Refreshing…", "active");
    }

    const targetAddr = s.currentMint;
    try {
      const { tokenMint, pools, benchmarkPrice, marketCap } = await MetAgent.fetchAllMeteoraPools(targetAddr);
      // Abort if user navigated to a different token while request was in-flight
      if (targetAddr !== s.currentMint) return;

      s.currentTokenMint = tokenMint || targetAddr;
      s.cachedAllPools = pools;
      s.cachedBenchmarkPrice = benchmarkPrice;
      s.cachedMarketCap = marketCap;

      if (pools.length === 0) {
        MetAgent.renderNoPools(tokenMint || targetAddr);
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
        MetAgent.saveRecentToken(tokenMint || targetAddr, pools[0]?.baseToken?.symbol, pools.length);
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
      if (refreshBtn) {
        setTimeout(() => {
          refreshBtn.classList.remove("metagent-refreshing");
          refreshBtn.disabled = false;
        }, 600);
      }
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

  MetAgent.closeWidget = function() {
    const s = MetAgent.state;
    MetAgent.stopAutoPoll();
    if (s.modalOverlayEl) {
      s.modalOverlayEl.remove();
      s.modalOverlayEl = null;
    }
    const lingeringModal = document.getElementById("metagent-modal-overlay");
    if (lingeringModal) lingeringModal.remove();

    if (s.settingsOverlayEl) {
      s.settingsOverlayEl.remove();
      s.settingsOverlayEl = null;
    }
    const lingeringSettings = document.getElementById("metagent-settings-overlay");
    if (lingeringSettings) lingeringSettings.remove();

    if (s.widgetEl) {
      s.widgetEl.remove();
      s.widgetEl = null;
    }
    if (s.scanInterval) {
      clearInterval(s.scanInterval);
      s.scanInterval = null;
    }
    window.__METAGENT_INJECTED__ = false;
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
      s.expandedCards.clear();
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
      s.expandedCards.clear();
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
      const { tokenMint, pools, benchmarkPrice, marketCap } = await MetAgent.fetchAllMeteoraPools(mint);

      // If user navigated away during fetch, ignore results
      if (mint !== s.currentMint) return;

      s.currentTokenMint = tokenMint || mint;
      s.cachedAllPools = pools;
      s.cachedBenchmarkPrice = benchmarkPrice;
      s.cachedMarketCap = marketCap;

      if (pools.length === 0) {
        MetAgent.renderNoPools(tokenMint || mint);
        MetAgent.setStatus("No pools", "idle");
      } else {
        MetAgent.renderPoolsView();
        MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
        MetAgent.saveRecentToken(tokenMint || mint, pools[0]?.baseToken?.symbol, pools.length);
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
        s.cachedAllPools = [];
        s.cachedBenchmarkPrice = null;
        s.cachedMarketCap = null;
        s.expandedCards.clear();
        MetAgent.resetFilterState();
        if (s.isFilterMenuOpen) {
          MetAgent.closeFilterModal();
        }
        if (s.isSettingsOpen) {
          MetAgent.closeSettingsModal();
        }
      }
    }

    MetAgent.eventMatchesHotkey = function(e, hk) {
      if (!hk || !hk.code) return false;
      if (!!hk.alt !== !!e.altKey) return false;
      if (!!hk.ctrl !== (!!e.ctrlKey || !!e.metaKey)) return false;
      if (!!hk.shift !== !!e.shiftKey) return false;

      const eCode = e.code ? e.code.toUpperCase() : "";
      const hkCode = hk.code ? hk.code.toUpperCase() : "";
      const eKey = e.key ? e.key.toUpperCase() : "";
      const hkChar = hk.keyChar ? hk.keyChar.toUpperCase() : "";

      return (eCode && eCode === hkCode) || (eKey && eKey === hkChar);
    };

    // Global customizable hotkeys dispatcher
    window.addEventListener("keydown", (e) => {
      const s = MetAgent.state;
      // If user is actively recording a key inside settings modal, don't intercept here
      if (s.isRecordingHotkey) return;

      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || document.activeElement?.isContentEditable) {
        return;
      }

      const hk = s.hotkeys || MetAgent.defaultHotkeys;

      // 1. Toggle Widget (Collapse / Expand)
      if (MetAgent.eventMatchesHotkey(e, hk.toggleWidget)) {
        e.preventDefault();
        e.stopPropagation();
        if (!s.widgetEl || !document.getElementById("metagent-widget")) {
          MetAgent.createWidget();
          MetAgent.scan();
        } else {
          MetAgent.toggleCollapse();
        }
        return;
      }

      // If widget is not mounted or collapsed, other in-widget shortcuts don't fire
      if (!s.widgetEl || s.isCollapsed) return;

      // 2. Open / Close Filters
      if (MetAgent.eventMatchesHotkey(e, hk.toggleFilter)) {
        e.preventDefault();
        e.stopPropagation();
        if (s.isSettingsOpen) MetAgent.closeSettingsModal();
        MetAgent.toggleFilterModal();
        return;
      }

      // 3. Live Refresh
      if (MetAgent.eventMatchesHotkey(e, hk.refreshPools)) {
        e.preventDefault();
        e.stopPropagation();
        MetAgent.refreshLive(false);
        return;
      }

      // 4. Toggle Recent Tokens Drawer
      if (MetAgent.eventMatchesHotkey(e, hk.toggleRecents)) {
        e.preventDefault();
        e.stopPropagation();
        MetAgent.toggleRecentsDrawer();
        return;
      }

      // 5. Copy Top Pool Address
      if (MetAgent.eventMatchesHotkey(e, hk.copyTopPool)) {
        e.preventDefault();
        e.stopPropagation();
        const topPool = s.cachedAllPools?.[0];
        if (topPool?.address) {
          navigator.clipboard?.writeText(topPool.address).then(() => {
            MetAgent.setStatus("Copied CA ✓", "success");
            setTimeout(() => {
              const count = s.cachedAllPools?.length || 0;
              if (!s.isScanning) {
                MetAgent.setStatus(`${count} pool${count !== 1 ? "s" : ""}`, "success");
              }
            }, 1500);
          }).catch(() => {});
        }
        return;
      }
    });

    // Close recents drawer when clicking outside
    document.addEventListener("click", (e) => {
      if (MetAgent.state.isRecentsOpen && !e.target.closest("#metagent-recents-drawer, #metagent-btn-recents")) {
        MetAgent.toggleRecentsDrawer();
      }
    });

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
  }

  setTimeout(init, 300);
})();
