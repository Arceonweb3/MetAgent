/* ──────────────────────────────────────────────────────────────
   MetAgent — Widget position
   The widget sits flush in the viewport's bottom-right corner and
   never leaves the screen: clampToViewport is the one place that
   keeps it inside. Old saved spots (metagent_widget_pos) are
   dropped on load. Dragging was removed; a new way to move the
   window comes later (it would set MetAgent.state.desiredPos).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const PAD = 0; // smallest gap to a viewport edge: the widget may sit flush against it

  // Visible viewport without the page's scrollbars (window.innerWidth includes them,
  // so a flush widget would cover a classic scrollbar)
  const viewWidth = () => document.documentElement.clientWidth || window.innerWidth;
  const viewHeight = () => document.documentElement.clientHeight || window.innerHeight;

  // Left and bottom offsets (px) that put the widget `right` / `bottom` px from the viewport's
  // right / bottom edge, as far as the viewport allows
  function clampToViewport(widget, { right, bottom }) {
    const width = widget.offsetWidth || 290;
    const height = widget.offsetHeight || 340;
    const maxLeft = Math.max(PAD, viewWidth() - width - PAD);
    const maxBottom = Math.max(PAD, viewHeight() - height - PAD);
    return {
      left: Math.max(PAD, Math.min(maxLeft, viewWidth() - width - Math.max(PAD, right))),
      bottom: Math.max(PAD, Math.min(maxBottom, bottom)),
    };
  }

  function place(widget, { left, bottom }) {
    widget.style.top = "auto";
    widget.style.left = `${left}px`;
    widget.style.bottom = `${bottom}px`;
  }

  // The widget sits flush in the bottom-right corner (styles/widget.css). Positions saved while
  // dragging still existed (metagent_widget_pos) would put it back at an old spot with a gap,
  // so they are dropped instead of restored. A future way to move the window restores here.
  MetAgent.restoreWidgetPosition = function() {
    try {
      MetAgent.extApi.storage.local.remove(MetAgent.KEYS.widgetPos);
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
        right: Math.max(PAD, viewWidth() - rect.right),
        bottom: Math.max(PAD, viewHeight() - rect.bottom),
      };
    }
    place(w, clampToViewport(w, s.desiredPos));
  };

  // Anchors the widget at its current bottom edge, so collapsing or expanding it changes its height upward
  MetAgent.pinWidgetBottom = function(widget) {
    const bottom = Math.max(PAD, viewHeight() - widget.getBoundingClientRect().bottom);
    widget.style.top = "auto";
    widget.style.bottom = `${bottom}px`;
  };

  // After the widget grew (expanded), keeps its top edge on screen
  MetAgent.clampWidgetBottom = function(widget) {
    // Not `|| 14`: a flush widget has bottom 0, which must stay 0
    const parsed = parseFloat(widget.style.bottom);
    const current = Number.isFinite(parsed) ? parsed : 0;
    widget.style.bottom = `${clampToViewport(widget, { right: 0, bottom: current }).bottom}px`;
  };
})();
