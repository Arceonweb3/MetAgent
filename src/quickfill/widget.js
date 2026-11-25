/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Shared Strategy Window
   One strategy window shell shared by Meteora (content-quickfill.js)
   and Delta (content-quickfill-delta.js). Each site passes a thin
   adapter providing route detection, body rendering, and runners.
   Built with DOM calls and textContent only (no innerHTML).
   ────────────────────────────────────────────────────────────── */

import { isContextAlive } from "../shared/protocol.js";
import { h } from "../config.js";
import { shadowHost, removeStaleHosts, UI_STYLES, $, activeElement } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { paintTheme, themeLogo } from "../theme.js";
import { WIDGET_ID } from "./validate.js";
import { qfStore } from "./store.js";

export const SETTINGS_HINT = "Edit strategies and wallet in MetAgent Settings.";

export function createQuickFillWidget(adapter) {
  const siteStore = adapter.store || qfStore;
  const usesSeparateStore = siteStore !== qfStore;

  let unwatchSite = null;
  let unwatchHotkeys = null;

  const ui = {
    settings: null,
    hotkeys: null,
    route: null,
    expanded: false, // Always starts collapsed
    panelEnter: false,
    status: null,
    root: null,
  };

  function dotClass() {
    const kind = ui.status?.kind;
    return `metagent-qf-dot${kind === "ok" ? " metagent-qf-dot-ok" : ""}${kind === "error" ? " metagent-qf-dot-error" : ""}`;
  }

  function applyStatus(el) {
    el.hidden = !ui.status;
    el.textContent = ui.status?.text || "";
    el.className = `metagent-qf-status${ui.status?.kind === "ok" ? " metagent-qf-status-ok" : ""}${ui.status?.kind === "error" ? " metagent-qf-status-error" : ""}`;
  }

  function setStatus(text, kind) {
    ui.status = text ? { text, kind } : null;
    const el = ui.root?.querySelector(".metagent-qf-status");
    if (el) applyStatus(el);
    const dot = ui.root?.querySelector(".metagent-qf-dot");
    if (dot) dot.className = dotClass();
  }

  function fillContext() {
    return adapter.makeContext({
      settings: ui.settings,
      hotkeys: ui.hotkeys,
      route: ui.route,
      setStatus,
    });
  }

  function toggleExpanded() {
    ui.expanded = !ui.expanded;
    if (!ui.expanded) return closePanel();
    ui.panelEnter = true;
    render();
    ui.root.querySelector(".metagent-qf-close")?.focus();
  }

  function closePanel() {
    const panel = ui.root.querySelector(".metagent-qf-panel");
    panel?.classList.add("metagent-qf-panel-closing");
    ui.root.querySelector(".metagent-qf-pill")?.focus();
    Promise.allSettled((panel?.getAnimations() || []).map((a) => a.finished)).then(() => {
      if (!ui.expanded) render();
    });
  }

  function keyRangeLabel() {
    const keys = widget.activeHotkeys();
    if (!keys.length) return "";
    if (keys.length === 1) return keys[0].label;
    const first = keys[0].label;
    const last = keys[keys.length - 1].label;
    // "Alt + 1" and "Alt + 5" read as "Alt + 1–5", "1" and "5" as "1–5"; different modifiers stay written out
    const modifiers = (label) => (label.includes(" + ") ? label.slice(0, label.lastIndexOf(" + ") + 3) : "");
    return modifiers(first) === modifiers(last) ? `${first}–${last.slice(modifiers(last).length)}` : `${first} – ${last}`;
  }

  function renderPanel() {
    const status = h("p", { class: "metagent-qf-status", role: "status" });
    applyStatus(status);
    const enter = ui.panelEnter;
    ui.panelEnter = false;

    const body = adapter.renderBody({
      route: ui.route,
      settings: ui.settings,
      hotkeys: ui.hotkeys,
      root: ui.root,
      triggerSlot: (slot) => widget.triggerSlot(slot),
    });

    return h("div", { class: `metagent-qf-panel${enter ? " metagent-qf-panel-enter metagent-stagger" : ""}`, role: "region", "aria-label": "Quick Fill" },
      h("div", { class: "metagent-qf-header" },
        h("img", { class: "metagent-logo", src: themeLogo(), width: "15", height: "15", alt: "" }),
        h("h2", { class: "metagent-qf-title", text: adapter.titleFor(ui.route) }),
        h("button", {
          type: "button",
          id: "metagent-qf-close",
          class: "metagent-qf-icon-btn metagent-qf-close",
          "aria-label": "Collapse Quick Fill",
          onclick: toggleExpanded,
        }, icon("close", { size: 8 })),
      ),
      h("div", { class: "metagent-qf-body" }, body),
      status,
    );
  }

  function render() {
    if (!ui.root) return;
    widget.keepAttached();
    ui.root.hidden = !ui.route;
    // Keep focus on any input while settings from another tab re-render this window
    const active = activeElement();
    const focusedId = ui.root.contains(active) ? active.id : null;
    ui.root.replaceChildren();
    if (!ui.route) return;
    ui.root.dataset.side = adapter.sideFor(ui.route);

    if (ui.expanded) ui.root.append(renderPanel());

    ui.root.append(h("button", {
      type: "button",
      id: "metagent-qf-pill",
      class: "metagent-qf-pill",
      "aria-expanded": ui.expanded ? "true" : "false",
      onclick: toggleExpanded,
    },
      h("span", { class: dotClass() }),
      h("img", { class: "metagent-logo", src: themeLogo(), width: "14", height: "14", alt: "" }),
      h("span", { class: "metagent-qf-pill-name", text: adapter.titleFor(ui.route) }),
      h("span", { class: "metagent-qf-pill-keys", text: adapter.isUnsupported(ui.route) ? "not supported" : keyRangeLabel() }),
    ));

    adapter.onRender?.(ui.root);
    if (focusedId) $(focusedId)?.focus();
  }

  const widget = {
    async loadSettings() {
      if (usesSeparateStore) {
        const [site, shared] = await Promise.all([siteStore.load(), qfStore.load()]);
        ui.settings = site;
        ui.hotkeys = shared.hotkeys;
      } else {
        ui.settings = await siteStore.load();
        ui.hotkeys = ui.settings.hotkeys;
      }
    },

    // Saves from the Settings window (any tab) show up here right away
    watchSettings() {
      unwatchSite?.();
      unwatchHotkeys?.();
      unwatchSite = siteStore.watch((settings) => {
        ui.settings = settings;
        if (!usesSeparateStore) ui.hotkeys = settings.hotkeys;
        render();
      });
      if (usesSeparateStore) {
        unwatchHotkeys = qfStore.watch((shared) => {
          ui.hotkeys = shared.hotkeys;
          render();
        });
      }
    },

    activeHotkeys() {
      // Not connected: a newer load replaced this window, so only that one may run a fill
      if (!ui.settings || !ui.hotkeys || !ui.route || !ui.root?.isConnected) return [];
      return adapter.activeHotkeys(ui.route, ui.settings, ui.hotkeys);
    },

    // Only a hotkey or a click comes through here, so only these runs may auto-start a position
    triggerSlot(slot) {
      if (!ui.route || adapter.isUnsupported(ui.route)) return;
      adapter.runSlot(fillContext(), slot);
    },

    onRouteChange() {
      const next = adapter.parseRoute();
      if (adapter.sameRoute(ui.route, next)) return;
      adapter.cancelRun();
      ui.route = next;
      setStatus(null);
      adapter.onRouteChanged?.(ui.route, ui.settings, fillContext);
      render();
      adapter.afterRouteRender?.(ui.route, ui.settings, fillContext, ui.root);
    },

    keepAttached() {
      if (ui.root && isContextAlive()) shadowHost();
    },

    mount() {
      if (ui.root) return;
      removeStaleHosts();
      ui.root = h("div", { id: WIDGET_ID, class: "metagent-root", hidden: true });
      // Typing here must not reach the host page's own shortcuts
      ui.root.addEventListener("keydown", (e) => e.stopPropagation());
      paintTheme(ui.root);
      shadowHost(UI_STYLES.quickfill).append(ui.root);
      adapter.onMount?.({
        root: ui.root,
        getRoute: () => ui.route,
        onRouteChange: () => widget.onRouteChange(),
      });
    },

    teardown() {
      adapter.cancelRun();
      adapter.onTeardown?.();
      unwatchSite?.();
      unwatchSite = null;
      unwatchHotkeys?.();
      unwatchHotkeys = null;
      ui.root?.remove();
      ui.root = null;
    },
  };

  return widget;
}
