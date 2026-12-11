/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings (shell)
   Every setting in one panel: Quick Fill strategies, wallet,
   backup and all hotkeys. Lives in the toolbar popup's Settings
   tab (src/popup/popup.js); the gear button in the main window's
   header and the Open Settings hotkey open the popup there.
   The panes live in general.js, strategies.js, damm-pane.js and
   hotkeys.js and register themselves in `settingsUi.panes`.
   Built with DOM calls and textContent only (no innerHTML): strategy
   names and imported files are user-controlled.
   ────────────────────────────────────────────────────────────── */

import { deepEqual } from "../shared/protocol.js";
import { NO_CHANGE } from "../shared/store.js";
import { h } from "../config.js";
import { $, activeElement } from "../ui/shadow.js";
import { state } from "../state.js";
import { qfStore } from "../quickfill/store.js";

// The sections, in the popup's list order and groups (src/popup/menus.js)
export const SETTINGS_SECTIONS = Object.freeze([
  { id: "colours", group: "General", icon: "sliders", label: "Colours", hint: "Colour preset" },
  { id: "position", group: "General", icon: "sliders", label: "Window position", hint: "Corner of the page window" },
  { id: "wallet", group: "General", icon: "wallet", label: "Wallet", hint: "Public address" },
  { id: "backup", group: "General", icon: "sliders", label: "Backup", hint: "Export, import" },
  { id: "hotkeys", group: "General", icon: "keyboard", label: "Hotkeys", hint: "Keyboard shortcuts" },
  { id: "dlmm", group: "Quick Fill", icon: "bars", label: "DLMM positions", hint: "Strategies for new positions" },
  { id: "damm", group: "Quick Fill", icon: "droplet", label: "DAMM v2 positions", hint: "Deposit amount" },
  { id: "createDlmm", group: "Quick Fill", icon: "plusSquare", label: "Create DLMM", hint: "New pool defaults" },
  { id: "createDamm", group: "Quick Fill", icon: "plusCircle", label: "Create DAMM v2", hint: "New pool defaults" },
]);
const TABS = SETTINGS_SECTIONS;

/** "general" (before the redesign: colours, position, wallet and backup on one page) opens Colours */
export const settingsSectionId = (id) => (id === "general" ? "colours" : id);
const tabOf = (id) => TABS.find((t) => t.id === settingsSectionId(id)) || TABS[0];
/** True while the section holds edits that aren't saved yet */
export const isSettingsSectionDirty = (id) => settingsUi.panes[id]?.isDirty?.() || false;

/** @type {any} */
export const settingsUi = {
  tab: "colours",
  qf: null,            // last saved Quick Fill settings (sanitized)
  loading: null,       // Promise while the first load runs
  message: null,       // { text, kind: "ok" | "error" } in the footer
  enterPending: false,
  closing: false,      // the popup is closing: saveQf writes at once
  root: null,
  card: null,
  panes: {},
};

const sw = settingsUi;

// ── Helpers shared by the panes ──

/**
 * A titled group of rows: the small uppercase heading sits above a framed box.
 * @param {string} title @param {{ id?: string, hint?: string, sub?: any }} opts @param {...any} children
 */
export function settingsGroup(title, { id, hint, sub } = {}, ...children) {
  return h("section", { class: "metagent-sw-group" },
    h("div", { class: "metagent-sw-group-head" },
      h("h3", { id: id || null, class: "metagent-sw-card-title metagent-sw-group-title", text: title }),
      sub || null,
    ),
    h("div", { class: "metagent-sw-box" }, ...children),
    hint && h("p", { class: "metagent-sw-hint metagent-sw-group-hint", text: hint }),
  );
}

sw.setMessage = function(text, kind) {
  sw.message = text ? { text, kind: kind || "ok" } : null;
  const el = sw.root?.querySelector(".metagent-sw-message");
  if (el) applyMessage(el);
};

function applyMessage(el) {
  el.textContent = sw.message?.text || "";
  el.className = `metagent-sw-message${sw.message ? ` metagent-sw-message-${sw.message.kind}` : ""}`;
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
  // The popup is closing: one direct write from the last known settings (a queued update's read
  // would never come back)
  if (sw.closing && sw.qf) {
    const draft = structuredClone(sw.qf);
    const next = mutate(draft);
    if (next === NO_CHANGE) return sw.qf;
    try {
      sw.qf = await qfStore.writeNow(next === undefined ? draft : next);
      return sw.qf;
    } catch {
      return null;
    }
  }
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
        if (lastRenderedQf && deepEqual(next, lastRenderedQf)) return;
        sw.render();
      });
    });
  }
  await sw.loading;
}

