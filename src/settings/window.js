/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window (shell)
   One large window for every setting: Quick Fill strategies,
   wallet, backup and all hotkeys. Opened by the gear button in
   the main window's header or the Open Settings hotkey.
   The panes live in general.js, strategies.js and hotkeys.js and
   register themselves in `MetAgent.settingsUi.panes`.
   Built with DOM calls and textContent only (no innerHTML): strategy
   names and imported files are user-controlled.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  if (MetAgent.settingsUi) return; // Toolbar re-injection must not create a second instance

  const h = MetAgent.h;
  const OVERLAY_ID = "metagent-settings-overlay";

  const TABS = [
    { id: "general", label: "General", sub: "Colours, wallet & backup" },
    { id: "dlmm", label: "DLMM positions", sub: "5 strategies" },
    { id: "damm", label: "DAMM v2 positions", sub: "Balance % & auto-fill" },
    { id: "createDlmm", label: "Create DLMM", sub: "3 strategies" },
    { id: "createDamm", label: "Create DAMM v2", sub: "3 strategies" },
    { id: "hotkeys", label: "Hotkeys", sub: "Main window & strategies" },
  ];

  const sw = {
    tab: "general",
    qf: null,            // last saved Quick Fill settings (sanitized)
    loading: null,       // Promise while the first load runs
    message: null,       // { text, kind: "ok" | "error" } in the footer
    lastFocus: null,
    root: null,
    card: null,
    panes: {},
  };
  MetAgent.settingsUi = sw;

  const appState = () => MetAgent.state || {};

  // ── Helpers shared by the panes ──
  sw.h = h;

  sw.setMessage = function(text, kind) {
    sw.message = text ? { text, kind: kind || "ok" } : null;
    const el = sw.root?.querySelector(".metagent-sw-message");
    if (el) applyMessage(el);
  };

  function applyMessage(el) {
    el.textContent = sw.message?.text || "";
    el.className = `metagent-sw-message${sw.message ? ` metagent-sw-message-${sw.message.kind}` : ""}`;
  }

  // Saves through the shared store and reports a storage failure in the footer.
  // Resolves with the saved settings, or null when saving failed.
  sw.saveQf = async function(mutate) {
    try {
      sw.qf = await MetAgent.qf.store.update(mutate);
      return sw.qf;
    } catch (e) {
      console.warn("[MetAgent] Could not save Quick Fill settings:", e.message);
      sw.setMessage("Couldn't save. Reload the page and try again.", "error");
      return null;
    }
  };

  async function ensureLoaded() {
    if (sw.qf) return;
    if (!sw.loading) {
      sw.loading = MetAgent.qf.store.load().then((settings) => {
        sw.qf = settings;
        // Saves from other tabs (or this window) keep the view current
        MetAgent.qf.store.watch((next) => {
          sw.qf = next;
          if (appState().isSettingsOpen) sw.render();
        });
      });
    }
    await sw.loading;
  }

  // ── Build ──
  function gearIcon(size, color) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", MetAgent.GEAR_ICON_PATH);
    path.setAttribute("stroke", color);
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linejoin", "round");
    const circle = document.createElementNS(ns, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "3");
    circle.setAttribute("stroke", color);
    circle.setAttribute("stroke-width", "2");
    svg.append(path, circle);
    return svg;
  }

  function closeIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "8");
    svg.setAttribute("height", "8");
    svg.setAttribute("viewBox", "0 0 10 10");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M1 1L9 9M9 1L1 9");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    svg.append(path);
    return svg;
  }

  function build() {
    document.getElementById(OVERLAY_ID)?.remove();

    sw.card = h("div", {
      class: "metagent-modal-card metagent-settings-card",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "metagent-sw-title",
    });
    sw.root = h("div", { id: OVERLAY_ID, class: "metagent-modal-overlay", style: "display:none" }, sw.card);

    sw.root.addEventListener("click", (e) => {
      if (e.target === sw.root) MetAgent.closeSettingsModal();
    });
    // Typing here must not reach the host page's own shortcuts
    sw.root.addEventListener("keydown", onKeyDown);
    sw.root.addEventListener("keyup", (e) => e.stopPropagation());
    sw.root.addEventListener("keypress", (e) => e.stopPropagation());

    MetAgent.paintTheme?.(sw.root);
    document.body.appendChild(sw.root);
    appState().settingsOverlayEl = sw.root;
    return sw.root;
  }

  // ── Render ──
  // Re-renders the whole window. Focus and caret survive by element id.
  sw.render = function() {
    if (!sw.card) return;
    const active = document.activeElement;
    const focusId = sw.card.contains(active) ? active.id : null;
    const caret = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
    const paneScroll = sw.card.querySelector(".metagent-sw-pane")?.scrollTop || 0;

    const pane = sw.panes[sw.tab];
    const footer = h("div", { class: "metagent-modal-footer metagent-sw-footer" },
      h("p", { class: "metagent-sw-message", role: "status", "aria-live": "polite" }),
      h("div", { class: "metagent-sw-actions" }, sw.qf && pane?.actions ? pane.actions() : []),
    );
    applyMessage(footer.querySelector(".metagent-sw-message"));

    sw.card.replaceChildren(
      h("div", { class: "metagent-modal-header" },
        h("div", { class: "metagent-modal-title-wrap" },
          h("div", { class: "metagent-modal-icon-badge metagent-sw-badge", style: "color: var(--metagent-secondary-soft, #C4B5FD)" }, gearIcon("13", "currentColor")),
          h("div", {},
            h("h2", { id: "metagent-sw-title", class: "metagent-modal-title", text: "Settings" }),
            h("div", { class: "metagent-modal-subtitle", text: "Colours, Quick Fill strategies, wallet, backup and hotkeys" }),
          ),
        ),
        h("button", {
          type: "button",
          id: "metagent-sw-close",
          class: "metagent-btn-icon metagent-modal-close-btn",
          title: "Close Settings (Esc)",
          "aria-label": "Close Settings",
          onclick: () => MetAgent.closeSettingsModal(),
        }, closeIcon()),
      ),
      h("div", { class: "metagent-sw-layout" },
        renderNav(),
        h("section", {
          id: `metagent-sw-panel-${sw.tab}`,
          class: "metagent-sw-pane",
          role: "tabpanel",
          "aria-labelledby": `metagent-sw-tab-${sw.tab}`,
        }, sw.qf && pane ? pane.render() : h("p", { class: "metagent-sw-hint", text: "Loading…" })),
      ),
      footer,
    );

    const paneEl = sw.card.querySelector(".metagent-sw-pane");
    if (paneEl) paneEl.scrollTop = paneScroll;
    // On narrow screens the tabs scroll sideways: keep the current one visible
    const nav = sw.card.querySelector(".metagent-sw-nav");
    const activeTab = nav?.querySelector(".metagent-sw-tab.active");
    if (nav && activeTab && nav.scrollWidth > nav.clientWidth) {
      const offset = activeTab.getBoundingClientRect().left - nav.getBoundingClientRect().left;
      nav.scrollLeft += offset - (nav.clientWidth - activeTab.offsetWidth) / 2;
    }
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) {
        el.focus({ preventScroll: true });
        if (caret && typeof el.setSelectionRange === "function") {
          try { el.setSelectionRange(caret[0], caret[1]); } catch {}
        }
      }
    }
  };

  function renderNav() {
    const nav = h("div", { class: "metagent-sw-nav", role: "tablist", "aria-orientation": "vertical", "aria-label": "Settings sections" });
    for (const tab of TABS) {
      const selected = tab.id === sw.tab;
      const dirty = sw.panes[tab.id]?.isDirty?.() || false;
      nav.append(h("button", {
        type: "button",
        id: `metagent-sw-tab-${tab.id}`,
        class: `metagent-sw-tab${selected ? " active" : ""}`,
        role: "tab",
        "aria-selected": selected ? "true" : "false",
        "aria-controls": `metagent-sw-panel-${tab.id}`,
        tabindex: selected ? "0" : "-1",
        onclick: () => sw.goTo(tab.id),
      },
        h("span", { class: "metagent-sw-tab-label" },
          h("span", { text: tab.label }),
          dirty && h("span", { class: "metagent-sw-dirty-dot", title: "Unsaved changes", "aria-label": "Unsaved changes" }),
        ),
        h("span", { class: "metagent-sw-tab-sub", text: tab.sub }),
      ));
    }
    nav.addEventListener("keydown", (e) => {
      const moves = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      if (!moves[e.key] && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      const index = TABS.findIndex((t) => t.id === sw.tab);
      let next = index + (moves[e.key] || 0);
      if (e.key === "Home") next = 0;
      if (e.key === "End") next = TABS.length - 1;
      next = (next + TABS.length) % TABS.length;
      sw.goTo(TABS[next].id);
      document.getElementById(`metagent-sw-tab-${TABS[next].id}`)?.focus();
    });
    return nav;
  }

  sw.goTo = function(tabId) {
    if (!TABS.some((t) => t.id === tabId)) return;
    sw.panes[sw.tab]?.onLeave?.();
    sw.tab = tabId;
    sw.message = null;
    sw.panes[tabId]?.onEnter?.();
    sw.render();
    const pane = sw.card?.querySelector(".metagent-sw-pane");
    if (pane) pane.scrollTop = 0;
  };

  // ── Keyboard: Esc, focus trap ──
  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), [tabindex]:not([tabindex="-1"])';

  function onKeyDown(e) {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      // The innermost thing closes first: recording, then an open dropdown, then the window
      if (sw.panes[sw.tab]?.onEscape?.()) return;
      MetAgent.closeSettingsModal();
      return;
    }
    if (e.key !== "Tab") return;
    const items = [...sw.card.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  // ── Public API (names kept from the old hotkey modal; callers in modal.js and notifications use them) ──
  MetAgent.createSettingsModal = function() {
    return sw.root && document.body.contains(sw.root) ? sw.root : build();
  };

  MetAgent.openSettingsModal = async function(tabId) {
    const s = appState();
    if (s.isFilterMenuOpen) MetAgent.closeFilterModal?.();
    if (s.isNotificationsOpen) MetAgent.closeNotificationsModal?.();
    const overlay = MetAgent.createSettingsModal();
    if (!s.isSettingsOpen) {
      sw.lastFocus = document.activeElement;
      s.isSettingsOpen = true;
      sw.message = null;
      if (tabId) sw.tab = tabId;
      sw.panes[sw.tab]?.onEnter?.();
    }
    overlay.classList.add("metagent-modal-open");
    overlay.style.display = "flex";
    sw.render();
    sw.card.querySelector(`#metagent-sw-tab-${sw.tab}`)?.focus();
    await ensureLoaded();
    if (!s.isSettingsOpen) return;
    sw.panes[sw.tab]?.onEnter?.();
    sw.render();
  };

  MetAgent.closeSettingsModal = function() {
    const s = appState();
    if (!s.isSettingsOpen && sw.root?.style.display === "none") return;
    s.isSettingsOpen = false;
    sw.panes[sw.tab]?.onLeave?.();
    if (sw.root) {
      sw.root.classList.remove("metagent-modal-open");
      sw.root.style.display = "none";
    }
    const usable = sw.lastFocus && sw.lastFocus !== document.body && document.contains(sw.lastFocus);
    const back = usable ? sw.lastFocus : document.getElementById("metagent-btn-settings");
    sw.lastFocus = null;
    back?.focus?.({ preventScroll: true });
  };

  MetAgent.toggleSettingsModal = function() {
    if (appState().isSettingsOpen) MetAgent.closeSettingsModal();
    else MetAgent.openSettingsModal();
  };
})();
