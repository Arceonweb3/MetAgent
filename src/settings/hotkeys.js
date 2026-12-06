/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: Hotkeys pane
   Two groups, one recorder:
   - Main window (trading sites): metagent_hotkeys, conflicts are
     shown and block saving; keys the page needs (Tab, Enter, F5…
     alone) are refused with checkKey.
   - Strategies (Meteora): the 5 Quick Fill slots in
     metagent_quickfill, checked with checkHotkey (avoids
     Meteora's own keys). A key without Alt or Ctrl is allowed and
     gets a note (hotkeyNote).
   The two groups never run on the same page, so they may share keys.
   ────────────────────────────────────────────────────────────── */

import { deepEqual } from "../shared/protocol.js";
import { fromEvent, fromStored, findConflicts } from "../shared/hotkey.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { defaultHotkeys, state } from "../state.js";
import { saveHotkeys } from "../widget/hotkey-store.js";
import { checkKey, checkHotkey, hotkeyNote } from "../quickfill/validate.js";
import { defaultSettings } from "../quickfill/defaults.js";
import { settingsUi as sw } from "./window.js";

const MODIFIER = /^(Alt|Control|Shift|Meta|OS)(Left|Right)?$/;
const clone = (v) => structuredClone(v);

const SLOT_USE = [
  "DLMM strategy 1 · Create strategy 1 · DAMM v2 Fill",
  "DLMM strategy 2 · Create strategy 2",
  "DLMM strategy 3 · Create strategy 3",
  "DLMM strategy 4",
  "DLMM strategy 5",
];

/** @type {{ main: any, slots: any, recording: { group: string, id: any } | null, mainErrors: Record<string, any>, slotErrors: Record<string, any> }} */
const local = {
  main: null,       // draft of the main window hotkeys
  slots: null,      // draft of the 5 strategy hotkeys
  recording: null,  // { group: "main" | "slots", id }
  mainErrors: {},   // id -> why the last key pressed for it was refused
  slotErrors: {},
};

const savedMain = () => state.hotkeys || defaultHotkeys;

function initDrafts() {
  local.main = clone(savedMain());
  local.slots = clone(sw.qf.hotkeys);
  local.mainErrors = {};
  local.slotErrors = {};
}

function isDirty() {
  if (!local.main || !sw.qf) return false;
  return !deepEqual(local.main, savedMain()) || !deepEqual(local.slots, sw.qf.hotkeys);
}

// Capture phase on window, so the key never reaches the page or the global dispatcher while recording
function onRecordKeyDown(e) {
  const rec = local.recording;
  if (!rec || !state.isSettingsOpen) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Escape") {
    const back = rec;
    setRecording(null);
    sw.render();
    focusRecorder(back);
    return;
  }
  if (MODIFIER.test(e.code) || ["Alt", "Control", "Shift", "Meta"].includes(e.key)) return; // wait for the actual key
  const pressed = fromEvent(e);

  if (rec.group === "main") {
    const error = checkKey(pressed);
    if (error) local.mainErrors[rec.id] = error;
    else {
      delete local.mainErrors[rec.id];
      local.main[rec.id] = { ...local.main[rec.id], ...pressed };
    }
  } else {
    // Normalize through fromStored so conflict checks, dirty state, and saved values agree (e.g. Numpad1 vs Digit1)
    const hk = fromStored(pressed);
    const others = local.slots.filter((_, i) => i !== rec.id);
    const error = hk ? checkHotkey(hk, others) : "Press a key";
    if (error) local.slotErrors[rec.id] = error;
    else {
      delete local.slotErrors[rec.id];
      local.slots[rec.id] = hk;
    }
  }
  setRecording(null);
  sw.render();
  focusRecorder(rec);
}

let recordKeyBound = false;
function setRecording(next) {
  local.recording = next;
  state.isRecordingHotkey = next ? `${next.group}:${next.id}` : null;
  if (typeof window === "undefined") return;
  if (next && !recordKeyBound) {
    window.addEventListener("keydown", onRecordKeyDown, true);
    recordKeyBound = true;
  } else if (!next && recordKeyBound) {
    window.removeEventListener("keydown", onRecordKeyDown, true);
    recordKeyBound = false;
  }
}

export function stopHotkeyRecorder() {
  setRecording(null);
}

function recorderId(rec) {
  return `metagent-sw-hk-${rec.group}-${rec.id}`;
}

function focusRecorder(rec) {
  $(recorderId(rec))?.focus();
}

function kbd(text) {
  const parts = String(text || "").split(" + ");
  const out = [];
  parts.forEach((part, i) => {
    if (i) out.push(h("span", { class: "metagent-sw-kbd-plus", text: "+" }));
    out.push(h("span", { class: "metagent-kbd", text: part.trim() }));
  });
  return out;
}

// `warning`: a short badge shown after the keys, inside the fixed-size button, so it never moves the row
function recorderButton(rec, text, name, warning) {
  const isRec = local.recording?.group === rec.group && local.recording?.id === rec.id;
  return h("button", {
    type: "button",
    id: recorderId(rec),
    class: `metagent-hotkey-btn${isRec ? " is-recording" : ""}`,
    "aria-label": isRec ? `Recording ${name}. Press the new keys, or Escape to cancel.` : `Change ${name}, currently ${text}${warning ? `. ${warning.text}` : ""}`,
    title: !isRec && warning ? warning.text : null,
    onclick: () => {
      setRecording(isRec ? null : rec);
      sw.render();
      focusRecorder(rec);
    },
  }, isRec ? h("span", { text: "Press keys…" }) : [
    ...kbd(text),
    warning && h("span", { class: "metagent-hotkey-warn-msg", "aria-hidden": "true", text: warning.badge }),
  ]);
}

