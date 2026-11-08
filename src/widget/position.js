/* ──────────────────────────────────────────────────────────────
   MetAgent — Widget position
   The widget sits by its distance from the viewport's right and
   bottom edges, and never leaves the screen: clampToViewport is
   the one place that keeps it inside. The saved spot is restored
   on load; on a window resize the widget moves back toward the
   spot it wants (MetAgent.state.desiredPos). Dragging was
   removed; a new way to move the window comes later.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const PAD = 8; // smallest gap to a viewport edge

  // Left and bottom offsets (px) that put the widget `right` / `bottom` px from the viewport's
  // right / bottom edge, as far as the viewport allows
  function clampToViewport(widget, { right, bottom }) {
    const width = widget.offsetWidth || 290;
    const height = widget.offsetHeight || 340;
    const maxLeft = Math.max(PAD, window.innerWidth - width - PAD);
    const maxBottom = Math.max(PAD, window.innerHeight - height - PAD);
    return {
      left: Math.max(PAD, Math.min(maxLeft, window.innerWidth - width - Math.max(PAD, right))),
      bottom: Math.max(PAD, Math.min(maxBottom, bottom)),
    };
  }

  function place(widget, { left, bottom }) {
    widget.style.top = "auto";
    widget.style.left = `${left}px`;
    widget.style.bottom = `${bottom}px`;
  }

  // Puts the widget where it was saved (metagent_widget_pos), clamped to the viewport
  MetAgent.restoreWidgetPosition = function(widget) {
    try {
      const key = MetAgent.KEYS.widgetPos;
      MetAgent.extApi.storage.local.get(key, (res) => {
        const pos = res?.[key];
        if (!pos || (typeof pos.right !== "number" && typeof pos.left !== "number")) return;
        // Older saves only have `left`, measured with the old 312px-wide widget, and `top`
        const right = typeof pos.right === "number" ? pos.right : window.innerWidth - pos.left - 312;
        let bottom = 14;
        if (typeof pos.bottom === "number") bottom = pos.bottom;
        else if (typeof pos.top === "number") bottom = Math.max(PAD, window.innerHeight - (pos.top + (widget.offsetHeight || 340)));

        // Wanted spot (before any clamping), so shrinking then growing the window moves the widget back
        MetAgent.state.desiredPos = { right: Math.max(PAD, right), bottom };
        widget.style.right = "auto";
        place(widget, clampToViewport(widget, { right, bottom }));
      });
    } catch {}
  };

  // Window resized: keep the widget inside, as close to its wanted spot as fits.
  // Only a widget with a restored position is moved; otherwise the stylesheet places it.
  MetAgent.keepWidgetInView = function() {
    const s = MetAgent.state;
    const w = s.widgetEl;
    if (!w || !w.style.left || w.style.left === "auto") return;
    if (!s.desiredPos) {
      const rect = w.getBoundingClientRect();
      s.desiredPos = {
        right: Math.max(PAD, window.innerWidth - rect.right),
        bottom: Math.max(PAD, window.innerHeight - rect.bottom),
      };
    }
    place(w, clampToViewport(w, s.desiredPos));
  };

  // Anchors the widget at its current bottom edge, so collapsing or expanding it changes its height upward
  MetAgent.pinWidgetBottom = function(widget) {
    const bottom = Math.max(PAD, window.innerHeight - widget.getBoundingClientRect().bottom);
    widget.style.top = "auto";
    widget.style.bottom = `${bottom}px`;
  };

  // After the widget grew (expanded), keeps its top edge on screen
  MetAgent.clampWidgetBottom = function(widget) {
    const current = parseFloat(widget.style.bottom) || 14;
    widget.style.bottom = `${clampToViewport(widget, { right: 0, bottom: current }).bottom}px`;
  };
})();
