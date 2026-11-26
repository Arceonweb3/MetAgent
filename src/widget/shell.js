/* ──────────────────────────────────────────────────────────────
   MetAgent — The main window's frame
   Builds the widget (header, status pill, filter / alerts /
   Settings buttons, body with the loading skeleton and the content
   area that src/cards/render.js fills), keeps the header tooltips in step
   with the hotkeys, and paints the collapsed or expanded look.
   What collapsing *does* (saving it, pausing the scan) is
   setCollapsed in src/scan/controller.js.
   ────────────────────────────────────────────────────────────── */

import { html, setHtml } from "../config.js";
import { shadowHost, UI_STYLES, $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { paintTheme, themeLogo } from "../theme.js";
import { defaultHotkeys, state } from "../state.js";
import { getWidgetCorner, applyWidgetCorner, restoreWidgetPosition } from "./position.js";
import { createFilterModal, toggleFilterModal } from "../filter/events.js";
import { createSettingsModal, toggleSettingsModal } from "../settings/window.js";
import { createNotificationsModal, toggleNotificationsModal } from "../notifications/modal.js";

const skeletonTiles = Array(8).fill(html`<span class="metagent-skel metagent-skel-tile"></span>`);
/** @type {number | null} */
let modalIdleId = null;
let modalIdleIsRic = false;

export function cancelModalIdle() {
  if (modalIdleId == null) return;
  if (modalIdleIsRic && typeof cancelIdleCallback === "function") cancelIdleCallback(modalIdleId);
  else clearTimeout(modalIdleId);
  modalIdleId = null;
  modalIdleIsRic = false;
}

export function createWidget() {
  const root = shadowHost(UI_STYLES.scanner);
  root.querySelectorAll("#metagent-widget").forEach((el) => el.remove());

  const el = document.createElement("div");
  el.id = "metagent-widget";
  el.className = "metagent-root";
  setHtml(el, html`
    <div class="metagent-header" id="metagent-header">
      <div class="metagent-brand">
        <img class="metagent-logo" src="${themeLogo()}" width="15" height="15" alt="MetAgent" />
        <span class="metagent-title">MetAgent</span>
      </div>
      <div class="metagent-header-actions">
        <span class="metagent-status" id="metagent-status"></span>
        <!-- Separate Filter Menu Button with active dot -->
        <button class="metagent-btn-icon" id="metagent-btn-filter" aria-label="Filter &amp; Sort Pools">
          ${iconHtml("filter", { size: 12 })}
          <span class="metagent-filter-dot" id="metagent-filter-dot"></span>
        </button>
        <!-- Notifications Button -->
        <button class="metagent-btn-icon" id="metagent-btn-notifications" aria-label="Alerts &amp; Watchlist">
          ${iconHtml("bell", { size: 12, strokeWidth: 1.3 })}
        </button>
        <!-- Settings: strategies, wallet, backup, hotkeys. Collapsing is by hotkey only. -->
        <button class="metagent-btn-icon" id="metagent-btn-settings" aria-label="Settings">
          ${iconHtml("gear", { size: 12 })}
        </button>
      </div>
    </div>

    <!-- Main Widget Body -->
    <div class="metagent-body" id="metagent-body">
      <div class="metagent-loading" id="metagent-loading" role="status" aria-label="Scanning for pools">
        <div class="metagent-skel-bar"><span class="metagent-skel metagent-skel-symbol"></span><span class="metagent-skel metagent-skel-chips"></span></div>
        <div class="metagent-skel-card">
          <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
          <div class="metagent-skel-grid">${skeletonTiles}</div>
        </div>
        <div class="metagent-skel-card">
          <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
          <div class="metagent-skel-grid">${skeletonTiles}</div>
        </div>
        <div class="metagent-skel-footer"><span class="metagent-skel metagent-skel-action"></span><span class="metagent-skel metagent-skel-action"></span></div>
      </div>
      <div class="metagent-content" id="metagent-content"></div>
    </div>
  `);

  // The wallet view is taller and wider (styles/cards/wallet.css)
  if (state.mode === "wallet") el.dataset.mode = "wallet";
  paintTheme(el);
  // Corner before the first paint, so it never shows up in the wrong one
  applyWidgetCorner(getWidgetCorner(), el);
  root.appendChild(el);
  state.widgetEl = el;

  // Re-created widgets keep the shared collapsed state
  restoreWidgetPosition();
  if (state.isCollapsed) paintCollapsed(true);

  // The modals are built when the browser is idle, so they don't delay the first scan.
  // Opening one before that builds it on demand (see the open*Modal functions).
  const buildModals = () => {
    modalIdleId = null;
    modalIdleIsRic = false;
    if (!state.widgetEl?.isConnected) return;
    if (!$("metagent-modal-overlay")) createFilterModal();
    if (!$("metagent-settings-overlay")) createSettingsModal();
    if (!$("metagent-notifications-overlay")) createNotificationsModal();
  };
  cancelModalIdle();
  if (typeof requestIdleCallback === "function") {
    modalIdleIsRic = true;
    modalIdleId = requestIdleCallback(buildModals, { timeout: 2000 });
  } else {
    modalIdleIsRic = false;
    modalIdleId = setTimeout(buildModals, 300);
  }

  // Attach header action listeners
  $("metagent-btn-notifications")?.addEventListener("click", () => toggleNotificationsModal());
  $("metagent-btn-filter")?.addEventListener("click", toggleFilterModal);
  $("metagent-btn-settings")?.addEventListener("click", toggleSettingsModal);

  // Refresh tooltips with active shortcut keys
  updateHeaderTooltips();

  return el;
}

// The header buttons' accessible names include their current hotkeys
export function updateHeaderTooltips() {
  const hk = state.hotkeys || defaultHotkeys;
  const name = (buttonId, text, hotkeyId, fallback) =>
    $(buttonId)?.setAttribute("aria-label", `${text} (${hk[hotkeyId]?.label || fallback})`);
  name("metagent-btn-filter", "Filter & Sort Pools", "toggleFilter", "Alt + F");
  name("metagent-btn-settings", "Settings", "openSettings", "Alt + S");
  name("metagent-btn-notifications", "Alerts & Watchlist", "toggleNotifications", "Alt + P");
}

// The collapsed (header only) or expanded look. The stylesheet anchors the widget to its corner's
// edge (data-corner, src/widget/position.js), so it folds toward that edge: up in a top corner,
// down in a bottom corner. Nothing is measured, so this doesn't wait for the stylesheets.
export function paintCollapsed(collapsed) {
  const widget = state.widgetEl || $("metagent-widget");
  const body = $("metagent-body");
  if (body) body.style.display = collapsed ? "none" : "";
  if (widget) widget.classList.toggle("metagent-is-collapsed", collapsed);
}
