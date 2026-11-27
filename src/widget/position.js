/* ──────────────────────────────────────────────────────────────
   MetAgent — Widget position
   The widget sits flush in one corner of the viewport, chosen in
   Settings → General (bottom right by default). The corner is a
   data-corner attribute; styles/widget.css anchors the widget to
   it. A top corner anchors the top edge, so collapsing folds the
   widget up; a bottom corner anchors the bottom edge, so it folds
   down. Nothing is placed with inline pixel offsets.
   Old saved drag spots (metagent_widget_pos) are dropped on
   install/update in src/background.js.
   ────────────────────────────────────────────────────────────── */

import { KEYS } from "../shared/protocol.js";
import { createStore } from "../shared/store.js";
import { WIDGET_CORNERS, DEFAULT_WIDGET_CORNER } from "../config.js";
import { state } from "../state.js";

const sanitizeCorner = (raw) =>
  WIDGET_CORNERS.includes(raw) ? raw : DEFAULT_WIDGET_CORNER;

const cornerStore = createStore(KEYS.widgetCorner, { sanitize: sanitizeCorner });

export const getWidgetCorner = () => state.widgetCorner || DEFAULT_WIDGET_CORNER;

// Puts the widget in `corner` (also the one on screen when no widget is given)
export function applyWidgetCorner(corner, widget = state.widgetEl) {
  const next = sanitizeCorner(corner);
  state.widgetCorner = next;
  if (widget) widget.dataset.corner = next;
}

// Moves the widget at once and saves the choice; other tabs follow through watch
export function saveWidgetCorner(corner) {
  applyWidgetCorner(corner);
  return cornerStore.set(state.widgetCorner).then(
    () => true,
    (e) => {
      console.warn("[MetAgent] Could not save the window position:", e.message);
      return false;
    }
  );
}

/** @type {(() => void) | null} */
let stopCornerWatch = null;

// Reads the saved corner before the widget is built (so it never appears in the wrong corner
// first) and follows later changes from any tab. Resolves even if storage fails.
/** @param {{ hasInitial?: boolean, initial?: any }} [opts] */
export function loadWidgetCorner(opts = undefined) {
  try {
    stopCornerWatch?.();
    stopCornerWatch = cornerStore.watch(applyWidgetCorner);
  } catch {
    // Extension context gone (reloaded extension): keep the current corner
  }
  if (opts?.hasInitial) {
    applyWidgetCorner(opts.initial);
    return Promise.resolve();
  }
  return cornerStore.load().then(applyWidgetCorner, () => applyWidgetCorner());
}

export function stopWidgetCornerWatch() {
  try { stopCornerWatch?.(); } catch {}
  stopCornerWatch = null;
}
