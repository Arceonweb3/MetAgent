/* Main floating widget frame */

import { html, setHtml } from "../config.js";
import { shadowHost, UI_STYLES, $ } from "../ui/shadow.js";
import { BASE_CSS, SCANNER_CSS } from "../ui/style-bundles.js";
import { iconHtml } from "../ui/icons.js";
import { logoUrl } from "../ui/helpers.js";
import { defaultHotkeys, state } from "../state.js";
import { getWidgetCorner, applyWidgetCorner, openPopup } from "./controls.js";
import { toggleFilterModal } from "../filter/events.js";

const skeletonTiles = Array(8).fill(html`<span class="metagent-skel metagent-skel-tile"></span>`);

export function createWidget() {
  const root = shadowHost(UI_STYLES.scanner, [BASE_CSS, SCANNER_CSS]);
  root.querySelectorAll("#metagent-widget").forEach((el) => el.remove());

  const el = document.createElement("div");
  el.id = "metagent-widget";
  el.className = "metagent-root";
  setHtml(el, html`
    <div class="metagent-header" id="metagent-header">
      <div class="metagent-brand">
        <img class="metagent-logo" src="${logoUrl()}" width="15" height="15" alt="MetAgent" />
        <span class="metagent-title">MetAgent</span>
      </div>
      <div class="metagent-header-actions">
        <span class="metagent-status" id="metagent-status"></span>
        <button class="metagent-btn-icon" id="metagent-btn-filter" aria-label="Filter &amp; Sort Pools">
          ${iconHtml("filter", { size: 12 })}
          <span class="metagent-filter-dot" id="metagent-filter-dot"></span>
        </button>
        <button class="metagent-btn-icon" id="metagent-btn-notifications" aria-label="Alerts &amp; Watchlist">
          ${iconHtml("bell", { size: 12, strokeWidth: 1.3 })}
        </button>
        <button class="metagent-btn-icon" id="metagent-btn-settings" aria-label="Settings">
          ${iconHtml("gear", { size: 12 })}
        </button>
      </div>
    </div>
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

  if (state.mode === "wallet") el.dataset.mode = "wallet";
  applyWidgetCorner(getWidgetCorner(), el);
  root.appendChild(el);
  state.widgetEl = el;
  if (state.isCollapsed) paintCollapsed(true);

  $("metagent-btn-notifications")?.addEventListener("click", () => openPopup("alerts"));
  $("metagent-btn-filter")?.addEventListener("click", toggleFilterModal);
  $("metagent-btn-settings")?.addEventListener("click", () => openPopup("settings"));
  updateHeaderTooltips();
  return el;
}

export function updateHeaderTooltips() {
  const hk = state.hotkeys || defaultHotkeys;
  const setTip = (buttonId, text, hotkeyId, fallback) =>
    $(buttonId)?.setAttribute("aria-label", `${text} (${hk[hotkeyId]?.label || fallback})`);
  setTip("metagent-btn-filter", "Filter & Sort Pools", "toggleFilter", "Alt + F");
  setTip("metagent-btn-settings", "Settings", "openSettings", "Alt + S");
  setTip("metagent-btn-notifications", "Alerts & Watchlist", "toggleNotifications", "Alt + P");
}

export function paintCollapsed(collapsed) {
  const widget = state.widgetEl || $("metagent-widget");
  const body = $("metagent-body");
  if (body) body.style.display = collapsed ? "none" : "";
  if (widget) widget.classList.toggle("metagent-is-collapsed", collapsed);
}
