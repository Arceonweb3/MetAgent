/* ──────────────────────────────────────────────────────────────
   MetAgent — Widget Draggable Window Physics & Geometry
   Handles viewport clamping, bottom-anchored positioning,
   and coordinates persistence across browser tabs.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.setupDraggable = function(widget, header) {
  if (!widget || !header) return;

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let initLeft = 0;
  let initTop = 0;

  header.addEventListener("mousedown", (e) => {
    // Don't drag if clicking buttons, links, or inputs
    if (e.target.closest("button, a, input, select")) return;

    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;

    const rect = widget.getBoundingClientRect();
    initLeft = rect.left;
    initTop = rect.top;

    widget.classList.add("metagent-is-dragging");

    const onMouseMove = (moveEvt) => {
      if (!isDragging) return;
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;

      const pad = 8;
      const maxLeft = Math.max(pad, window.innerWidth - widget.offsetWidth - pad);
      const maxTop = Math.max(pad, window.innerHeight - widget.offsetHeight - pad);

      const newLeft = Math.max(pad, Math.min(maxLeft, initLeft + dx));
      const newTop = Math.max(pad, Math.min(maxTop, initTop + dy));

      // Bottom anchoring calculation: keep bottom intact while dragging
      const newBottom = Math.max(pad, window.innerHeight - (newTop + widget.offsetHeight));

      widget.style.top = "auto";
      widget.style.right = "auto";
      widget.style.left = `${newLeft}px`;
      widget.style.bottom = `${newBottom}px`;
    };

    const onMouseUp = () => {
      isDragging = false;
      widget.classList.remove("metagent-is-dragging");
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);

      // Commit final coordinates
      const rect = widget.getBoundingClientRect();
      const bottom = Math.max(8, window.innerHeight - rect.bottom);
      const left = Math.max(8, rect.left);

      widget.style.top = "auto";
      widget.style.right = "auto";
      widget.style.left = `${left}px`;
      widget.style.bottom = `${bottom}px`;

      // Remember the wanted spot so a window resize can clamp it and later restore it
      MetAgent.state.desiredPos = { right: Math.max(8, window.innerWidth - rect.right), bottom: bottom };

      try {
        const api = MetAgent.extApi;
        api?.storage?.local?.set({
          // Distance from the right edge (not left), so the widget stays flush right if its width changes
          metagent_widget_pos: { right: Math.max(8, window.innerWidth - rect.right), bottom: bottom }
        });
      } catch {}
    };

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  });
};

MetAgent.restoreWidgetPosition = function(widget) {
  try {
    const api = MetAgent.extApi;
    api?.storage?.local?.get("metagent_widget_pos", (res) => {
      const pos = res?.metagent_widget_pos;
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
