import { deepEqual } from "../shared/protocol.js";
import { fromStored } from "../shared/hotkey.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { state } from "../state.js";
import { MAX_STRATEGIES, validateStrategy, reconcileStrategy, strategyFields, checkHotkey, hotkeyNote } from "../quickfill/validate.js";
import { addStrategy as qfAddStrategy, removeStrategy as qfRemoveStrategy } from "../quickfill/defaults.js";
import { settingsUi as sw, settingsGroup } from "./window.js";
import { strategyFieldRenderers } from "./strategy-fields.js";
import { renderHotkeyButton, toggleHotkeyRecorder, stopHotkeyRecorder } from "./hotkeys.js";

const PAGES = {
  dlmm: { title: "DLMM positions", where: "Meteora DLMM pool pages." },
  createDlmm: { title: "Create DLMM", where: "Meteora Create DLMM page (Standard Pool)." },
  dlmmPro: { title: "DLMM Pro positions", where: "Meteora DLMM Pro pool pages. Meteora limits these to whitelisted wallets for now." },
  createDlmmPro: { title: "Create DLMM Pro", where: "Meteora Create DLMM Pro page (Standard Pool). Meteora limits it to whitelisted wallets for now." },
  createDamm: { title: "Create DAMM v2", where: "Meteora Create DAMM v2 page (Standard Pool)." },
};
const GROUPS = {
  dlmm: [["Strategy", ["name"]], ["Amount", ["solAmount", "tokenPct"]], ["Range", ["shape", "rangeDown", "rangeUp"]], ["Behaviour", ["autoStart"]]],
  createDlmm: [["Strategy", ["name"]], ["Tokens", ["quote", "priceOffset"]], ["Fees", ["baseFee", "binStep", "feeMode", "liquidityMining"]]],
  dlmmPro: [["Strategy", ["name"]], ["Amount", ["solAmount", "tokenPct"]], ["Range", ["shape", "customShape", "rangeDown", "rangeUp"]]],
  createDlmmPro: [["Strategy", ["name"]], ["Tokens", ["quote", "priceOffset"]], ["Fees", ["feeMode", "schedulerType", "initialFee", "baseFee", "tickSpacing", "collection", "dynamicFee", "liquidityMining"]]],
  createDamm: [["Strategy", ["name"]], ["Tokens", ["quote", "basePct"]], ["Fees", ["collection", "compoundPct", "feeMode", "schedulerType", "initialFee", "feeTier", "dynamicFee"]]],
};

