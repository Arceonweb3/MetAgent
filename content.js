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
      <div class="metagent-header" id="metagent-header">
        <div class="metagent-brand">
          <img class="metagent-logo-img" src="${MetAgent.METEORA_LOGO_BASE64}" width="15" height="15" alt="Meteora" />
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
          <button class="metagent-btn-icon" id="metagent-toggle" title="Collapse / Expand">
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

    // Initialize the centered filter modal
    MetAgent.createFilterModal();

    // Attach header action listeners
    document.getElementById("metagent-toggle")?.addEventListener("click", MetAgent.toggleCollapse);
    document.getElementById("metagent-close")?.addEventListener("click", MetAgent.closeWidget);
    document.getElementById("metagent-header")?.addEventListener("dblclick", MetAgent.toggleCollapse);
    document.getElementById("metagent-btn-filter")?.addEventListener("click", MetAgent.toggleFilterModal);

    const api = MetAgent.extApi;
    api?.runtime?.onMessage?.addListener((msg, _, sendResponse) => {
      if (msg.type === "METAGENT_PING") sendResponse({ alive: true });
    });

    return el;
  };

  MetAgent.toggleCollapse = function() {
    const s = MetAgent.state;
    s.isCollapsed = !s.isCollapsed;
    const body = document.getElementById("metagent-body");
    const overlay = document.getElementById("metagent-modal-overlay");
    const btn = document.getElementById("metagent-toggle");
    if (s.isCollapsed) {
      if (body) body.style.display = "none";
      if (overlay) {
        overlay.classList.remove("metagent-modal-open");
        overlay.style.display = "none";
        s.isFilterMenuOpen = false;
      }
      btn?.classList.add("metagent-collapsed");
    } else {
      if (body) body.style.display = "";
      btn?.classList.remove("metagent-collapsed");
    }
  };

  MetAgent.closeWidget = function() {
    const s = MetAgent.state;
    if (s.modalOverlayEl) {
      s.modalOverlayEl.remove();
      s.modalOverlayEl = null;
    }
    const lingeringModal = document.getElementById("metagent-modal-overlay");
    if (lingeringModal) lingeringModal.remove();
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

      s.cachedAllPools = pools;
      s.cachedBenchmarkPrice = benchmarkPrice;
      s.cachedMarketCap = marketCap;

      if (pools.length === 0) {
        MetAgent.renderNoPools(tokenMint || mint);
        MetAgent.setStatus("No pools", "idle");
      } else {
        MetAgent.renderPoolsView();
        MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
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
      }
    }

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
