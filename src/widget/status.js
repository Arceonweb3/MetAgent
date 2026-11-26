/* ──────────────────────────────────────────────────────────────
   MetAgent — Status indicators
   What the main window shows about itself: the status pill in the
   header, the loading skeleton, the active-filter dot, and the
   blinking tab title when a watched token got a pool. Each one
   looks its element up by id, so it works before the widget
   exists (and does nothing then). Loaded early: any file may
   report a status.
   ────────────────────────────────────────────────────────────── */

import { $ } from "../ui/shadow.js";
import { isFilterActive } from "../state.js";

// The pill shows a short state: a shimmer while loading / Active / Idle / Error. The detail
// ("Auto-refresh failing: …", "Telegram error: …") is its tooltip and accessible description.
const STATUS_LABELS = { loading: "", success: "Active", idle: "Idle", error: "Error" };
let statusBase = { text: "", type: "idle" };
/** @type {ReturnType<typeof setTimeout> | null} */
let statusFlashTimer = null;

function paintStatus(type, detail) {
  const el = $("metagent-status");
  if (!el) return;
  const known = Object.hasOwn(STATUS_LABELS, type) ? type : "idle";
  el.textContent = STATUS_LABELS[known];
  el.className = `metagent-status metagent-status-${known}`;
  // Only details that say more than the label itself
  const tip = detail && detail !== STATUS_LABELS[known] ? String(detail) : "";
  if (tip) {
    el.title = tip;
    el.setAttribute("aria-description", tip);
  } else {
    el.removeAttribute("title");
    el.removeAttribute("aria-description");
  }
}

// type: "loading" | "success" | "idle" | "error"; text: the detail, shown as the pill's tooltip
export function setStatus(text, type = "idle") {
  if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
  statusBase = { text, type };
  paintStatus(type, text);
}

// Short-lived error for a failed user action: shows "Error" (detail as tooltip), then the previous state
export function flashStatusError(detail, ms = 2500) {
  if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
  paintStatus("error", detail);
  statusFlashTimer = setTimeout(() => paintStatus(statusBase.type, statusBase.text), ms);
}

export function showLoading(show) {
  const loading = $("metagent-loading");
  const content = $("metagent-content");
  if (loading) loading.style.display = show ? "flex" : "none";
  if (content) {
    if (!show && content.firstChild) content.style.display = "flex";
    else if (show) content.style.display = "none";
  }
}

// The dot on the filter button: lit while any filter differs from the defaults
export function syncFilterDot() {
  const dot = $("metagent-filter-dot");
  if (dot) dot.style.display = isFilterActive() ? "block" : "none";
}

// One shared title blinker, so overlapping alerts can't stack timers or lose the page title.
// The page may rename itself meanwhile (an in-page navigation): that newer title is the one to keep.
const BLINK_TITLE = "(1) Pool Found!";
/** @type {ReturnType<typeof setInterval> | null} */
let blinkTimer = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let blinkAutoStopTimer = null;
/** @type {(() => void) | null} */
let stopBlinkFn = null;

export function startTitleBlink() {
  if (blinkTimer) return;
  let pageTitle = document.title;
  let blinkCount = 0;
  const stop = () => {
    if (blinkTimer != null) clearInterval(blinkTimer);
    blinkTimer = null;
    if (blinkAutoStopTimer != null) clearTimeout(blinkAutoStopTimer);
    blinkAutoStopTimer = null;
    if (stopBlinkFn === stop) stopBlinkFn = null;
    if (document.title === BLINK_TITLE) document.title = pageTitle;
    document.removeEventListener("click", stop);
  };
  stopBlinkFn = stop;
  document.addEventListener("click", stop);
  // Stop after 5 seconds if already in active tab
  if (!document.hidden) blinkAutoStopTimer = setTimeout(() => { if (blinkTimer) stop(); }, 5000);
  blinkTimer = setInterval(() => {
    if (document.title !== BLINK_TITLE) pageTitle = document.title;
    document.title = (blinkCount % 2 === 0) ? BLINK_TITLE : pageTitle;
    blinkCount++;
    if (blinkCount > 50) stop();
  }, 800);
}

export function stopStatusTimers() {
  if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
  statusFlashTimer = null;
  stopBlinkFn?.();
}