function strategyPane(kind) {
  const page = PAGES[kind];
  /** @type {{ slot: number, drafts: any[], errors: any[], openSelect: string | null, armedDelete: number | null }} */
  const local = { slot: 0, drafts: [], errors: [], openSelect: null, armedDelete: null };
  const { fieldId, renderText, renderCheck, renderSelect, renderSegmented } = strategyFieldRenderers({ kind, local, edit });

  const isActive = () => state.isSettingsOpen && sw.tab === kind;
  const saved = (slot) => sw.qf[kind][slot];
  const draftOf = (slot) => local.drafts[slot] || saved(slot);
  const isSlotDirty = (slot) => !!local.drafts[slot] && !deepEqual(local.drafts[slot], saved(slot));
  const slotName = (slot) => draftOf(slot).name || "Unnamed";

  function edit(field, value) {
    const slot = local.slot;
    local.drafts[slot] = reconcileStrategy(kind, { ...draftOf(slot), [field]: value });
    if (local.errors[slot]) delete local.errors[slot][field];
    const dirty = isSlotDirty(slot);
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${slot} .metagent-sw-dirty`)?.toggleAttribute("hidden", !dirty);
    sw.refreshNavDirty();
    for (const id of [`metagent-sw-${kind}-save`, `metagent-sw-${kind}-discard`]) { const b = $(id); if (b) b.disabled = !dirty; }
  }

  function selectSlot(slot) {
    stopHotkeyRecorder();
    local.slot = slot;
    local.openSelect = local.armedDelete = sw.message = null;
    sw.render();
  }

  async function addStrategy() {
    stopHotkeyRecorder();
    const result = await sw.saveQf((s) => qfAddStrategy(s, kind));
    if (!result) return;
    const slot = result[kind].length - 1;
    local.drafts[slot] = local.errors[slot] = null;
    if (!isActive()) return;
    selectSlot(slot);
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${slot}`)?.focus();
  }

  const deleteId = (slot) => `metagent-sw-${kind}-delete-${slot}`;
  const deleteAria = (slot) => `${local.armedDelete === slot ? "Confirm deleting" : "Delete"} strategy ${slot + 1}`;
  const deleteText = (slot) => (local.armedDelete === slot ? "Click again to delete" : "Delete strategy");

  function armDelete(slot, armed) {
    if (!armed && local.armedDelete !== slot) return;
    local.armedDelete = armed ? slot : null;
    const button = $(deleteId(slot));
    if (!button) return;
    button.setAttribute("aria-label", deleteAria(slot));
    button.textContent = deleteText(slot);
    button.classList.toggle("metagent-sw-delete-armed", armed);
    if (armed) button.focus();
  }

  async function deleteStrategy(slot) {
    stopHotkeyRecorder();
    const name = slotName(slot);
    local.armedDelete = local.openSelect = null;
    const prevDrafts = [...local.drafts], prevErrors = [...local.errors], prevSlot = local.slot;
    const nextLength = Math.max(1, sw.qf[kind].length - 1);
    local.drafts.splice(slot, 1);
    local.errors.splice(slot, 1);
    if (slot < local.slot) local.slot -= 1;
    local.slot = Math.min(local.slot, nextLength - 1);

    const result = await sw.saveQf((s) => qfRemoveStrategy(s, kind, slot));
    if (!result) {
      local.drafts = prevDrafts;
      local.errors = prevErrors;
      local.slot = prevSlot;
      if (isActive()) sw.render();
      return;
    }
    local.slot = Math.min(local.slot, result[kind].length - 1);
    if (!isActive()) return;
    sw.message = { text: `Deleted "${name}".`, kind: "ok" };
    sw.render();
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot}`)?.focus();
  }

  function renderSlotBar() {
    const count = sw.qf[kind].length, max = MAX_STRATEGIES[kind];
    return h("div", { class: "metagent-sw-slotbar" },
      h("span", { class: "metagent-sw-slotbar-label", "aria-hidden": "true", text: "Strategy" }),
      h("div", { class: "metagent-sw-slots", role: "group", "aria-label": `${page.title} strategies` },
        sw.qf[kind].map((_, slot) => h("button", {
          type: "button", id: `metagent-sw-${kind}-slot-${slot}`, class: `metagent-sw-slot${slot === local.slot ? " active" : ""}`,
          "aria-current": slot === local.slot ? "true" : null, "aria-label": `Strategy ${slot + 1}: ${slotName(slot)}`, onclick: () => selectSlot(slot),
        }, String(slot + 1), h("span", { class: "metagent-sw-dirty-dot metagent-sw-dirty", role: "img", "aria-label": "Unsaved changes", title: "Unsaved changes", hidden: !isSlotDirty(slot) }))),
        h("button", {
          type: "button", id: `metagent-sw-${kind}-add`, class: "metagent-sw-slot metagent-sw-slot-add",
          "aria-label": "Add strategy", title: count >= max ? "Maximum reached" : "Add strategy", disabled: count >= max, onclick: addStrategy, text: "+",
        })),
      h("span", { class: "metagent-sw-hint metagent-sw-slot-count", text: `${count} / ${max}` }));
  }

  function renderField(field, draft, errors) {
    const error = errors[field.name];
    if (field.type === "text") return renderText(field, draft, error);
    if (field.type === "select") return field.segmented ? renderSegmented(field, draft, error) : renderSelect(field, draft, error);
    return renderCheck(field, draft);
  }

  function renderForm() {
    const slot = local.slot, draft = draftOf(slot), errors = local.errors[slot] || {};
    const fields = strategyFields(kind, draft), groups = GROUPS[kind], placed = new Set(groups.flatMap(([, n]) => n));
    const hk = draft.hotkey, note = hk ? hotkeyNote(hk) : null, only = sw.qf[kind].length <= 1;
    const hkId = `metagent-sw-${kind}-hotkey`, hkToken = `${kind}:${slot}`, hkErr = errors.hotkey;
    return h("div", { class: "metagent-sw-form" },
      groups.map(([title, names], i) => settingsGroup(title, {},
        ...fields.filter((f) => names.includes(f.name) || (i === groups.length - 1 && !placed.has(f.name))).map((f) => renderField(f, draft, errors)),
        i === 0 && h("div", { class: `metagent-sw-field metagent-sw-field-hotkey${hkErr ? " has-conflict" : ""}` },
          h("span", { id: `${hkId}-label`, class: "metagent-sw-label", text: "Hotkey" }),
          renderHotkeyButton({
            id: hkId, token: hkToken, label: hk?.label || "None", name: `${slotName(slot)} hotkey`,
            warning: note && { badge: "Off while typing", text: note },
            onToggle: () => toggleHotkeyRecorder(hkToken, {
              id: hkId,
              onCapture(pressed) {
                const nextHk = fromStored(pressed);
                const others = sw.qf[kind].map((_, idx) => (idx === slot ? null : draftOf(idx)?.hotkey)).filter(Boolean);
                const err = nextHk ? checkHotkey(nextHk, others) : "Press a key";
                if (err) local.errors[slot] = { ...(local.errors[slot] || {}), hotkey: err };
                else { if (local.errors[slot]) delete local.errors[slot].hotkey; edit("hotkey", nextHk); }
                sw.render();
              },
            }),
          }),
          hkErr && h("p", { id: `${hkId}-error`, class: "metagent-sw-error", role: "alert", text: hkErr })))),
      h("button", {
        type: "button", id: deleteId(slot), class: `metagent-sw-delete-btn${local.armedDelete === slot ? " metagent-sw-delete-armed" : ""}`,
        "aria-label": deleteAria(slot), title: only ? "Every page keeps at least one strategy" : null, disabled: only,
        onclick: () => (local.armedDelete === slot ? deleteStrategy(slot) : armDelete(slot, true)),
        onblur: () => armDelete(slot, false), text: deleteText(slot),
      }));
  }

  async function save() {
    stopHotkeyRecorder();
    const slot = local.slot, trimmed = {};
    for (const [f, v] of Object.entries(draftOf(slot))) trimmed[f] = typeof v === "string" ? v.trim() : v;
    const errors = validateStrategy(kind, trimmed);
    const others = sw.qf[kind].map((_, idx) => (idx === slot ? null : saved(idx)?.hotkey)).filter(Boolean);
    const hkErr = trimmed.hotkey ? checkHotkey(trimmed.hotkey, others) : "Press a key";
    if (hkErr) errors.hotkey = hkErr;
    if (Object.keys(errors).length) {
      local.drafts[slot] = trimmed;
      local.errors[slot] = errors;
      local.openSelect = null;
      sw.message = { text: "Fix the marked fields, then save again.", kind: "error" };
      sw.render();
      sw.card.querySelector('.metagent-sw-pane [aria-invalid="true"], .metagent-sw-field-hotkey.has-conflict .metagent-hotkey-btn')?.focus();
      return;
    }
    const result = await sw.saveQf((s) => { const list = [...s[kind]]; list[slot] = trimmed; return { ...s, [kind]: list }; });
    if (!result) return;
    local.drafts[slot] = local.errors[slot] = null;
    if (!isActive()) return;
    sw.message = { text: `Saved "${trimmed.name}". Open Meteora tabs use it right away.`, kind: "ok" };
    sw.render();
  }

  return {
    render() {
      const len = sw.qf[kind].length;
      if (local.slot >= len) local.slot = 0;
      if (local.drafts.length > len) local.drafts.length = len;
      if (local.errors.length > len) local.errors.length = len;
      local.drafts = local.drafts.map((d, i) => (d && !deepEqual(d, saved(i)) ? d : null));
      return [renderSlotBar(), h("p", { class: "metagent-sw-intro", text: page.where }), renderForm()];
    },
    actions() {
      const dirty = isSlotDirty(local.slot);
      return [
        h("button", { type: "button", id: `metagent-sw-${kind}-discard`, class: "metagent-btn-freset", text: "Discard changes", disabled: !dirty, onclick: () => { stopHotkeyRecorder(); local.drafts[local.slot] = local.errors[local.slot] = local.openSelect = sw.message = null; sw.render(); } }),
        h("button", { type: "button", id: `metagent-sw-${kind}-save`, class: "metagent-btn-fapply", text: "Save strategy", disabled: !dirty, onclick: save }),
      ];
    },
    isDirty: () => !!sw.qf && sw.qf[kind].some((_, i) => isSlotDirty(i)),
    onEscape() {
      if (local.armedDelete !== null) { armDelete(local.armedDelete, false); return true; }
      if (!local.openSelect) return false;
      const id = fieldId(local.openSelect);
      local.openSelect = null;
      sw.render();
      $(id)?.focus();
      return true;
    },
    onLeave() { stopHotkeyRecorder(); local.openSelect = local.armedDelete = null; },
  };
}

for (const kind of Object.keys(PAGES)) sw.panes[kind] = strategyPane(kind);
