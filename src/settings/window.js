/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window (shell)
   One large window for every setting: Quick Fill strategies,
   wallet, backup and all hotkeys. Opened by the gear button in
   the main window's header or the Open Settings hotkey.
   The panes live in general.js, strategies.js, damm-pane.js and
   hotkeys.js and register themselves in `settingsUi.panes`.
   Built with DOM calls and textContent only (no innerHTML): strategy
   names and imported files are user-controlled.
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { $, activeElement } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { versionLabel, bindTablistKeys } from "../ui/helpers.js";
import { overlayWindow } from "../ui/window.js";
import { state } from "../state.js";
import { qfStore } from "../quickfill/store.js";

const OVERLAY_ID = "metagent-settings-overlay";

// The segmented control above the list shows one group at a time
const GROUPS = [
  { id: "general", label: "General" },
  { id: "quickfill", label: "Quick Fill" },
];

const TABS = [
  { id: "general", group: "general", icon: "sliders", label: "General" },
  { id: "hotkeys", group: "general", icon: "keyboard", label: "Hotkeys" },
  { id: "dlmm", group: "quickfill", icon: "bars", label: "DLMM positions" },
  { id: "damm", group: "quickfill", icon: "droplet", label: "DAMM v2 positions" },
  { id: "createDlmm", group: "quickfill", icon: "plusSquare", label: "Create DLMM" },
  { id: "createDamm", group: "quickfill", icon: "plusCircle", label: "Create DAMM v2" },
];

const tabOf = (id) => TABS.find((t) => t.id === id) || TABS[0];
const tabsIn = (group) => TABS.filter((t) => t.group === group);
const isTabDirty = (id) => settingsUi.panes[id]?.isDirty?.() || false;

export const settingsUi = {
  tab: "general",
  qf: null,            // last saved Quick Fill settings (sanitized)
  loading: null,       // Promise while the first load runs
  message: null,       // { text, kind: "ok" | "error" } in the footer
  enterPending: false,
  root: null,
  card: null,
  panes: {},
};

const sw = settingsUi;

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
    sw.qf = await qfStore.update(mutate);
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
    sw.loading = qfStore.load().then((settings) => {
      sw.qf = settings;
      // Saves from other tabs (or this window) keep the view current
      qfStore.watch((next) => {
        sw.qf = next;
        if (state.isSettingsOpen) sw.render();
      });
    });
  }
  await sw.loading;
}

// ── Build ──
// Fills the overlay (created by overlayWindow); sw.render() draws the card's content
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
  const active = activeElement();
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
        h("h2", { id: "metagent-sw-title", class: "metagent-modal-title", text: tabOf(sw.tab).label }),
      ),
      h("button", {
        type: "button",
        id: "metagent-sw-close",
        class: "metagent-btn-icon metagent-modal-close-btn",
        "aria-label": "Close Settings",
        onclick: () => closeSettingsModal(),
      }, icon("close", { size: 8 })),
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
  const nav = sw.card.querySelector(".metagent-sw-tabs");
  const activeTab = nav?.querySelector(".metagent-sw-tab.active");
  if (nav && activeTab && nav.scrollWidth > nav.clientWidth) {
    const offset = activeTab.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    nav.scrollLeft += offset - (nav.clientWidth - activeTab.offsetWidth) / 2;
  }
  if (focusId) {
    const el = $(focusId);
    if (el) {
      el.focus({ preventScroll: true });
      if (caret && typeof el.setSelectionRange === "function") {
        try { el.setSelectionRange(caret[0], caret[1]); } catch {}
      }
    }
  }
};

const dirtyDot = () => h("span", { class: "metagent-sw-dirty-dot", "aria-label": "Unsaved changes" });

function renderNav() {
  const group = tabOf(sw.tab).group;

  // Segmented control: picks the group, opens its first section
  const seg = h("div", { class: "metagent-sw-seg", role: "group", "aria-label": "Settings groups" },
    GROUPS.map((g) => {
      const current = g.id === group;
      return h("button", {
        type: "button",
        id: `metagent-sw-seg-${g.id}`,
        class: `metagent-sw-seg-btn${current ? " active" : ""}`,
        "aria-pressed": current ? "true" : "false",
        onclick: () => {
          if (!current) sw.goTo(tabsIn(g.id)[0].id);
        },
      },
        h("span", { text: g.label }),
        !current && tabsIn(g.id).some((t) => isTabDirty(t.id)) && dirtyDot(),
      );
    }),
  );

  const visible = tabsIn(group);
  const list = h("div", { class: "metagent-sw-tabs", role: "tablist", "aria-orientation": "vertical", "aria-label": "Settings sections" });
  for (const tab of visible) {
    const selected = tab.id === sw.tab;
    list.append(h("button", {
      type: "button",
      id: `metagent-sw-tab-${tab.id}`,
      class: `metagent-sw-tab${selected ? " active" : ""}`,
      role: "tab",
      "aria-selected": selected ? "true" : "false",
      "aria-controls": `metagent-sw-panel-${tab.id}`,
      tabindex: selected ? "0" : "-1",
      onclick: () => sw.goTo(tab.id),
    },
      h("span", { class: "metagent-sw-tab-icon", "aria-hidden": "true" }, icon(tab.icon, { size: 15 })),
      h("span", { class: "metagent-sw-tab-label" },
        h("span", { text: tab.label }),
        isTabDirty(tab.id) && dirtyDot(),
      ),
    ));
  }
  // Arrow keys stay inside the group on screen
  bindTablistKeys(
    list,
    () => visible.map((t) => t.id),
    () => sw.tab,
    (id) => sw.goTo(id),
    (id) => $(`metagent-sw-tab-${id}`)?.focus(),
  );

  return h("nav", { class: "metagent-sw-nav", "aria-label": "Settings" },
    h("div", { class: "metagent-sw-nav-label", text: versionLabel("Settings") }),
    seg,
    list,
  );
}

// Updates the unsaved dots in the navigation without a full render (keeps typing smooth)
sw.refreshNavDirty = function() {
  if (!sw.card) return;
  const group = tabOf(sw.tab).group;
  for (const tab of tabsIn(group)) {
    const label = sw.card.querySelector(`#metagent-sw-tab-${tab.id} .metagent-sw-tab-label`);
    if (!label) continue;
    const dot = label.querySelector(".metagent-sw-dirty-dot");
    const dirty = isTabDirty(tab.id);
    if (dirty && !dot) label.append(dirtyDot());
    if (!dirty && dot) dot.remove();
  }
};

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
const settingsWindow = overlayWindow({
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
  // The innermost thing closes first: an open dropdown or armed delete, then the window
  onEscape: () => !!sw.panes[sw.tab]?.onEscape?.(),
  initialFocus: (card) => card.querySelector(`#metagent-sw-tab-${sw.tab}`),
});

export const createSettingsModal = () => settingsWindow.element();

export async function openSettingsModal(tabId) {
  const alreadyLoaded = !!sw.qf;
  if (alreadyLoaded) sw.enterPending = true;
  settingsWindow.open(tabId);
  if (alreadyLoaded) return;
  await ensureLoaded();
  if (!settingsWindow.isOpen()) return;
  sw.panes[sw.tab]?.onEnter?.();
  sw.enterPending = true; // Here, not on the first render: this one replaces it before it is painted
  sw.render();
}

export const closeSettingsModal = () => settingsWindow.close();
export function toggleSettingsModal() {
  if (settingsWindow.isOpen()) settingsWindow.close();
  else openSettingsModal();
}
