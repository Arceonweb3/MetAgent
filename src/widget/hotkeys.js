/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window hotkeys: the dispatcher
   Turns a key press into a command (collapse, Settings, filters,
   copy / open the top pools, alerts). Loaded late, because the
   commands live in the files before it. Saved keys:
   src/widget/hotkey-store.js.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Main window shortcuts. The page's keydown reaches it through window; the MetAgent
// windows (src/ui/window.js) pass their keys here directly, since they keep keys from the page.
MetAgent.handleHotkey = function(e) {
  const s = MetAgent.state;
  // If user is actively recording a key inside settings modal, don't intercept here
  if (s.isRecordingHotkey) return;

  // The deep active element: focus inside MetAgent's shadow root shows up as the host on document
  const active = MetAgent.activeElement();
  const tag = active?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || active?.isContentEditable) {
    return;
  }

  const hk = s.hotkeys || MetAgent.defaultHotkeys;

  // 1. Toggle Widget (Collapse / Expand)
  if (MetAgent.hotkey.matches(e, hk.toggleWidget)) {
    e.preventDefault();
    e.stopPropagation();
    if (!s.widgetEl?.isConnected) {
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

  // The wallet view has no pool list: the filter, copy and open-pool shortcuts don't apply there
  if (s.mode === "wallet") {
    if (MetAgent.hotkey.matches(e, hk.toggleNotifications)) {
      e.preventDefault();
      e.stopPropagation();
      MetAgent.toggleNotificationsModal();
    }
    return;
  }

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
