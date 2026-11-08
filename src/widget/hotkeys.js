/* ──────────────────────────────────────────────────────────────
   MetAgent — Keyboard Shortcut Preferences & Global Dispatcher
   Manages user hotkey preferences, header button labels,
   and dispatches global shortcut commands.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.updateHeaderTooltips = function() {
  const hk = MetAgent.state.hotkeys || MetAgent.defaultHotkeys;
  const btnFilter = document.getElementById("metagent-btn-filter");
  const btnSettings = document.getElementById("metagent-btn-settings");
  const btnNotifications = document.getElementById("metagent-btn-notifications");

  if (btnFilter) btnFilter.setAttribute("aria-label", `Filter & Sort Pools (${hk.toggleFilter?.label || "Alt + F"})`);
  if (btnSettings) btnSettings.setAttribute("aria-label", `Settings (${hk.openSettings?.label || "Alt + S"})`);
  if (btnNotifications) btnNotifications.setAttribute("aria-label", `Telegram Alerts & Watchlist (${hk.toggleNotifications?.label || "Alt + P"})`);
};

MetAgent.loadSavedHotkeys = function() {
  try {
    const api = MetAgent.extApi;
    const key = MetAgent.KEYS.hotkeys;
    api.storage.local.get(key, (res) => {
      const saved = res?.[key];
      if (saved && typeof saved === "object") {
        const merged = { ...MetAgent.defaultHotkeys };
        for (const id of Object.keys(MetAgent.defaultHotkeys)) {
          if (saved[id]) merged[id] = saved[id];
        }
        MetAgent.state.hotkeys = merged;
        MetAgent.updateHeaderTooltips();
      }
    });
  } catch {}
};

// Resolves to true once the hotkeys are stored, false when the write failed
MetAgent.saveHotkeys = function(newHotkeys) {
  MetAgent.state.hotkeys = { ...newHotkeys };
  const api = MetAgent.extApi;
  return new Promise((resolve) => {
    try {
      api.storage.local.set({ [MetAgent.KEYS.hotkeys]: newHotkeys }, () => {
        const err = api.runtime.lastError;
        if (err) console.warn("[MetAgent] Could not save hotkeys:", err.message);
        resolve(!err);
      });
    } catch (e) {
      console.warn("[MetAgent] Could not save hotkeys:", e);
      resolve(false);
    }
  });
};

// Main window shortcuts. The page's keydown reaches it through window; the MetAgent
// windows (src/ui/window.js) pass their keys here directly, since they keep keys from the page.
MetAgent.handleHotkey = function(e) {
  const s = MetAgent.state;
  // If user is actively recording a key inside settings modal, don't intercept here
  if (s.isRecordingHotkey) return;

  const tag = document.activeElement?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || document.activeElement?.isContentEditable) {
    return;
  }

  const hk = s.hotkeys || MetAgent.defaultHotkeys;

  // 1. Toggle Widget (Collapse / Expand)
  if (MetAgent.hotkey.matches(e, hk.toggleWidget)) {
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

  // 2. Open / Close Settings: also while collapsed, since the gear is the only header control left then
  if (MetAgent.hotkey.matches(e, hk.openSettings)) {
    e.preventDefault();
    e.stopPropagation();
    MetAgent.toggleSettingsModal();
    return;
  }

  // Settings covers the page: pool shortcuts would act on a view the user can't see
  if (s.isSettingsOpen) return;

  // If widget is not mounted or collapsed, other in-widget shortcuts don't fire
  if (!s.widgetEl || s.isCollapsed) return;

  // 2. Open / Close Filters
  if (MetAgent.hotkey.matches(e, hk.toggleFilter)) {
    e.preventDefault();
    e.stopPropagation();
    MetAgent.toggleFilterModal();
    return;
  }

  // 3. Copy Top Pool Address
  if (MetAgent.hotkey.matches(e, hk.copyTopPool)) {
    e.preventDefault();
    e.stopPropagation();
    if (MetAgent.isRugGateBlocking()) {
      MetAgent.flashStatusError("Blocked: High rug risk — click Show Pools Anyway first");
      return;
    }
    // The #1 pool as displayed (filtered + sorted), not the raw API order
    const topPool = MetAgent.getFilteredAndSortedPools()[0];
    if (topPool?.address) MetAgent.copyText(topPool.address);
    return;
  }

  // 4. Open Top Pools
  const openPoolHotkey = (hkConfig, index) => {
    if (MetAgent.hotkey.matches(e, hkConfig)) {
      e.preventDefault();
      e.stopPropagation();
      if (MetAgent.isRugGateBlocking()) {
        MetAgent.flashStatusError("Blocked: High rug risk — click Show Pools Anyway first");
        return true;
      }
      const pool = MetAgent.getFilteredAndSortedPools()[index];
      if (pool && pool.meteoraUrl) {
        window.open(pool.meteoraUrl, "_blank", "noopener,noreferrer");
      } else {
        MetAgent.flashStatusError(`No pool #${index + 1}`);
      }
      return true;
    }
    return false;
  };

  if (openPoolHotkey(hk.openTop1Pool, 0)) return;
  if (openPoolHotkey(hk.openTop2Pool, 1)) return;
  if (openPoolHotkey(hk.openTop3Pool, 2)) return;

  // 5. Toggle Notifications
  if (MetAgent.hotkey.matches(e, hk.toggleNotifications)) {
    e.preventDefault();
    e.stopPropagation();
    MetAgent.toggleNotificationsModal();
    return;
  }
};

MetAgent.setupGlobalHotkeys = function() {
  window.addEventListener("keydown", MetAgent.handleHotkey);
};
