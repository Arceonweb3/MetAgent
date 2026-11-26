/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: strategy panes
   DLMM positions, Create DLMM, Create DAMM v2: a slot list that
   starts with one strategy, grows with the add button up to
   MAX_STRATEGIES and shrinks with delete (never below one), and
   one form per slot. Each slot keeps its draft until it is saved
   or discarded, also while the window is closed.
   Fields and their conditions come from strategyFields; the
   controls for them are in strategy-fields.js.
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { MAX_STRATEGIES, validateStrategy, reconcileStrategy, strategyFields } from "../quickfill/validate.js";
import { addStrategy as qfAddStrategy, removeStrategy as qfRemoveStrategy } from "../quickfill/defaults.js";
import { settingsUi as sw } from "./window.js";
import { strategyFieldRenderers } from "./strategy-fields.js";

const PAGES = {
  dlmm: {
    title: "DLMM positions",
    where: "Meteora DLMM pool pages.",
  },
  createDlmm: {
    title: "Create DLMM",
    where: "Meteora Create DLMM page (Standard Pool).",
  },
  createDamm: {
    title: "Create DAMM v2",
    where: "Meteora Create DAMM v2 page (Standard Pool).",
  },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function strategyPane(kind) {
  const page = PAGES[kind];
  /** @type {{ slot: number, drafts: any[], errors: any[], openSelect: string | null, armedDelete: number | null }} */
  const local = {
    slot: 0,
    drafts: [],      // per slot: edited copy, or null when unchanged
    errors: [],      // per slot: { field: message }
    openSelect: null,
    armedDelete: null, // slot whose trash button was clicked once (the next click deletes)
  };

  const { fieldId, renderText, renderCheck, renderSelect } = strategyFieldRenderers({ kind, local, edit });

  const saved = (slot) => sw.qf[kind][slot];
  const draftOf = (slot) => local.drafts[slot] || saved(slot);
  const isSlotDirty = (slot) => !!local.drafts[slot] && !same(local.drafts[slot], saved(slot));

  function edit(field, value) {
    const slot = local.slot;
    let draft = { ...draftOf(slot), [field]: value };
    draft = reconcileStrategy(kind, draft);
    local.drafts[slot] = draft;
    if (local.errors[slot]) delete local.errors[slot][field];
    refreshDirtyMarks();
  }

  // Updates the unsaved dots without rebuilding the form (keeps typing smooth)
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

  // Saved right away, unlike edits: drafts are kept per slot and need a saved strategy to compare with
  async function addStrategy() {
    const result = await sw.saveQf((s) => qfAddStrategy(s, kind));
    if (!result) return;
    const slot = result[kind].length - 1;
    local.drafts[slot] = null;
    local.errors[slot] = null;
    selectSlot(slot);
    // The add button may have just become disabled, which would drop keyboard focus
    sw.root.querySelector(`#metagent-sw-${kind}-slot-${slot}`)?.focus();
  }

  function renderAddButton() {
    const count = sw.qf[kind].length;
    const max = MAX_STRATEGIES[kind];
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

  // Trash button per row: the first click arms it (it turns red), the second deletes;
  // clicking elsewhere, tabbing away or Escape disarms it
  const deleteId = (slot) => `metagent-sw-${kind}-delete-${slot}`;
  const deleteAria = (slot) => `${local.armedDelete === slot ? "Confirm deleting" : "Delete"} strategy ${slot + 1}`;
  const deleteTitle = (slot, only) => (only ? "Every page keeps at least one strategy"
    : local.armedDelete === slot ? "Click again to delete" : "Delete strategy");

  // Updates the button in place: a full render on blur would swap out whatever was just clicked
  function armDelete(slot, armed) {
    if (!armed && local.armedDelete !== slot) return;
    local.armedDelete = armed ? slot : null;
    const button = $(deleteId(slot));
    if (!button) return;
    button.setAttribute("aria-label", deleteAria(slot));
    button.title = deleteTitle(slot, false);
    button.classList.toggle("metagent-sw-delete-armed", armed);
    if (armed) button.focus(); // Some browsers don't focus a clicked button, and blur is what cancels
  }

  async function deleteStrategy(slot) {
    const name = slotName(slot);
    const wasLast = slot === sw.qf[kind].length - 1;
    local.armedDelete = null;
    // Shift drafts/selection before saving so a storage.onChanged re-render during saveQf sees aligned slots
    const prevDrafts = [...local.drafts];
    const prevErrors = [...local.errors];
    const prevSlot = local.slot;
    const nextLength = Math.max(1, sw.qf[kind].length - 1);
    local.drafts.splice(slot, 1);
    local.errors.splice(slot, 1);
    if (slot < local.slot) local.slot -= 1;
    local.slot = Math.min(local.slot, nextLength - 1);
    local.openSelect = null;

    const result = await sw.saveQf((s) => qfRemoveStrategy(s, kind, slot));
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
    const list = h("div", { class: "metagent-sw-slots", role: "list", "aria-label": `${page.title} strategies` });
    sw.qf[kind].forEach((_, slot) => {
      const draft = draftOf(slot);
      const current = slot === local.slot;
      const only = sw.qf[kind].length <= 1;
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
          // The unsaved marker is a dot on the number's corner, so the row never grows
          h("span", { class: "metagent-sw-slot-num" },
            String(slot + 1),
            h("span", { class: "metagent-sw-dirty-dot metagent-sw-dirty", role: "img", "aria-label": "Unsaved changes", title: "Unsaved changes", hidden: !isSlotDirty(slot) }),
          ),
          h("span", { class: "metagent-sw-slot-text" },
            h("span", { class: "metagent-sw-slot-name", text: draft.name || "Unnamed" }),
            // Hotkey on a line under the name, so the narrow list keeps the name's width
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
    for (const field of strategyFields(kind, draft)) {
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
    const errors = validateStrategy(kind, trimmed);
    if (Object.keys(errors).length) {
      local.drafts[slot] = trimmed;
      local.errors[slot] = errors;
      local.openSelect = null;
      sw.message = { text: "Fix the marked fields, then save again.", kind: "error" };
      sw.render();
      sw.card.querySelector('.metagent-sw-pane [aria-invalid="true"]')?.focus();
      return;
    }
    const result = await sw.saveQf((s) => {
      const list = [...s[kind]];
      list[slot] = trimmed;
      return { ...s, [kind]: list };
    });
    if (!result) return;
    local.drafts[slot] = null;
    local.errors[slot] = null;
    sw.message = { text: `Saved "${trimmed.name}". Open Meteora tabs use it right away.`, kind: "ok" };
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
      if (local.slot >= sw.qf[kind].length) local.slot = 0;
      // A draft equal to the saved value (also after another tab saved the same) isn't a change
      local.drafts = local.drafts.map((d, i) => (d && !same(d, saved(i)) ? d : null));
      // The intro heads the slot list, so the form starts at the top of the pane
      return [
        h("div", { class: "metagent-sw-split" },
          h("div", { class: "metagent-sw-slot-column" },
            h("p", { class: "metagent-sw-intro metagent-sw-intro-side", text: page.where }),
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
      return !!sw.qf && sw.qf[kind].some((_, i) => isSlotDirty(i));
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

sw.panes.dlmm = strategyPane("dlmm");
sw.panes.createDlmm = strategyPane("createDlmm");
sw.panes.createDamm = strategyPane("createDamm");