// ── Build ──
// Builds the persistent frame (header, pane container, footer) once; sw.render() updates only the
// active pane, footer actions/message and title without rebuilding the whole card. The popup lists
// the sections and adds a Back button to the header (src/popup/menus.js).
/** @type {any} */
let titleEl = null;
/** @type {any} */
let paneEl = null;
/** @type {any} */
let msgEl = null;
/** @type {any} */
let actionsEl = null;

function build(overlay) {
  sw.root = overlay;
  titleEl = h("h2", { id: "metagent-sw-title", class: "metagent-modal-title" });
  paneEl = h("section", { class: "metagent-sw-pane", role: "region", "aria-labelledby": "metagent-sw-title" });
  msgEl = h("p", { class: "metagent-sw-message", role: "status", "aria-live": "polite" });
  actionsEl = h("div", { class: "metagent-sw-actions" });

  sw.card = h("div", { class: "metagent-modal-card metagent-settings-card", "aria-labelledby": "metagent-sw-title" },
    h("div", { class: "metagent-modal-header" },
      h("div", { class: "metagent-modal-title-wrap" }, titleEl),
    ),
    h("div", { class: "metagent-sw-layout" }, paneEl),
    h("div", { class: "metagent-modal-footer metagent-sw-footer" }, msgEl, actionsEl),
  );
  overlay.append(sw.card);
  return sw.card;
}

const toNodes = (val) => (Array.isArray(val) ? val : [val]).flat(Infinity).filter(Boolean);

// ── Render ──
// Updates the open section and footer in place. Focus and caret survive by element id.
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

  const paneContent = toNodes(sw.qf && pane ? pane.render() : h("p", { class: "metagent-sw-hint", text: "Loading…" }));
  if (enter) {
    const freshPane = h("section", {
      id: `metagent-sw-panel-${sw.tab}`,
      class: "metagent-sw-pane metagent-stagger",
      role: "region",
      "aria-labelledby": "metagent-sw-title",
    }, paneContent);
    paneEl.replaceWith(freshPane);
    paneEl = freshPane;
  } else {
    paneEl.id = `metagent-sw-panel-${sw.tab}`;
    paneEl.className = "metagent-sw-pane";
    paneEl.replaceChildren(...paneContent);
  }

  applyMessage(msgEl);
  actionsEl.replaceChildren(...toNodes(sw.qf && pane?.actions ? pane.actions() : []));

  paneEl.scrollTop = paneScroll;
  if (focusId && activeElement()?.id !== focusId) {
    const el = $(focusId);
    if (el) {
      el.focus({ preventScroll: true });
      if (caret && typeof el.setSelectionRange === "function") {
        try { el.setSelectionRange(caret[0], caret[1]); } catch {}
      }
    }
  }
  sw.onDirtyChange?.();
};

// A section's unsaved state changed: the popup's list redraws its dots (set by src/popup/menus.js)
sw.onDirtyChange = null;
sw.refreshNavDirty = function() {
  sw.onDirtyChange?.();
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

// ── Panel ──
// The popup builds the panel once (mountSettings) and shows or hides it with its tab
// (showSettings / hideSettings). state.isSettingsOpen is true only while it is on screen.

/** Builds the panel into `container` and loads the saved settings. */
export async function mountSettings(container, tabId) {
  if (tabId && TABS.some((t) => t.id === tabId)) sw.tab = tabId;
  build(container);
  state.isSettingsOpen = true;
  sw.message = null;
  sw.render();
  await ensureLoaded();
  sw.panes[sw.tab]?.onEnter?.();
  sw.enterPending = true;
  sw.render();
}

/** The Settings tab came back on screen, optionally on a given section. */
export function showSettings(tabId) {
  if (!sw.card) return;
  state.isSettingsOpen = true;
  if (tabId && tabId !== sw.tab && TABS.some((t) => t.id === tabId)) {
    sw.goTo(tabId);
    return;
  }
  sw.panes[sw.tab]?.onEnter?.();
  sw.render();
}

/** The Settings tab left the screen (another popup tab, or the popup is closing). */
export function hideSettings() {
  if (!state.isSettingsOpen) return;
  sw.panes[sw.tab]?.onLeave?.();
  state.isSettingsOpen = false;
}

/** The popup is closing: leaves Settings, saving what its sections still hold. */
export function closeSettings() {
  sw.closing = true;
  try { hideSettings(); } finally { sw.closing = false; }
}

/** Escape: closes the innermost thing (an open dropdown or armed delete). True when handled. */
export const settingsEscape = () => !!sw.panes[sw.tab]?.onEscape?.();
