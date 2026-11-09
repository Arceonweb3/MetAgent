/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window (shell)
   One large window for every setting: Quick Fill strategies,
   wallet, backup and all hotkeys. Opened by the gear button in
   the main window's header or the Open Settings hotkey.
   The panes live in general.js, strategies.js, damm-pane.js and hotkeys.js and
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
    { id: "dlmm", label: "DLMM positions", sub: `Up to ${MetAgent.qf.MAX_STRATEGIES.dlmm} strategies` },
    { id: "damm", label: "DAMM v2 positions", sub: "Balance % & auto-fill" },
    { id: "createDlmm", label: "Create DLMM", sub: `Up to ${MetAgent.qf.MAX_STRATEGIES.createDlmm} strategies` },
    { id: "createDamm", label: "Create DAMM v2", sub: `Up to ${MetAgent.qf.MAX_STRATEGIES.createDamm} strategies` },
    { id: "hotkeys", label: "Hotkeys", sub: "Main window & strategies" },
  ];

  const sw = {
    tab: "general",
    qf: null,            // last saved Quick Fill settings (sanitized)
    loading: null,       // Promise while the first load runs
    message: null,       // { text, kind: "ok" | "error" } in the footer
    root: null,
    card: null,
    panes: {},
  };
  MetAgent.settingsUi = sw;

  const appState = () => MetAgent.state || {};

  // ── Helpers shared by the panes ──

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
  // Fills the overlay (created by MetAgent.overlayWindow); sw.render() draws the card's content
  function build(overlay) {
    sw.root = overlay;
    sw.card = h("div", { class: "metagent-modal-card metagent-settings-card", "aria-labelledby": "metagent-sw-title" });
    overlay.append(sw.card);
    return sw.card;
  }

  // ── Render ──
  // Re-renders the whole window. Focus and caret survive by element id.
  sw.render = function() {
    if (!sw.card) return;
    const active = MetAgent.activeElement();
    const focusId = sw.card.contains(active) ? active.id : null;
    const caret = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
    const paneScroll = sw.card.querySelector(".metagent-sw-pane")?.scrollTop || 0;

    const pane = sw.panes[sw.tab];
    // Only the render that opens the window or a tab animates; an edit redraws the pane in place
    const enter = sw.enterPending;
    sw.enterPending = false;
    const footer = h("div", { class: "metagent-modal-footer metagent-sw-footer" },
      h("p", { class: "metagent-sw-message", role: "status", "aria-live": "polite" }),
      h("div", { class: "metagent-sw-actions" }, sw.qf && pane?.actions ? pane.actions() : []),
    );
    applyMessage(footer.querySelector(".metagent-sw-message"));

    sw.card.replaceChildren(
      h("div", { class: "metagent-modal-header" },
        h("div", { class: "metagent-modal-title-wrap" },
          h("div", { class: "metagent-modal-icon-badge metagent-sw-badge" }, MetAgent.icon("gear", { size: 13 })),
          h("div", {},
            h("h2", { id: "metagent-sw-title", class: "metagent-modal-title", text: "Settings" }),
            h("div", { class: "metagent-modal-subtitle", text: "Colours, Quick Fill strategies, wallet, backup and hotkeys" }),
          ),
        ),
        h("button", {
          type: "button",
          id: "metagent-sw-close",
          class: "metagent-btn-icon metagent-modal-close-btn",
          "aria-label": "Close Settings",
          onclick: () => MetAgent.closeSettingsModal(),
        }, MetAgent.icon("close", { size: 8 })),
      ),
      h("div", { class: "metagent-sw-layout" },
        renderNav(),
        h("section", {
          id: `metagent-sw-panel-${sw.tab}`,
          class: `metagent-sw-pane${enter ? " metagent-stagger" : ""}`,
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
      const el = MetAgent.$(focusId);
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
          dirty && h("span", { class: "metagent-sw-dirty-dot", "aria-label": "Unsaved changes" }),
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
      MetAgent.$(`metagent-sw-tab-${TABS[next].id}`)?.focus();
    });
    return nav;
  }

  sw.goTo = function(tabId) {
    if (!TABS.some((t) => t.id === tabId)) return;
    sw.panes[sw.tab]?.onLeave?.();
    sw.tab = tabId;
    sw.message = null;
    sw.panes[tabId]?.onEnter?.();
    sw.enterPending = true;
    sw.render();
    const pane = sw.card?.querySelector(".metagent-sw-pane");
    if (pane) pane.scrollTop = 0;
  };

  // ── Window ──
  const settingsWindow = MetAgent.overlayWindow({
    id: OVERLAY_ID,
    flag: "isSettingsOpen",
    returnFocus: "#metagent-btn-settings",
    build,
    onOpen({ alreadyOpen }, tabId) {
      if (!alreadyOpen) {
        sw.message = null;
        if (tabId) sw.tab = tabId;
        sw.panes[sw.tab]?.onEnter?.();
      }
      sw.render();
    },
    onClose() {
      sw.panes[sw.tab]?.onLeave?.();
    },
    // The innermost thing closes first: recording, then an open dropdown, then the window
    onEscape: () => !!sw.panes[sw.tab]?.onEscape?.(),
    initialFocus: (card) => card.querySelector(`#metagent-sw-tab-${sw.tab}`),
  });

  // ── Public API (names kept from the old hotkey modal; callers in src/filter and notifications use them) ──
  MetAgent.createSettingsModal = () => settingsWindow.element();

  MetAgent.openSettingsModal = async function(tabId) {
    settingsWindow.open(tabId);
    await ensureLoaded();
    if (!settingsWindow.isOpen()) return;
    sw.panes[sw.tab]?.onEnter?.();
    sw.enterPending = true; // Here, not on the first render: this one replaces it before it is painted
    sw.render();
  };

  MetAgent.closeSettingsModal = () => settingsWindow.close();
  MetAgent.toggleSettingsModal = () => {
    if (settingsWindow.isOpen()) settingsWindow.close();
    else MetAgent.openSettingsModal();
  };
})();