function renderMain() {
  const conflicts = findConflicts(local.main);
  const rows = Object.keys(local.main).map((id) => {
    const hk = local.main[id];
    const partner = conflicts[id];
    const error = local.mainErrors[id];
    return h("div", { class: `metagent-hotkey-row metagent-sw-hotkey-row${partner || error ? " has-conflict" : ""}` },
      h("div", { class: "metagent-hotkey-meta" },
        h("div", { class: "metagent-hotkey-title" },
          h("span", { text: hk.name }),
          error ? h("span", { class: "metagent-hotkey-conflict-msg", role: "alert", text: error })
            : partner && h("span", { class: "metagent-hotkey-conflict-msg", text: `Same as ${local.main[partner]?.name || "another action"}` }),
        ),
      ),
      h("div", { class: "metagent-hotkey-action" }, recorderButton({ group: "main", id }, hk.label, hk.name)),
    );
  });
  return h("div", { class: "metagent-filter-card metagent-sw-card" },
    h("h3", { class: "metagent-sw-card-title", text: "Main window" }),
    h("div", { class: "metagent-hotkeys-list" }, rows),
  );
}

function renderSlots() {
  const rows = local.slots.map((hk, slot) => {
    const error = local.slotErrors[slot];
    const note = hotkeyNote(hk);
    return h("div", { class: `metagent-hotkey-row metagent-sw-hotkey-row${error ? " has-conflict" : ""}` },
      h("div", { class: "metagent-hotkey-meta" },
        h("div", { class: "metagent-hotkey-title" },
          h("span", { text: `Strategy hotkey ${slot + 1}` }),
          error && h("span", { class: "metagent-hotkey-conflict-msg", role: "alert", text: error }),
        ),
        h("div", { class: "metagent-hotkey-desc", text: SLOT_USE[slot] }),
      ),
      h("div", { class: "metagent-hotkey-action" }, recorderButton({ group: "slots", id: slot }, hk.label, `strategy hotkey ${slot + 1}`,
        note && { badge: "Off while typing", text: note })),
    );
  });
  return h("div", { class: "metagent-filter-card metagent-sw-card" },
    h("h3", { class: "metagent-sw-card-title", text: "Strategies on Meteora" }),
    h("p", { class: "metagent-sw-hint", text: "Shared by every Meteora page. A single letter or digit works too, but not while you type in a field." }),
    h("div", { class: "metagent-hotkeys-list" }, rows),
  );
}

async function save() {
  const conflicts = findConflicts(local.main);
  if (Object.keys(conflicts).length) return;
  const slotConflict = local.slots.some((hk, i) => checkHotkey(hk, local.slots.filter((_, j) => j !== i)));
  if (slotConflict) {
    sw.message = { text: "Resolve the strategy hotkey conflicts first.", kind: "error" };
    sw.render();
    return;
  }
  setRecording(null);
  const slots = clone(local.slots);
  const result = await sw.saveQf((s) => ({ ...s, hotkeys: slots }));
  if (!result) return;
  // The header tooltips follow through storage.onChanged (src/runtime/listeners.js)
  const stored = await saveHotkeys(clone(local.main));
  if (stored) {
    initDrafts();
    sw.message = { text: "Hotkeys saved ✓", kind: "ok" };
    sw.render();
    return;
  }
  // Keep local.main dirty so the user can retry Save & Apply; slots already saved above
  local.slots = clone(sw.qf.hotkeys);
  sw.message = { text: "Main window hotkeys couldn't be saved. Try again.", kind: "error" };
  sw.render();
}

function resetDefaults() {
  setRecording(null);
  local.main = clone(defaultHotkeys);
  local.slots = defaultSettings().hotkeys;
  local.mainErrors = {};
  local.slotErrors = {};
  sw.message = { text: "Defaults restored. Save & Apply to keep them.", kind: "ok" };
  sw.render();
}

sw.panes.hotkeys = {
  render() {
    if (!local.main) initDrafts();
    return [
      h("div", { class: "metagent-sw-columns" }, renderMain(), renderSlots()),
    ];
  },
  actions() {
    const hasConflict = local.main && Object.keys(findConflicts(local.main)).length > 0;
    return [
      hasConflict && h("span", { class: "metagent-sw-error", text: "Resolve the conflicts first" }),
      h("button", { type: "button", id: "metagent-sw-hk-reset", class: "metagent-btn-freset", text: "Reset Defaults", onclick: resetDefaults }),
      h("button", { type: "button", id: "metagent-sw-hk-save", class: "metagent-btn-fapply", text: "Save & Apply", disabled: hasConflict || !isDirty(), onclick: save }),
    ];
  },
  isDirty,
  // After a backup import: drop drafts so the pane rebuilds them from the restored values
  discardAll() {
    setRecording(null);
    local.main = null;
    local.slots = null;
    local.mainErrors = {};
    local.slotErrors = {};
  },
  onEnter() {
    // Fresh drafts each time the tab is opened, like the old hotkey popup (once the saved values are loaded)
    if (sw.qf && (!local.main || !isDirty())) initDrafts();
  },
  onLeave() {
    setRecording(null);
  },
};
