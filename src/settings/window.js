import { deepEqual } from "../shared/protocol.js";
import { NO_CHANGE } from "../shared/store.js";
import { h } from "../config.js";
import { $, activeElement } from "../ui/shadow.js";
import { state } from "../state.js";
import { qfStore } from "../quickfill/defaults.js";

export const SETTINGS_SECTIONS = Object.freeze([
  { id: "position", group: "General", icon: "sliders", label: "Window position", hint: "Corner of the page window" },
  { id: "wallet", group: "General", icon: "wallet", label: "Wallet", hint: "Public address" },
  { id: "hotkeys", group: "General", icon: "keyboard", label: "Hotkeys", hint: "Keyboard shortcuts" },
  { id: "dlmm", group: "Quick Fill", icon: "bars", label: "DLMM positions", hint: "Strategies for new positions" },
  { id: "dlmmPro", group: "Quick Fill", icon: "bars", label: "DLMM Pro positions", hint: "Strategies for new positions" },
  { id: "damm", group: "Quick Fill", icon: "droplet", label: "DAMM v2 positions", hint: "Deposit amount" },
  { id: "createDlmm", group: "Quick Fill", icon: "plusSquare", label: "Create DLMM", hint: "New pool defaults" },
  { id: "createDlmmPro", group: "Quick Fill", icon: "plusSquare", label: "Create DLMM Pro", hint: "New pool defaults" },
  { id: "createDamm", group: "Quick Fill", icon: "plusCircle", label: "Create DAMM v2", hint: "New pool defaults" },
]);
const LEGACY_SECTIONS = new Set(["general", "colours", "backup"]);
export const settingsSectionId = (id) => (LEGACY_SECTIONS.has(id) ? "position" : id);
const tabOf = (id) => SETTINGS_SECTIONS.find((t) => t.id === settingsSectionId(id)) || SETTINGS_SECTIONS[0];
export const isSettingsSectionDirty = (id) => settingsUi.panes[id]?.isDirty?.() || false;

/** @type {any} */
export const settingsUi = { tab: "position", qf: null, loading: null, message: null, enterPending: false, closing: false, root: null, card: null, panes: {} };
const sw = settingsUi;

/** @param {string} title @param {{ id?: string, hint?: string, sub?: any }} [opts] @param {...any} children */
export function settingsGroup(title, { id, hint, sub } = {}, ...children) {
  return h("section", { class: "metagent-sw-group" },
    h("div", { class: "metagent-sw-group-head" }, h("h3", { id: id || null, class: "metagent-sw-card-title metagent-sw-group-title", text: title }), sub || null),
    h("div", { class: "metagent-sw-box" }, ...children),
    hint && h("p", { class: "metagent-sw-hint metagent-sw-group-hint", text: hint }));
}

const applyMessage = (el) => {
  el.textContent = sw.message?.text || "";
  el.className = `metagent-sw-message${sw.message ? ` metagent-sw-message-${sw.message.kind}` : ""}`;
};
sw.setMessage = (text, kind) => {
  sw.message = text ? { text, kind: kind || "ok" } : null;
  const el = sw.root?.querySelector(".metagent-sw-message");
  if (el) applyMessage(el);
};

/** @type {(() => void) | null} */ let unwatchQf = null;
/** @type {any} */ let lastRenderedQf = null;
let ownSaves = 0, pendingWatchRender = false;

sw.saveQf = async function(mutate) {
  if (sw.closing && sw.qf) {
    const draft = structuredClone(sw.qf), next = mutate(draft);
    if (next === NO_CHANGE) return sw.qf;
    try { return (sw.qf = await qfStore.writeNow(next === undefined ? draft : next)); } catch { return null; }
  }
  ownSaves++;
  try {
    sw.qf = await qfStore.update(mutate);
    if (pendingWatchRender) queueMicrotask(() => { if (pendingWatchRender && state.isSettingsOpen) sw.render(); });
    return sw.qf;
  } catch (e) {
    console.warn("[MetAgent] Could not save Quick Fill settings:", e.message);
    if (state.isSettingsOpen) sw.setMessage("Couldn't save. Reload the page and try again.", "error");
    return null;
  } finally { ownSaves--; }
};

