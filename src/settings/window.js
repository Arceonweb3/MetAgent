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

/** @type {any} */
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

// Structural equality for Quick Fill settings objects (avoids JSON.stringify key-order sensitivity)
function sameSettings(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => sameSettings(v, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameSettings(a[k], b[k]));
}

/** @type {(() => void) | null} */
let unwatchQf = null;
let ownSaves = 0;
let pendingWatchRender = false;
/** @type {any} */
let lastRenderedQf = null;

// Saves through the shared store and reports a storage failure in the footer.
// Coalesces our own storage.onChanged notification so panes that render after saveQf never double-render,
// while panes that rely on watch (damm-pane switches) still get one render via microtask.
// Resolves with the saved settings, or null when saving failed.
sw.saveQf = async function(mutate) {
  ownSaves++;
  try {
    sw.qf = await qfStore.update(mutate);
    if (pendingWatchRender) {
      queueMicrotask(() => {
        if (pendingWatchRender && state.isSettingsOpen) sw.render();
      });
    }
    return sw.qf;
  } catch (e) {
    console.warn("[MetAgent] Could not save Quick Fill settings:", e.message);
    sw.setMessage("Couldn't save. Reload the page and try again.", "error");
    return null;
  } finally {
    ownSaves--;
  }
};

async function ensureLoaded() {
  if (sw.qf) return;
  if (!sw.loading) {
    sw.loading = qfStore.load().then((settings) => {
      sw.qf = settings;
      // Saves from other tabs (or this window) keep the view current
      unwatchQf?.();
      unwatchQf = qfStore.watch((next) => {
        sw.qf = next;
        if (!state.isSettingsOpen) return;
        if (ownSaves > 0) {
          pendingWatchRender = true;
          return;
        }
        if (lastRenderedQf && sameSettings(next, lastRenderedQf)) return;
        sw.render();
      });
    });
  }
  await sw.loading;
}

// ── Build ──
// Builds the persistent frame (header, nav rail, pane container, footer) once; sw.render() updates
// only the active pane, footer actions/message, title, and nav state without rebuilding the whole card.
/** @type {any} */
let titleEl = null;
/** @type {any} */
let navEl = null;
/** @type {any} */
let paneEl = null;
/** @type {any} */
let msgEl = null;
/** @type {any} */
let actionsEl = null;
/** @type {string | null} */
let renderedGroup = null;

function build(overlay) {
  sw.root = overlay;
  renderedGroup = null;
  titleEl = h("h2", { id: "metagent-sw-title", class: "metagent-modal-title" });
  navEl = h("nav", { class: "metagent-sw-nav", "aria-label": "Settings" });
  paneEl = h("section", { class: "metagent-sw-pane", role: "tabpanel" });
  msgEl = h("p", { class: "metagent-sw-message", role: "status", "aria-live": "polite" });
  actionsEl = h("div", { class: "metagent-sw-actions" });

  sw.card = h("div", { class: "metagent-modal-card metagent-settings-card", "aria-labelledby": "metagent-sw-title" },
    h("div", { class: "metagent-modal-header" },
      h("div", { class: "metagent-modal-title-wrap" }, titleEl),
      h("button", {
        type: "button",
        id: "metagent-sw-close",
        class: "metagent-btn-icon metagent-modal-close-btn",
        "aria-label": "Close Settings",
        onclick: () => closeSettingsModal(),
      }, icon("close", { size: 8 })),
    ),
    h("div", { class: "metagent-sw-layout" }, navEl, paneEl),
    h("div", { class: "metagent-modal-footer metagent-sw-footer" }, msgEl, actionsEl),
  );
  overlay.append(sw.card);
  return sw.card;
}

const toNodes = (val) => (Array.isArray(val) ? val : [val]).flat(Infinity).filter(Boolean);

