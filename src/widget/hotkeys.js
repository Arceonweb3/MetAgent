/* ──────────────────────────────────────────────────────────────
   MetAgent — Keyboard Shortcut Preferences & Global Dispatcher
   Manages user hotkey preferences, header action tooltips,
   and dispatches global shortcut commands.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.updateHeaderTooltips = function() {
  const hk = MetAgent.state.hotkeys || MetAgent.defaultHotkeys;
  const btnToggle = document.getElementById("metagent-toggle");
  const btnFilter = document.getElementById("metagent-btn-filter");
  const btnRecents = document.getElementById("metagent-btn-recents");
  const btnSettings = document.getElementById("metagent-btn-settings");

  if (btnToggle) btnToggle.title = `Collapse / Expand (${hk.toggleWidget?.label || "Alt + M"})`;
  if (btnFilter) btnFilter.title = `Filter & Sort Pools (${hk.toggleFilter?.label || "Alt + F"})`;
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
  } catch (e) {
    console.warn("[MetAgent] Could not save hotkeys:", e);
  }
};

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

MetAgent.setupGlobalHotkeys = function() {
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
      if (s.isNotificationsOpen) MetAgent.closeNotificationsModal();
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

    // 6. Open Top Pools
    const openPoolHotkey = (hkConfig, index) => {
      if (MetAgent.eventMatchesHotkey(e, hkConfig)) {
        e.preventDefault();
        e.stopPropagation();
        const filtered = MetAgent.getFilteredAndSortedPools ? MetAgent.getFilteredAndSortedPools() : [];
        const pool = filtered[index];
        if (pool && pool.meteoraUrl) {
          window.open(pool.meteoraUrl, '_blank');
        } else {
          MetAgent.setStatus(`No pool #${index + 1}`, "error");
          setTimeout(() => {
            const count = s.cachedAllPools?.length || 0;
            if (!s.isScanning) {
              MetAgent.setStatus(`${count} pool${count !== 1 ? "s" : ""}`, "success");
            }
          }, 1500);
        }
        return true;
      }
      return false;
    };

    if (openPoolHotkey(hk.openTop1Pool, 0)) return;
    if (openPoolHotkey(hk.openTop2Pool, 1)) return;
    if (openPoolHotkey(hk.openTop3Pool, 2)) return;

    // 7. Toggle Notifications
    if (MetAgent.eventMatchesHotkey(e, hk.toggleNotifications)) {
      e.preventDefault();
      e.stopPropagation();
      if (s.isSettingsOpen) MetAgent.closeSettingsModal();
      if (s.isFilterMenuOpen) MetAgent.closeFilterModal();
      MetAgent.toggleNotificationsModal();
      return;
    }
  });

  // Close recents drawer when clicking outside
  document.addEventListener("click", (e) => {
    if (MetAgent.state.isRecentsOpen && !e.target.closest("#metagent-recents-drawer, #metagent-btn-recents")) {
      MetAgent.toggleRecentsDrawer();
    }
  });
};
