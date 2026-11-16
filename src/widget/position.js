/* ──────────────────────────────────────────────────────────────
   MetAgent — Widget position
   The widget sits flush in one corner of the viewport, chosen in
   Settings → General (bottom right by default). The corner is a
   data-corner attribute; styles/widget.css anchors the widget to
   it. A top corner anchors the top edge, so collapsing folds the
   widget up; a bottom corner anchors the bottom edge, so it folds
   down. Nothing is placed with inline pixel offsets.
   Old saved drag spots (metagent_widget_pos) are dropped on load.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const sanitizeCorner = (raw) =>
    MetAgent.WIDGET_CORNERS.includes(raw) ? raw : MetAgent.DEFAULT_WIDGET_CORNER;

  const cornerStore = MetAgent.createStore(MetAgent.KEYS.widgetCorner, { sanitize: sanitizeCorner });

  MetAgent.getWidgetCorner = () => MetAgent.state.widgetCorner || MetAgent.DEFAULT_WIDGET_CORNER;

  // Puts the widget in `corner` (also the one on screen when no widget is given)
  MetAgent.applyWidgetCorner = function(corner, widget = MetAgent.state.widgetEl) {
    MetAgent.state.widgetCorner = sanitizeCorner(corner);
    if (widget) widget.dataset.corner = MetAgent.state.widgetCorner;
  };

  // Moves the widget at once and saves the choice; other tabs follow through watch
  MetAgent.saveWidgetCorner = function(corner) {
    MetAgent.applyWidgetCorner(corner);
    return cornerStore.set(MetAgent.state.widgetCorner)
      .catch((e) => console.warn("[MetAgent] Could not save the window position:", e.message));
  };

  // Reads the saved corner before the widget is built (so it never appears in the wrong corner
  // first) and follows later changes from any tab. Resolves even if storage fails.
  MetAgent.loadWidgetCorner = function() {
    try {
      cornerStore.watch(MetAgent.applyWidgetCorner);
    } catch {
      // Extension context gone (reloaded extension): keep the current corner
    }
    return cornerStore.load().then(MetAgent.applyWidgetCorner, () => MetAgent.applyWidgetCorner());
  };

  // Spots saved while dragging still existed would mean nothing now: drop them
  MetAgent.restoreWidgetPosition = function() {
    MetAgent.extStorage.remove(MetAgent.KEYS.widgetPos).catch(() => {});
  };
})();
