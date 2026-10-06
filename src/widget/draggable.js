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
    // Don't drag if clicking buttons, links, inputs, or inside the recents drawer
    if (e.target.closest("button, a, input, select, .metagent-recents-drawer")) return;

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

      try {
        const api = MetAgent.extApi;
        api?.storage?.local?.set({
          metagent_widget_pos: { left: left, bottom: bottom }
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
      if (pos && typeof pos.left === "number") {
        const pad = 8;
        const maxLeft = Math.max(pad, window.innerWidth - (widget.offsetWidth || 312) - pad);
        const left = Math.max(pad, Math.min(maxLeft, pos.left));

        let bottom = 14;
        if (typeof pos.bottom === "number") {
          const maxBottom = Math.max(pad, window.innerHeight - (widget.offsetHeight || 385) - pad);
          bottom = Math.max(pad, Math.min(maxBottom, pos.bottom));
        } else if (typeof pos.top === "number") {
          const widgetH = widget.offsetHeight || 385;
          bottom = Math.max(pad, window.innerHeight - (pos.top + widgetH));
        }

        widget.style.top = "auto";
        widget.style.right = "auto";
        widget.style.left = `${left}px`;
        widget.style.bottom = `${bottom}px`;
      }
    });
  } catch {}
};
