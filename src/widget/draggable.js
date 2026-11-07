/* ──────────────────────────────────────────────────────────────
   MetAgent — Widget Position
   Restores the saved widget position, clamped to the viewport.
   Dragging was removed; a new way to move the window comes later.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.restoreWidgetPosition = function(widget) {
  try {
    const api = MetAgent.extApi;
    const key = MetAgent.KEYS.widgetPos;
    api.storage.local.get(key, (res) => {
      const pos = res?.[key];
      if (pos && (typeof pos.right === "number" || typeof pos.left === "number")) {
        const pad = 8;
        const width = widget.offsetWidth || 290;
        const maxLeft = Math.max(pad, window.innerWidth - width - pad);
        // Older saves only have `left`, measured with the old 312px-wide widget
        const right = typeof pos.right === "number" ? pos.right : window.innerWidth - pos.left - 312;
        const left = Math.max(pad, Math.min(maxLeft, window.innerWidth - width - Math.max(pad, right)));

        let bottom = 14;
        if (typeof pos.bottom === "number") {
          const maxBottom = Math.max(pad, window.innerHeight - (widget.offsetHeight || 340) - pad);
          bottom = Math.max(pad, Math.min(maxBottom, pos.bottom));
        } else if (typeof pos.top === "number") {
          const widgetH = widget.offsetHeight || 340;
          bottom = Math.max(pad, window.innerHeight - (pos.top + widgetH));
        }

        // Wanted spot (before any clamping), so shrinking then growing the window moves the widget back
        MetAgent.state.desiredPos = {
          right: Math.max(pad, right),
          bottom: typeof pos.bottom === "number" ? pos.bottom : bottom
        };

        widget.style.top = "auto";
        widget.style.right = "auto";
        widget.style.left = `${left}px`;
        widget.style.bottom = `${bottom}px`;
      }
    });
  } catch {}
};
