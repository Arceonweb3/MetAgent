/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: Hotkeys pane
   Two groups, one recorder:
   - Main window (trading sites): metagent_hotkeys, conflicts are
     shown and block saving.
   - Strategies (Meteora): the 5 Quick Fill slots in
     metagent_quickfill, checked with qf.checkHotkey (needs Alt or
     Ctrl, avoids Meteora's own keys).
   The two groups never run on the same page, so they may share keys.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Pairs of main-window actions that use the same key combination. Returns { actionId: otherActionId }.
MetAgent.checkHotkeyConflicts = function(draftHotkeys) {
  const conflicts = {};
  const entries = Object.entries(draftHotkeys);
  for (let i = 0; i < entries.length; i++) {
    const [idA, hkA] = entries[i];
    for (let j = i + 1; j < entries.length; j++) {
      const [idB, hkB] = entries[j];
      const sameKey = (hkA.code && hkA.code === hkB.code) || (hkA.keyChar && hkA.keyChar === hkB.keyChar);
      if (sameKey && !!hkA.alt === !!hkB.alt && !!hkA.ctrl === !!hkB.ctrl && !!hkA.shift === !!hkB.shift) {
        conflicts[idA] = idB;
        conflicts[idB] = idA;
      }
    }
  }
  return conflicts;
};

(function() {
  const sw = MetAgent.settingsUi;
  if (!sw || sw.panes.hotkeys) return;
  const h = MetAgent.h;
  const { qf } = MetAgent;
  const MODIFIER = /^(Alt|Control|Shift|Meta|OS)(Left|Right)?$/;
  const clone = (v) => JSON.parse(JSON.stringify(v));

  const SLOT_USE = [
    "DLMM strategy 1 · Create strategy 1 · DAMM v2 Fill",
    "DLMM strategy 2 · Create strategy 2",
    "DLMM strategy 3 · Create strategy 3",
    "DLMM strategy 4",
    "DLMM strategy 5",
  ];

  const local = {
    main: null,       // draft of the main window hotkeys
    slots: null,      // draft of the 5 strategy hotkeys
    recording: null,  // { group: "main" | "slots", id }
    slotErrors: {},
  };

  const appState = () => MetAgent.state || {};
  const savedMain = () => appState().hotkeys || MetAgent.defaultHotkeys;

  function initDrafts() {
    local.main = clone(savedMain());
    local.slots = clone(sw.qf.hotkeys);
    local.slotErrors = {};
  }

  function isDirty() {
    if (!local.main || !sw.qf) return false;
    return JSON.stringify(local.main) !== JSON.stringify(savedMain()) || JSON.stringify(local.slots) !== JSON.stringify(sw.qf.hotkeys);
  }

  function setRecording(next) {
    local.recording = next;
    appState().isRecordingHotkey = next ? `${next.group}:${next.id}` : null;
  }

  function mainLabel(e, code) {
    let keyChar = e.key ? e.key.toUpperCase() : "";
    if (code.startsWith("Key")) keyChar = code.slice(3).toUpperCase();
    else if (code.startsWith("Digit")) keyChar = code.slice(5);
    else if (code.startsWith("Numpad")) keyChar = code.slice(6);
    const parts = [];
    if (e.altKey) parts.push("Alt");
    if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
    if (e.shiftKey) parts.push("Shift");
    parts.push(keyChar);
    return { keyChar, label: parts.join(" + ") };
  }

  // Capture phase on window, so the key never reaches the page or the global dispatcher while recording
  window.addEventListener("keydown", (e) => {
    const rec = local.recording;
    if (!rec || !appState().isSettingsOpen) return;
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
    const code = e.code || "";
    const alt = e.altKey;
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    if (rec.group === "main") {
      const { keyChar, label } = mainLabel(e, code);
      local.main[rec.id] = { ...local.main[rec.id], code, keyChar, alt, ctrl, shift, label };
    } else {
      const hk = { code, keyChar: "", alt, ctrl, shift, label: qf.hotkeyLabel({ code, alt, ctrl, shift }) };
      const others = local.slots.filter((_, i) => i !== rec.id);
      const error = qf.checkHotkey(hk, others);
      if (error) local.slotErrors[rec.id] = error;
      else {
        delete local.slotErrors[rec.id];
        local.slots[rec.id] = hk;
      }
    }
    setRecording(null);
    sw.render();
    focusRecorder(rec);
  }, true);

  function recorderId(rec) {
    return `metagent-sw-hk-${rec.group}-${rec.id}`;
  }

  function focusRecorder(rec) {
    document.getElementById(recorderId(rec))?.focus();
  }

  function kbd(label) {
    const parts = String(label || "").split(" + ");
    const out = [];
    parts.forEach((part, i) => {
      if (i) out.push(h("span", { class: "metagent-sw-kbd-plus", text: "+" }));
      out.push(h("span", { class: "metagent-kbd", text: part.trim() }));
    });
    return out;
  }

  function recorderButton(rec, label, name) {
    const isRec = local.recording?.group === rec.group && local.recording?.id === rec.id;
    return h("button", {
      type: "button",
      id: recorderId(rec),
      class: `metagent-hotkey-btn${isRec ? " is-recording" : ""}`,
      "aria-label": isRec ? `Recording ${name}. Press the new keys, or Escape to cancel.` : `Change ${name}, currently ${label}`,
      onclick: () => {
        setRecording(isRec ? null : rec);
        sw.render();
        focusRecorder(rec);
      },
    }, isRec ? h("span", { text: "Press keys…" }) : kbd(label));
  }

  function renderMain() {
    const conflicts = MetAgent.checkHotkeyConflicts(local.main);
    const rows = Object.keys(local.main).map((id) => {
      const hk = local.main[id];
      const partner = conflicts[id];
      return h("div", { class: `metagent-hotkey-row metagent-sw-hotkey-row${partner ? " has-conflict" : ""}` },
        h("div", { class: "metagent-hotkey-meta" },
          h("div", { class: "metagent-hotkey-title" },
            h("span", { text: hk.name }),
            partner && h("span", { class: "metagent-hotkey-conflict-msg", text: `Same as ${local.main[partner]?.name || "another action"}` }),
          ),
          h("div", { class: "metagent-hotkey-desc", text: hk.desc }),
        ),
        h("div", { class: "metagent-hotkey-action" }, recorderButton({ group: "main", id }, hk.label, hk.name)),
      );
    });
    return h("div", { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { class: "metagent-sw-card-title", text: "Main window" }),
      h("p", { class: "metagent-sw-hint", text: "Work on trading sites (DexScreener, GMGN, …) while you aren't typing in a field. Collapsing the main window works by hotkey only." }),
      h("div", { class: "metagent-hotkeys-list" }, rows),
    );
  }

  function renderSlots() {
    const rows = local.slots.map((hk, slot) => {
      const error = local.slotErrors[slot];
      return h("div", { class: `metagent-hotkey-row metagent-sw-hotkey-row${error ? " has-conflict" : ""}` },
        h("div", { class: "metagent-hotkey-meta" },
          h("div", { class: "metagent-hotkey-title" },
            h("span", { text: `Strategy hotkey ${slot + 1}` }),
            error && h("span", { class: "metagent-hotkey-conflict-msg", role: "alert", text: error }),
          ),
          h("div", { class: "metagent-hotkey-desc", text: SLOT_USE[slot] }),
        ),
        h("div", { class: "metagent-hotkey-action" }, recorderButton({ group: "slots", id: slot }, hk.label, `strategy hotkey ${slot + 1}`)),
      );
    });
    return h("div", { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { class: "metagent-sw-card-title", text: "Strategies on Meteora" }),
      h("p", { class: "metagent-sw-hint", text: "Each number is shared by every Meteora page. They also work while you type in Meteora's own fields, so they need Alt or Ctrl/Cmd." }),
      h("div", { class: "metagent-hotkeys-list" }, rows),
    );
  }

  async function save() {
    const conflicts = MetAgent.checkHotkeyConflicts(local.main);
    if (Object.keys(conflicts).length) return;
    setRecording(null);
    const slots = clone(local.slots);
    const result = await sw.saveQf((s) => ({ ...s, hotkeys: slots }));
    if (!result) return;
    const stored = await MetAgent.saveHotkeys(clone(local.main));
    MetAgent.updateHeaderTooltips();
    initDrafts();
    sw.message = stored
      ? { text: "Hotkeys saved.", kind: "ok" }
      : { text: "Main window hotkeys couldn't be saved. Try again.", kind: "error" };
    sw.render();
  }

  function resetDefaults() {
    setRecording(null);
    local.main = clone(MetAgent.defaultHotkeys);
    local.slots = qf.defaultSettings().hotkeys;
    local.slotErrors = {};
    sw.message = { text: "Defaults restored. Save & Apply to keep them.", kind: "ok" };
    sw.render();
  }

  sw.panes.hotkeys = {
    render() {
      if (!local.main) initDrafts();
      return [
        h("p", { class: "metagent-sw-intro", text: "Click a shortcut, then press the new key combination. Escape cancels." }),
        h("div", { class: "metagent-sw-columns" }, renderMain(), renderSlots()),
      ];
    },
    actions() {
      const hasConflict = local.main && Object.keys(MetAgent.checkHotkeyConflicts(local.main)).length > 0;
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
      local.slotErrors = {};
    },
    onEnter() {
      // Fresh drafts each time the tab is opened, like the old hotkey popup (once the saved values are loaded)
      if (sw.qf && (!local.main || !isDirty())) initDrafts();
    },
    onEscape() {
      if (!local.recording) return false;
      const back = local.recording;
      setRecording(null);
      sw.render();
      focusRecorder(back);
      return true;
    },
    onLeave() {
      setRecording(null);
    },
  };
})();