async function ensureLoaded() {
  if (sw.qf) return;
  sw.loading ??= qfStore.load().then((settings) => {
    sw.qf = settings;
    unwatchQf?.();
    unwatchQf = qfStore.watch((next) => {
      sw.qf = next;
      if (!state.isSettingsOpen) return;
      if (ownSaves > 0) { pendingWatchRender = true; return; }
      if (!lastRenderedQf || !deepEqual(next, lastRenderedQf)) sw.render();
    });
  });
  await sw.loading;
}

/** @type {any} */ let titleEl = null;
/** @type {any} */ let paneEl = null;
/** @type {any} */ let msgEl = null;
/** @type {any} */ let actionsEl = null;

function build(overlay) {
  sw.root = overlay;
  titleEl = h("h2", { id: "metagent-sw-title", class: "metagent-modal-title" });
  paneEl = h("section", { class: "metagent-sw-pane", role: "region", "aria-labelledby": "metagent-sw-title" });
  msgEl = h("p", { class: "metagent-sw-message", role: "status", "aria-live": "polite" });
  actionsEl = h("div", { class: "metagent-sw-actions" });
  sw.card = h("div", { class: "metagent-modal-card metagent-settings-card", "aria-labelledby": "metagent-sw-title" },
    h("div", { class: "metagent-modal-header" }, h("div", { class: "metagent-modal-title-wrap" }, titleEl)),
    h("div", { class: "metagent-sw-layout" }, paneEl),
    h("div", { class: "metagent-modal-footer metagent-sw-footer" }, msgEl, actionsEl));
  overlay.append(sw.card);
  return sw.card;
}

const toNodes = (val) => (Array.isArray(val) ? val : [val]).flat(Infinity).filter(Boolean);

sw.render = function() {
  if (!sw.card || !paneEl) return;
  pendingWatchRender = false;
  lastRenderedQf = sw.qf ? structuredClone(sw.qf) : null;
  const active = activeElement(), focusId = sw.card.contains(active) ? active.id : null;
  const caret = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  const paneScroll = paneEl.scrollTop || 0, currentTab = tabOf(sw.tab), pane = sw.panes[sw.tab];
  const enter = sw.enterPending;
  sw.enterPending = false;
  if (titleEl) titleEl.textContent = currentTab.label;

  const paneContent = toNodes(sw.qf && pane ? pane.render() : h("p", { class: "metagent-sw-hint", text: "Loading…" }));
  if (enter) {
    const freshPane = h("section", { id: `metagent-sw-panel-${sw.tab}`, class: "metagent-sw-pane metagent-stagger", role: "region", "aria-labelledby": "metagent-sw-title" }, paneContent);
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
      if (caret && typeof el.setSelectionRange === "function") try { el.setSelectionRange(caret[0], caret[1]); } catch {}
    }
  }
  sw.onDirtyChange?.();
};

sw.onDirtyChange = null;
sw.refreshNavDirty = () => sw.onDirtyChange?.();

sw.goTo = function(tabId) {
  if (!SETTINGS_SECTIONS.some((t) => t.id === tabId)) return;
  sw.panes[sw.tab]?.onLeave?.();
  sw.tab = tabId;
  sw.message = null;
  sw.panes[tabId]?.onEnter?.();
  sw.enterPending = true;
  sw.render();
  const pane = sw.card?.querySelector(".metagent-sw-pane");
  if (pane) pane.scrollTop = 0;
};

export async function mountSettings(container, tabId) {
  if (tabId && SETTINGS_SECTIONS.some((t) => t.id === tabId)) sw.tab = tabId;
  build(container);
  state.isSettingsOpen = true;
  sw.message = null;
  sw.render();
  await ensureLoaded();
  if (!state.isSettingsOpen) return;
  sw.panes[sw.tab]?.onEnter?.();
  sw.enterPending = true;
  sw.render();
}

export function showSettings(tabId) {
  if (!sw.card) return;
  state.isSettingsOpen = true;
  if (tabId && tabId !== sw.tab && SETTINGS_SECTIONS.some((t) => t.id === tabId)) { sw.goTo(tabId); return; }
  sw.panes[sw.tab]?.onEnter?.();
  sw.render();
}

export function hideSettings() {
  if (!state.isSettingsOpen) return;
  sw.panes[sw.tab]?.onLeave?.();
  state.isSettingsOpen = false;
}

export function closeSettings() {
  sw.closing = true;
  try { hideSettings(); } finally { sw.closing = false; }
}

export const settingsEscape = () => !!sw.panes[sw.tab]?.onEscape?.();
