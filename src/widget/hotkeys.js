/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window hotkeys: the dispatcher
   Turns a key press into a command (collapse, Settings, filters,
   copy / open the top pools, alerts). Saved keys:
   src/widget/hotkey-store.js.
   ────────────────────────────────────────────────────────────── */

import { matches as matchesHotkey } from "../shared/hotkey.js";
import { activeElement } from "../ui/shadow.js";
import { setWindowHotkeyHandler } from "../ui/window.js";
import { copyText } from "../ui/helpers.js";
import { defaultHotkeys, state, isRugGateBlocking } from "../state.js";
import { flashStatusError } from "./status.js";
import { createWidget } from "./shell.js";
import { getFilteredAndSortedPools } from "../filter/apply.js";
import { toggleFilterModal } from "../filter/events.js";
import { toggleSettingsModal } from "../settings/window.js";
import { toggleNotificationsModal } from "../notifications/modal.js";
import { toggleCollapse, scan } from "../scan/controller.js";

const RUG_GATE_BLOCK_MSG = "Blocked: High rug risk — click Show Pools Anyway first";

// Main window shortcuts. The page's keydown reaches it through window; the MetAgent
// windows (src/ui/window.js) pass their keys here directly, since they keep keys from the page.
export function handleHotkey(e) {
  const s = state;
  // If user is actively recording a key inside settings modal, don't intercept here
  if (s.isRecordingHotkey) return;

  // The deep active element: focus inside MetAgent's shadow root shows up as the host on document
  const active = activeElement();
  const tag = active?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || active?.isContentEditable) {
    return;
  }

  const hk = s.hotkeys || defaultHotkeys;

  // 1. Toggle Widget (Collapse / Expand)
  if (matchesHotkey(e, hk.toggleWidget)) {
    e.preventDefault();
    e.stopPropagation();
    if (!s.widgetEl?.isConnected) {
      createWidget();
      scan();
    } else {
      toggleCollapse();
    }
    return;
  }

  // 2. Open / Close Settings: also while collapsed, since the gear is the only header control left then
  if (matchesHotkey(e, hk.openSettings)) {
    e.preventDefault();
    e.stopPropagation();
    toggleSettingsModal();
    return;
  }

  // Settings covers the page: pool shortcuts would act on a view the user can't see
  if (s.isSettingsOpen) return;

  // If widget is not mounted or collapsed, other in-widget shortcuts don't fire
  if (!s.widgetEl || s.isCollapsed) return;

  // 3. Toggle Notifications (available in both token and wallet modes)
  if (matchesHotkey(e, hk.toggleNotifications)) {
    e.preventDefault();
    e.stopPropagation();
    toggleNotificationsModal();
    return;
  }

  // The wallet view has no pool list: the filter, copy and open-pool shortcuts don't apply there
  if (s.mode === "wallet") return;

  // 4. Open / Close Filters
  if (matchesHotkey(e, hk.toggleFilter)) {
    e.preventDefault();
    e.stopPropagation();
    toggleFilterModal();
    return;
  }

  // 5. Copy Top Pool Address
  if (matchesHotkey(e, hk.copyTopPool)) {
    e.preventDefault();
    e.stopPropagation();
    if (isRugGateBlocking()) {
      flashStatusError(RUG_GATE_BLOCK_MSG);
      return;
    }
    // The #1 pool as displayed (filtered + sorted), not the raw API order
    const topPool = getFilteredAndSortedPools()[0];
    if (topPool?.address) copyText(topPool.address);
    return;
  }

  // 6. Open Top Pools
  const openPoolHotkey = (hkConfig, index) => {
    if (matchesHotkey(e, hkConfig)) {
      e.preventDefault();
      e.stopPropagation();
      if (isRugGateBlocking()) {
        flashStatusError(RUG_GATE_BLOCK_MSG);
        return true;
      }
      const pool = getFilteredAndSortedPools()[index];
      const poolUrl = pool?.poolUrl || pool?.meteoraUrl;
      if (poolUrl) {
        window.open(poolUrl, "_blank", "noopener,noreferrer");
      } else {
        flashStatusError(`No pool #${index + 1}`);
      }
      return true;
    }
    return false;
  };

  if (openPoolHotkey(hk.openTop1Pool, 0)) return;
  if (openPoolHotkey(hk.openTop2Pool, 1)) return;
  openPoolHotkey(hk.openTop3Pool, 2);
}

// Overlay windows forward non-Escape keys to handleHotkey via this callback
setWindowHotkeyHandler(handleHotkey);
