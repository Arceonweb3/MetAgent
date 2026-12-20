import { deepEqual } from "../shared/protocol.js";
import { fromEvent, findConflicts } from "../shared/hotkey.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { defaultHotkeys, state } from "../state.js";
import { saveHotkeys } from "../widget/controls.js";
import { checkKey } from "../quickfill/validate.js";
import { settingsUi as sw, settingsGroup } from "./window.js";

const MODIFIER = /^(Alt|Control|Shift|Meta|OS)(Left|Right)?$/;
const clone = (v) => structuredClone(v);

/** @type {{ main: any, baseMain: any, mainErrors: Record<string, any> }} */
const local = { main: null, baseMain: null, mainErrors: {} };
/** @type {{ token: string, onCapture: (pressed: any) => void, onCancel?: () => void } | null} */
let activeRecorder = null;
const savedMain = () => state.hotkeys || defaultHotkeys;

function initDrafts() {
  const main = savedMain();
  local.main = clone(main);
  local.baseMain = clone(main);
  local.mainErrors = {};
}

const isMainDirty = () => !!local.main && !deepEqual(local.main, local.baseMain || savedMain());
const isDirty = () => !!local.main && isMainDirty();

function syncFromStores() {
  if (!local.main) return false;
  const cur = savedMain();
  if (!cur || deepEqual(local.baseMain, cur)) return false;
  let changed = false;
  if (!isMainDirty()) { local.main = clone(cur); local.mainErrors = {}; changed = true; }
  local.baseMain = clone(cur);
  return changed;
}

export function syncMainHotkeys() {
  if (!syncFromStores()) return;
  if (state.isSettingsOpen && sw.tab === "hotkeys") sw.render();
  else sw.refreshNavDirty?.();
}

function onRecordKeyDown(e) {
  const rec = activeRecorder;
  if (!rec || !state.isSettingsOpen) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Escape") {
    const { onCancel } = rec;
    setRecorder(null);
    onCancel?.();
    return;
  }
  if (MODIFIER.test(e.code) || ["Alt", "Control", "Shift", "Meta"].includes(e.key)) return;
  const pressed = fromEvent(e);
  const { onCapture } = rec;
  setRecorder(null);
  onCapture(pressed);
}

let recordKeyBound = false;
function setRecorder(next) {
  activeRecorder = next;
  state.isRecordingHotkey = next ? next.token : null;
  if (typeof window === "undefined") return;
  if (next && !recordKeyBound) { window.addEventListener("keydown", onRecordKeyDown, true); recordKeyBound = true; }
  else if (!next && recordKeyBound) { window.removeEventListener("keydown", onRecordKeyDown, true); recordKeyBound = false; }
}

export const stopHotkeyRecorder = () => setRecorder(null);

export function toggleHotkeyRecorder(token, { id, onCapture }) {
  const wasSame = activeRecorder?.token === token;
  const focusBtn = () => $(id)?.focus();
  setRecorder(wasSame ? null : {
    token,
    onCapture: (pressed) => { onCapture(pressed); focusBtn(); },
    onCancel: () => { sw.render(); focusBtn(); },
  });
  sw.render();
  focusBtn();
}

function kbd(text) {
  const out = [];
  String(text || "").split(" + ").forEach((part, i) => {
    if (i) out.push(h("span", { class: "metagent-sw-kbd-plus", text: "+" }));
    out.push(h("span", { class: "metagent-kbd", text: part.trim() }));
  });
  return out;
}

/**
 * @param {{ id: string, token: string, label: string, name: string, warning?: { badge: string, text: string } | null, onToggle: () => void }} opts
 */
export function renderHotkeyButton({ id, token, label, name, warning = null, onToggle }) {
  const isRec = activeRecorder?.token === token;
  return h("button", {
    type: "button", id, class: `metagent-hotkey-btn${isRec ? " is-recording" : ""}`,
    "aria-label": isRec ? `Recording ${name}. Press the new keys, or Escape to cancel.` : `Change ${name}, currently ${label}${warning ? `. ${warning.text}` : ""}`,
    title: !isRec && warning ? warning.text : null,
    onclick: onToggle,
  }, isRec ? h("span", { text: "Press keys…" }) : [...kbd(label), warning && h("span", { class: "metagent-hotkey-warn-msg", "aria-hidden": "true", text: warning.badge })]);
}

function renderMain() {
  const conflicts = findConflicts(local.main);
  return settingsGroup("Main window", { hint: "Strategy hotkeys are edited inside each Quick Fill section." },
    h("div", { class: "metagent-hotkeys-list" }, Object.keys(local.main).map((id) => {
      const hk = local.main[id], partner = conflicts[id], error = local.mainErrors[id];
      const recId = `metagent-sw-hk-main-${id}`, token = `main:${id}`;
      return h("div", { class: `metagent-hotkey-row metagent-sw-hotkey-row${partner || error ? " has-conflict" : ""}` },
        h("div", { class: "metagent-hotkey-meta" }, h("div", { class: "metagent-hotkey-title" }, h("span", { text: hk.name }),
          error ? h("span", { class: "metagent-hotkey-conflict-msg", role: "alert", text: error })
            : partner && h("span", { class: "metagent-hotkey-conflict-msg", text: `Same as ${local.main[partner]?.name || "another action"}` }))),
        h("div", { class: "metagent-hotkey-action" }, renderHotkeyButton({
          id: recId, token, label: hk.label, name: hk.name,
          onToggle: () => toggleHotkeyRecorder(token, {
            id: recId,
            onCapture(pressed) {
              const err = checkKey(pressed);
              if (err) local.mainErrors[id] = err;
              else { delete local.mainErrors[id]; local.main[id] = { ...local.main[id], ...pressed }; }
              sw.render();
            },
          }),
        })));
    })));
}

async function save() {
  if (!isMainDirty() || Object.keys(findConflicts(local.main)).length) return;
  stopHotkeyRecorder();
  if (!(await saveHotkeys(clone(local.main)))) {
    if (state.isSettingsOpen && sw.tab === "hotkeys") { sw.message = { text: "Main window hotkeys couldn't be saved. Try again.", kind: "error" }; sw.render(); }
    return;
  }
  const main = savedMain();
  local.main = clone(main);
  local.baseMain = clone(main);
  local.mainErrors = {};
  if (!state.isSettingsOpen || sw.tab !== "hotkeys") return;
  sw.message = { text: "Hotkeys saved ✓", kind: "ok" };
  sw.render();
}

function resetDefaults() {
  stopHotkeyRecorder();
  local.main = clone(defaultHotkeys);
  local.mainErrors = {};
  sw.message = { text: "Defaults restored. Save & Apply to keep them.", kind: "ok" };
  sw.render();
}

sw.panes.hotkeys = {
  render() { if (!local.main) initDrafts(); else syncFromStores(); return [h("div", { class: "metagent-sw-columns" }, renderMain())]; },
  actions() {
    const hasConflict = local.main && Object.keys(findConflicts(local.main)).length > 0;
    return [
      hasConflict && h("span", { class: "metagent-sw-error", text: "Resolve the conflicts first" }),
      h("button", { type: "button", id: "metagent-sw-hk-reset", class: "metagent-btn-freset", text: "Reset Defaults", onclick: resetDefaults }),
      h("button", { type: "button", id: "metagent-sw-hk-save", class: "metagent-btn-fapply", text: "Save & Apply", disabled: hasConflict || !isDirty(), onclick: save }),
    ];
  },
  isDirty,
  onEnter() { if (!local.main) initDrafts(); else syncFromStores(); },
  onLeave: () => stopHotkeyRecorder(),
};
