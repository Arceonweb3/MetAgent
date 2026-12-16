import { KEYS, MSG, tell } from "../shared/protocol.js";
import { sanitizeHotkeyMap } from "../shared/hotkey.js";
import { createStore } from "../shared/store.js";
import { WIDGET_CORNERS, DEFAULT_WIDGET_CORNER } from "../config.js";
import { $ } from "../ui/shadow.js";
import { defaultHotkeys, state, isFilterActive } from "../state.js";

/** @param {"stats" | "alerts" | "settings" | "account"} tab @param {string} [section] */
export const openPopup = (tab, section) => tell({ type: MSG.OPEN_POPUP, tab, section });

const sanitizeCorner = (raw) => (WIDGET_CORNERS.includes(raw) ? raw : DEFAULT_WIDGET_CORNER);
const cornerStore = createStore(KEYS.widgetCorner, { sanitize: sanitizeCorner });
/** @type {(() => void) | null} */
let stopCornerWatch = null;

export const getWidgetCorner = () => state.widgetCorner || DEFAULT_WIDGET_CORNER;

export function applyWidgetCorner(corner, widget = state.widgetEl) {
  const next = sanitizeCorner(corner);
  state.widgetCorner = next;
  if (widget) widget.dataset.corner = next;
}

export function saveWidgetCorner(corner) {
  applyWidgetCorner(corner);
  return cornerStore.set(state.widgetCorner).then(
    () => true,
    (e) => { console.warn("[MetAgent] Could not save the window position:", e.message); return false; }
  );
}

/** @param {{ hasInitial?: boolean, initial?: any }} [opts] */
export function loadWidgetCorner(opts = undefined) {
  try { stopCornerWatch?.(); stopCornerWatch = cornerStore.watch(applyWidgetCorner); } catch {}
  if (opts?.hasInitial) { applyWidgetCorner(opts.initial); return Promise.resolve(); }
  return cornerStore.load().then(applyWidgetCorner, () => applyWidgetCorner());
}

export function stopWidgetCornerWatch() {
  try { stopCornerWatch?.(); } catch {}
  stopCornerWatch = null;
}

export const sanitizeHotkeys = (input) => sanitizeHotkeyMap(input, defaultHotkeys);

export const hotkeyStore = createStore(KEYS.hotkeys, { sanitize: sanitizeHotkeys });

/** @param {{ hasInitial?: boolean, initial?: any }} [opts] */
export async function loadSavedHotkeys(opts = undefined) {
  state.hotkeys = opts?.hasInitial ? sanitizeHotkeys(opts.initial) : await hotkeyStore.load();
}

export function saveHotkeys(hotkeys) {
  const next = sanitizeHotkeys(hotkeys);
  return hotkeyStore.set(next).then(
    () => { state.hotkeys = next; return true; },
    (e) => { console.warn("[MetAgent] Could not save hotkeys:", e.message); return false; }
  );
}

const STATUS_LABELS = { loading: "", success: "Active", idle: "Idle", error: "Error" };
const BLINK_TITLE = "(1) Pool Found!";
let statusBase = { text: "", type: "idle" };
/** @type {ReturnType<typeof setTimeout> | null} */ let statusFlashTimer = null;
/** @type {ReturnType<typeof setInterval> | null} */ let blinkTimer = null;
/** @type {ReturnType<typeof setTimeout> | null} */ let blinkAutoStopTimer = null;
/** @type {(() => void) | null} */ let stopBlinkFn = null;

function paintStatus(type, detail) {
  const el = $("metagent-status");
  if (!el) return;
  const known = Object.hasOwn(STATUS_LABELS, type) ? type : "idle";
  el.textContent = STATUS_LABELS[known];
  el.className = `metagent-status metagent-status-${known}`;
  const tip = detail && detail !== STATUS_LABELS[known] ? String(detail) : "";
  if (tip) { el.title = tip; el.setAttribute("aria-description", tip); }
  else { el.removeAttribute("title"); el.removeAttribute("aria-description"); }
}

export function setStatus(text, type = "idle") {
  if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
  statusBase = { text, type };
  paintStatus(type, text);
}

export function flashStatusError(detail, ms = 2500) {
  if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
  paintStatus("error", detail);
  statusFlashTimer = setTimeout(() => paintStatus(statusBase.type, statusBase.text), ms);
}

export function showLoading(show) {
  const loading = $("metagent-loading"), content = $("metagent-content");
  if (loading) loading.style.display = show ? "flex" : "none";
  if (content && (show || content.firstChild)) content.style.display = show ? "none" : "flex";
}

export function syncFilterDot() {
  const dot = $("metagent-filter-dot");
  if (dot) dot.style.display = isFilterActive() ? "block" : "none";
}

export function startTitleBlink() {
  if (blinkTimer) return;
  let pageTitle = document.title, blinkCount = 0;
  const stop = () => {
    if (blinkTimer != null) clearInterval(blinkTimer);
    if (blinkAutoStopTimer != null) clearTimeout(blinkAutoStopTimer);
    blinkTimer = blinkAutoStopTimer = null;
    if (stopBlinkFn === stop) stopBlinkFn = null;
    if (document.title === BLINK_TITLE) document.title = pageTitle;
    document.removeEventListener("click", stop);
  };
  stopBlinkFn = stop;
  document.addEventListener("click", stop);
  if (!document.hidden) blinkAutoStopTimer = setTimeout(() => { if (blinkTimer) stop(); }, 5000);
  blinkTimer = setInterval(() => {
    if (document.title !== BLINK_TITLE) pageTitle = document.title;
    document.title = blinkCount % 2 === 0 ? BLINK_TITLE : pageTitle;
    if (++blinkCount > 50) stop();
  }, 800);
}

export function stopStatusTimers() {
  if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
  statusFlashTimer = null;
  stopBlinkFn?.();
}