// ── Render ──
// Updates the open section, footer, and nav state in place. Focus and caret survive by element id.
sw.render = function() {
  if (!sw.card || !paneEl) return;
  pendingWatchRender = false;
  lastRenderedQf = sw.qf ? structuredClone(sw.qf) : null;

  const active = activeElement();
  const focusId = sw.card.contains(active) ? active.id : null;
  const caret = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  const paneScroll = paneEl.scrollTop || 0;

  const currentTab = tabOf(sw.tab);
  const pane = sw.panes[sw.tab];
  // Only the render that opens the window or switches a tab animates; an edit redraws the pane in place
  const enter = sw.enterPending;
  sw.enterPending = false;

  if (titleEl) titleEl.textContent = currentTab.label;

  // Rebuild nav only when first rendered or when switching between General and Quick Fill groups
  if (renderedGroup !== currentTab.group) {
    navEl.replaceChildren(...buildNavContents(currentTab.group));
    renderedGroup = currentTab.group;
  } else {
    updateNavState(currentTab.group);
  }

  const paneContent = toNodes(sw.qf && pane ? pane.render() : h("p", { class: "metagent-sw-hint", text: "Loading…" }));
  if (enter) {
    const freshPane = h("section", {
      id: `metagent-sw-panel-${sw.tab}`,
      class: "metagent-sw-pane metagent-stagger",
      role: "tabpanel",
      "aria-labelledby": `metagent-sw-tab-${sw.tab}`,
    }, paneContent);
    paneEl.replaceWith(freshPane);
    paneEl = freshPane;
  } else {
    paneEl.id = `metagent-sw-panel-${sw.tab}`;
    paneEl.className = "metagent-sw-pane";
    paneEl.setAttribute("aria-labelledby", `metagent-sw-tab-${sw.tab}`);
    paneEl.replaceChildren(...paneContent);
  }

  applyMessage(msgEl);
  actionsEl.replaceChildren(...toNodes(sw.qf && pane?.actions ? pane.actions() : []));

  paneEl.scrollTop = paneScroll;
  // On narrow screens the tabs scroll sideways: keep the current one visible
  const navList = navEl.querySelector(".metagent-sw-tabs");
  const activeTab = navList?.querySelector(".metagent-sw-tab.active");
  if (navList && activeTab && navList.scrollWidth > navList.clientWidth) {
    const offset = activeTab.getBoundingClientRect().left - navList.getBoundingClientRect().left;
    navList.scrollLeft += offset - (navList.clientWidth - activeTab.offsetWidth) / 2;
  }
  if (focusId && activeElement()?.id !== focusId) {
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

function buildNavContents(group) {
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
          if (tabOf(sw.tab).group !== g.id) sw.goTo(tabsIn(g.id)[0].id);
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

  return [
    h("div", { class: "metagent-sw-nav-label", text: versionLabel("Settings") }),
    seg,
    list,
  ];
}

function updateNavState(group) {
  for (const tab of tabsIn(group)) {
    const btn = navEl.querySelector(`#metagent-sw-tab-${tab.id}`);
    if (!btn) continue;
    const selected = tab.id === sw.tab;
    btn.classList.toggle("active", selected);
    btn.setAttribute("aria-selected", selected ? "true" : "false");
    btn.tabIndex = selected ? 0 : -1;
  }
  sw.refreshNavDirty();
}

// Updates the unsaved dots in the navigation without a full render (keeps typing smooth)
sw.refreshNavDirty = function() {
  if (!sw.card) return;
  const group = tabOf(sw.tab).group;
  for (const g of GROUPS) {
    const segBtn = sw.card.querySelector(`#metagent-sw-seg-${g.id}`);
    if (!segBtn) continue;
    const dot = segBtn.querySelector(".metagent-sw-dirty-dot");
    const dirty = g.id !== group && tabsIn(g.id).some((t) => isTabDirty(t.id));
    if (dirty && !dot) segBtn.append(dirtyDot());
    if (!dirty && dot) dot.remove();
  }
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

async function openSettingsModal(tabId) {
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
export function stopSettingsModal() {
  try { unwatchQf?.(); } catch {}
  unwatchQf = null;
  sw.loading = null;
  pendingWatchRender = false;
  lastRenderedQf = null;
  renderedGroup = null;
  if (settingsWindow.isOpen()) settingsWindow.close({ restoreFocus: false, instant: true });
}
