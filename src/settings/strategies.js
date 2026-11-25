/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: strategy panes (Meteora + Delta)
   Parameterized pane factory driving all 5 strategy lists:
     Meteora: dlmm, createDlmm, createDamm (saved in metagent_quickfill)
     Delta:   ladder, createPool           (saved in metagent_quickfill_delta)
   All 5 share the single Quick Fill hotkey set (sw.qf.hotkeys).
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { MAX_STRATEGIES, validateStrategy, reconcileStrategy, strategyFields } from "../quickfill/validate.js";
import { addStrategy as qfAddStrategy, removeStrategy as qfRemoveStrategy } from "../quickfill/defaults.js";
import { settingsUi as sw } from "./window.js";
import { strategyFieldRenderers } from "./strategy-fields.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function strategyPane({
  kind,
  title,
  where,
  venueName,
  getSettings,
  saveSettings,
  validate,
  reconcile,
  fields,
  add,
  remove,
  max,
}) {
  const local = {
    slot: 0,
    drafts: [],      // per slot: edited copy, or null when unchanged
    errors: [],      // per slot: { field: message }
    openSelect: null,
    armedDelete: null,
  };

  const { fieldId, renderText, renderCheck, renderSelect } = strategyFieldRenderers({ kind, local, edit });

  const listOf = () => getSettings()?.[kind] || [];
  const saved = (slot) => listOf()[slot];
  const draftOf = (slot) => local.drafts[slot] || saved(slot);
  const isSlotDirty = (slot) => !!local.drafts[slot] && !same(local.drafts[slot], saved(slot));

  function edit(field, value) {
    const slot = local.slot;
    let draft = { ...draftOf(slot), [field]: value };
    draft = reconcile(kind, draft);
    local.drafts[slot] = draft;
    if (local.errors[slot]) delete local.errors[slot][field];
    refreshDirtyMarks();
  }

  function refreshDirtyMarks() {
    const dirty = isSlotDirty(local.slot);
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot} .metagent-sw-dirty`)?.toggleAttribute("hidden", !dirty);
    sw.refreshNavDirty();
    for (const id of [`metagent-sw-${kind}-save`, `metagent-sw-${kind}-discard`]) {
      const btn = $(id);
      if (btn) btn.disabled = !dirty;
    }
  }

  function selectSlot(slot) {
    local.slot = slot;
    local.openSelect = null;
    local.armedDelete = null;
    sw.message = null;
    sw.render();
  }

  async function addStrategy() {
    const result = await saveSettings((s) => add(s, kind));
    if (!result) return;
    const slot = result[kind].length - 1;
    local.drafts[slot] = null;
    local.errors[slot] = null;
    selectSlot(slot);
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${slot}`)?.focus();
  }

  function renderAddButton() {
    const count = listOf().length;
    return h("button", {
      type: "button",
      id: `metagent-sw-${kind}-add`,
      class: "metagent-sw-slot metagent-sw-slot-add",
      disabled: count >= max,
      onclick: addStrategy,
    },
      h("span", { class: "metagent-sw-slot-num", "aria-hidden": "true", text: "+" }),
      h("span", { class: "metagent-sw-slot-name", text: count >= max ? "Maximum reached" : "Add strategy" }),
      h("span", { class: "metagent-sw-hint", text: `${count} / ${max}` }),
    );
  }

  const slotName = (slot) => draftOf(slot).name || "Unnamed";
  const deleteId = (slot) => `metagent-sw-${kind}-delete-${slot}`;
  const deleteAria = (slot) => `${local.armedDelete === slot ? "Confirm deleting" : "Delete"} strategy ${slot + 1}`;
  const deleteTitle = (slot, only) => (only ? "Every page keeps at least one strategy"
    : local.armedDelete === slot ? "Click again to delete" : "Delete strategy");

  function armDelete(slot, armed) {
    if (!armed && local.armedDelete !== slot) return;
    local.armedDelete = armed ? slot : null;
    const button = $(deleteId(slot));
    if (!button) return;
    button.setAttribute("aria-label", deleteAria(slot));
    button.title = deleteTitle(slot, false);
    button.classList.toggle("metagent-sw-delete-armed", armed);
    if (armed) button.focus();
  }

  async function deleteStrategy(slot) {
    const name = slotName(slot);
    const items = listOf();
    const wasLast = slot === items.length - 1;
    local.armedDelete = null;
    const prevDrafts = [...local.drafts];
    const prevErrors = [...local.errors];
    const prevSlot = local.slot;
    const nextLength = Math.max(1, items.length - 1);
    local.drafts.splice(slot, 1);
    local.errors.splice(slot, 1);
    if (slot < local.slot) local.slot -= 1;
    local.slot = Math.min(local.slot, nextLength - 1);
    local.openSelect = null;

    const result = await saveSettings((s) => remove(s, kind, slot));
    if (!result) {
      local.drafts = prevDrafts;
      local.errors = prevErrors;
      local.slot = prevSlot;
      sw.render();
      return;
    }
    local.slot = Math.min(local.slot, result[kind].length - 1);
    sw.message = { text: `Deleted "${name}".${wasLast ? "" : " The strategies after it moved up one hotkey."}`, kind: "ok" };
    sw.render();
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot}`)?.focus();
  }

  function renderSlotList() {
    const items = listOf();
    const list = h("div", { class: "metagent-sw-slots", role: "list", "aria-label": `${title} strategies` });
    items.forEach((_, slot) => {
      const draft = draftOf(slot);
      const current = slot === local.slot;
      const only = items.length <= 1;
      list.append(h("div", {
        class: `metagent-sw-slot-row${current ? " active" : ""}`,
        role: "listitem",
      },
        h("button", {
          type: "button",
          id: `metagent-sw-${kind}-slot-${slot}`,
          class: "metagent-sw-slot",
          "aria-current": current ? "true" : null,
          onclick: () => selectSlot(slot),
        },
          h("span", { class: "metagent-sw-slot-num" },
            String(slot + 1),
            h("span", { class: "metagent-sw-dirty-dot metagent-sw-dirty", role: "img", "aria-label": "Unsaved changes", title: "Unsaved changes", hidden: !isSlotDirty(slot) }),
          ),
          h("span", { class: "metagent-sw-slot-text" },
            h("span", { class: "metagent-sw-slot-name", text: draft.name || "Unnamed" }),
            h("span", { class: "metagent-sw-slot-meta" },
              h("span", { class: "metagent-kbd", text: sw.qf.hotkeys[slot].label }),
            ),
          ),
        ),
        h("button", {
          type: "button",
          id: deleteId(slot),
          class: `metagent-btn-icon metagent-sw-row-delete${local.armedDelete === slot ? " metagent-sw-delete-armed" : ""}`,
          "aria-label": deleteAria(slot),
          title: deleteTitle(slot, only),
          disabled: only,
          onclick: () => (local.armedDelete === slot ? deleteStrategy(slot) : armDelete(slot, true)),
          onblur: () => armDelete(slot, false),
        }, icon("trash", { size: 16 })),
      ));
    });
    return list;
  }

  function renderForm() {
    const slot = local.slot;
    const draft = draftOf(slot);
    const errors = local.errors[slot] || {};
    const grid = h("div", { class: "metagent-sw-form-grid" });
    for (const field of fields(kind, draft)) {
      const error = errors[field.name];
      if (field.type === "text") grid.append(renderText(field, draft, error));
      else if (field.type === "select") grid.append(renderSelect(field, draft, error));
      else grid.append(renderCheck(field, draft));
    }
    return h("div", { class: "metagent-filter-card metagent-sw-card metagent-sw-form" },
      h("div", { class: "metagent-sw-form-head" },
        h("h3", { class: "metagent-sw-card-title", text: `Strategy ${slot + 1}` }),
      ),
      grid,
    );
  }

  async function save() {
    const slot = local.slot;
    const trimmed = {};
    for (const [field, value] of Object.entries(draftOf(slot))) trimmed[field] = typeof value === "string" ? value.trim() : value;
    const errors = validate(kind, trimmed);
    if (Object.keys(errors).length) {
      local.drafts[slot] = trimmed;
      local.errors[slot] = errors;
      local.openSelect = null;
      sw.message = { text: "Fix the marked fields, then save again.", kind: "error" };
      sw.render();
      sw.card.querySelector('.metagent-sw-pane [aria-invalid="true"]')?.focus();
      return;
    }
    const result = await saveSettings((s) => {
      const list = [...s[kind]];
      list[slot] = trimmed;
      return { ...s, [kind]: list };
    });
    if (!result) return;
    local.drafts[slot] = null;
    local.errors[slot] = null;
    sw.message = { text: `Saved "${trimmed.name}". Open ${venueName} tabs use it right away.`, kind: "ok" };
    sw.render();
  }

  function discard() {
    local.drafts[local.slot] = null;
    local.errors[local.slot] = null;
    local.openSelect = null;
    sw.message = null;
    sw.render();
  }

  return {
    render() {
      const items = listOf();
      if (local.slot >= items.length) local.slot = 0;
      local.drafts = local.drafts.map((d, i) => (d && !same(d, saved(i)) ? d : null));
      return [
        h("div", { class: "metagent-sw-split" },
          h("div", { class: "metagent-sw-slot-column" },
            h("p", { class: "metagent-sw-intro metagent-sw-intro-side", text: where }),
            renderSlotList(),
            renderAddButton(),
          ),
          renderForm(),
        ),
      ];
    },
    actions() {
      const dirty = isSlotDirty(local.slot);
      return [
        h("button", { type: "button", id: `metagent-sw-${kind}-discard`, class: "metagent-btn-freset", text: "Discard changes", disabled: !dirty, onclick: discard }),
        h("button", { type: "button", id: `metagent-sw-${kind}-save`, class: "metagent-btn-fapply", text: "Save strategy", disabled: !dirty, onclick: save }),
      ];
    },
    isDirty() {
      const items = listOf();
      return items.length > 0 && items.some((_, i) => isSlotDirty(i));
    },
    onEscape() {
      if (local.armedDelete !== null) {
        armDelete(local.armedDelete, false);
        return true;
      }
      if (!local.openSelect) return false;
      const id = fieldId(local.openSelect);
      local.openSelect = null;
      sw.render();
      $(id)?.focus();
      return true;
    },
    onLeave() {
      local.openSelect = null;
      local.armedDelete = null;
    },
    discardAll() {
      local.drafts = [];
      local.errors = [];
      local.openSelect = null;
      local.armedDelete = null;
    },
  };
}

const SHARED = {
  validate: validateStrategy,
  reconcile: reconcileStrategy,
  fields: strategyFields,
  add: qfAddStrategy,
  remove: qfRemoveStrategy,
};
const METEORA_STORE = { venueName: "Meteora", getSettings: () => sw.qf, saveSettings: (m) => sw.saveQf(m) };
const DELTA_STORE = { venueName: "Delta", getSettings: () => sw.qfDelta, saveSettings: (m) => sw.saveQfDelta(m) };

sw.panes.dlmm = strategyPane({ ...SHARED, ...METEORA_STORE, kind: "dlmm", title: "DLMM positions", where: "Meteora DLMM pool pages.", max: MAX_STRATEGIES.dlmm });
sw.panes.createDlmm = strategyPane({ ...SHARED, ...METEORA_STORE, kind: "createDlmm", title: "Create DLMM", where: "Meteora Create DLMM page (Standard Pool).", max: MAX_STRATEGIES.createDlmm });
sw.panes.createDamm = strategyPane({ ...SHARED, ...METEORA_STORE, kind: "createDamm", title: "Create DAMM v2", where: "Meteora Create DAMM v2 page (Standard Pool).", max: MAX_STRATEGIES.createDamm });
sw.panes.ladder = strategyPane({ ...SHARED, ...DELTA_STORE, kind: "ladder", title: "Ladder positions", where: "Delta Liquidity ladder builder pages.", max: MAX_STRATEGIES.ladder });
sw.panes.createPool = strategyPane({ ...SHARED, ...DELTA_STORE, kind: "createPool", title: "Create Pool", where: "Delta Liquidity Create Pool modal.", max: MAX_STRATEGIES.createPool });
