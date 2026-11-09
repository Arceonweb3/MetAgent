/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: strategy panes
   DLMM positions, Create DLMM, Create DAMM v2: a slot list that
   starts with one strategy, grows with the add button up to
   qf.MAX_STRATEGIES and shrinks with delete (never below one), and
   one form per slot. Each slot keeps its draft
   until it is saved or discarded, also while the window is closed.
   DAMM v2 positions: balance %, auto-fill and the risk checkbox.
   Fields and their conditions come from qf.strategyFields.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const sw = MetAgent.settingsUi;
  if (!sw || sw.panes.dlmm) return;
  const h = MetAgent.h;

  // A labelled on/off switch, optionally with a description under the label (warn: amber description)
  function switchRow({ id, label, description, warn, checked, onChange }) {
    const text = h("span", { class: "metagent-sw-label metagent-sw-label-inline", text: label });
    return h("div", { class: "metagent-sw-field metagent-sw-field-check" },
      h("label", { class: "metagent-sw-switch-row", for: id },
        description
          ? h("span", { class: "metagent-sw-switch-text" },
            text,
            h("span", { class: warn ? "metagent-sw-hint metagent-sw-warn" : "metagent-sw-hint", text: description }),
          )
          : text,
        h("span", { class: "metagent-switch" },
          h("input", { id, type: "checkbox", class: "metagent-switch-input", role: "switch", checked, onchange: (e) => onChange(e.target.checked) }),
          h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" })),
        ),
      ),
    );
  }
  const { qf } = MetAgent;

  const PAGES = {
    dlmm: {
      title: "DLMM positions",
      where: "Used on Meteora DLMM pool pages (meteora.ag/dlmm/…). Strategy n runs with strategy hotkey n.",
    },
    createDlmm: {
      title: "Create DLMM",
      where: "Used on Meteora's Create DLMM page (Standard Pool). Strategy n runs with strategy hotkey n.",
    },
    createDamm: {
      title: "Create DAMM v2",
      where: "Used on Meteora's Create DAMM v2 page (Standard Pool). Strategy n runs with strategy hotkey n.",
    },
  };

  const SELECT_EDGE_GAP = 8; // Space kept between an open list and the pane's edge, in px
  const SELECT_MIN_HEIGHT = 80; // An open list never shrinks below this, in px

  const percentLabel = (v) => `${v}%`;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function strategyPane(kind) {
    const page = PAGES[kind];
    const local = {
      slot: 0,
      drafts: [],      // per slot: edited copy, or null when unchanged
      errors: [],      // per slot: { field: message }
      openSelect: null,
      confirmDelete: false,
    };

    const saved = (slot) => sw.qf[kind][slot];
    const draftOf = (slot) => local.drafts[slot] || saved(slot);
    const isSlotDirty = (slot) => !!local.drafts[slot] && !same(local.drafts[slot], saved(slot));

    function edit(field, value, { rerender } = {}) {
      const slot = local.slot;
      let draft = { ...draftOf(slot), [field]: value };
      draft = qf.reconcileStrategy(kind, draft);
      local.drafts[slot] = draft;
      if (local.errors[slot]) delete local.errors[slot][field];
      if (rerender) sw.render();
      else refreshDirtyMarks();
    }

    // Updates the unsaved dots without rebuilding the form (keeps typing smooth)
    function refreshDirtyMarks() {
      const dirty = isSlotDirty(local.slot);
      sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot} .metagent-sw-dirty-dot`)?.toggleAttribute("hidden", !dirty);
      sw.root.querySelector(`#metagent-sw-tab-${kind} .metagent-sw-dirty-dot`)?.remove();
      if (pane.isDirty()) {
        sw.root.querySelector(`#metagent-sw-tab-${kind} .metagent-sw-tab-label`)
          ?.append(h("span", { class: "metagent-sw-dirty-dot", "aria-label": "Unsaved changes" }));
      }
      for (const id of [`metagent-sw-${kind}-save`, `metagent-sw-${kind}-discard`]) {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = !dirty;
      }
    }

    function selectSlot(slot) {
      local.slot = slot;
      local.openSelect = null;
      local.confirmDelete = false;
      sw.message = null;
      sw.render();
    }

    // Saved right away, unlike edits: drafts are kept per slot and need a saved strategy to compare with
    async function addStrategy() {
      const result = await sw.saveQf((s) => qf.addStrategy(s, kind));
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
      const max = qf.MAX_STRATEGIES[kind];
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

    const deleteLabel = () => (local.confirmDelete ? "Confirm delete" : "Delete");
    const deleteAria = () => `${local.confirmDelete ? "Confirm deleting" : "Delete"} strategy ${local.slot + 1}`;

    // Updates the button in place: a full render on blur would swap out whatever was just clicked
    function armDelete(armed) {
      local.confirmDelete = armed;
      const button = sw.root.querySelector(`#metagent-sw-${kind}-delete`);
      if (!button) return;
      button.textContent = deleteLabel();
      button.setAttribute("aria-label", deleteAria());
      button.classList.toggle("metagent-sw-delete-armed", armed);
      if (armed) button.focus(); // Some browsers don't focus a clicked button, and blur is what cancels
    }

    async function deleteStrategy() {
      const slot = local.slot;
      const name = slotName(slot);
      const wasLast = slot === sw.qf[kind].length - 1;
      const result = await sw.saveQf((s) => qf.removeStrategy(s, kind, slot));
      if (!result) return;
      local.drafts.splice(slot, 1);
      local.errors.splice(slot, 1);
      local.slot = Math.min(slot, result[kind].length - 1);
      local.confirmDelete = false;
      local.openSelect = null;
      sw.message = { text: `Deleted "${name}".${wasLast ? "" : " The strategies after it moved up one hotkey."}`, kind: "ok" };
      sw.render();
      sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot}`)?.focus();
    }

    function renderSlotList() {
      const list = h("div", { class: "metagent-sw-slots", role: "list", "aria-label": `${page.title} strategies` });
      sw.qf[kind].forEach((_, slot) => {
        const draft = draftOf(slot);
        const current = slot === local.slot;
        list.append(h("div", { role: "listitem" },
          h("button", {
            type: "button",
            id: `metagent-sw-${kind}-slot-${slot}`,
            class: `metagent-sw-slot${current ? " active" : ""}`,
            "aria-current": current ? "true" : null,
            onclick: () => selectSlot(slot),
          },
            h("span", { class: "metagent-sw-slot-num", text: String(slot + 1) }),
            h("span", { class: "metagent-sw-slot-name", text: draft.name || "Unnamed" }),
            h("span", { class: "metagent-sw-dirty-dot", hidden: !isSlotDirty(slot), "aria-label": "Unsaved changes" }),
            h("span", { class: "metagent-kbd", text: sw.qf.hotkeys[slot].label }),
          ),
        ));
      });
      return list;
    }

    function fieldId(name) {
      return `metagent-sw-${kind}-${name}`;
    }

    function renderText(field, draft, error) {
      const id = fieldId(field.name);
      const describedBy = [field.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || null;
      return h("div", { class: "metagent-sw-field" },
        h("label", { class: "metagent-sw-label", for: id, text: field.label }),
        h("input", {
          id,
          class: "metagent-sw-input",
          type: "text",
          inputmode: field.name === "name" ? "text" : "decimal",
          autocomplete: "off",
          spellcheck: "false",
          maxlength: field.name === "name" ? "24" : "16",
          value: draft[field.name],
          "aria-invalid": error ? "true" : null,
          "aria-describedby": describedBy,
          oninput: (e) => {
            edit(field.name, e.target.value);
            if (field.name === "name") {
              const label = sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot} .metagent-sw-slot-name`);
              if (label) label.textContent = e.target.value || "Unnamed";
            }
          },
        }),
        field.hint && h("p", { id: `${id}-hint`, class: "metagent-sw-hint", text: field.hint }),
        error && h("p", { id: `${id}-error`, class: "metagent-sw-error", text: error }),
      );
    }

    function renderCheck(field, draft) {
      return switchRow({
        id: fieldId(field.name),
        label: field.label,
        checked: !!draft[field.name],
        onChange: (checked) => edit(field.name, checked),
      });
    }

    // The open list floats over the form. The scrolling pane would clip it, so it opens upward when
    // there's more room there, and shrinks when it fits neither way.
    function placeSelectList(trigger) {
      const list = trigger?.parentElement.querySelector(".metagent-sw-select-list");
      const pane = trigger?.closest(".metagent-sw-pane");
      if (!list || !pane) return;
      const paneBox = pane.getBoundingClientRect();
      const triggerBox = trigger.getBoundingClientRect();
      const below = paneBox.bottom - triggerBox.bottom - SELECT_EDGE_GAP;
      const above = triggerBox.top - paneBox.top - SELECT_EDGE_GAP;
      const opensUp = list.offsetHeight > below && above > below;
      const room = opensUp ? above : below;
      list.classList.toggle("metagent-sw-select-list-up", opensUp);
      if (list.offsetHeight > room) list.style.maxHeight = `${Math.max(SELECT_MIN_HEIGHT, room)}px`;
    }

    // Numbers only the rows in view, starting beside the trigger, so a long list scrolled to its
    // selected value doesn't wait on rows nobody can see. CSS turns the number into a delay.
    function staggerSelectRows(trigger) {
      const list = trigger?.parentElement.querySelector(".metagent-sw-select-list");
      if (!list) return;
      const box = list.getBoundingClientRect();
      const inView = [...list.children].filter((row) => {
        const rowBox = row.getBoundingClientRect();
        return rowBox.bottom > box.top && rowBox.top < box.bottom;
      });
      if (list.classList.contains("metagent-sw-select-list-up")) inView.reverse();
      inView.forEach((row, i) => row.style.setProperty("--metagent-select-row", i));
    }

    // Custom dropdown in the extension's look. Fixed options only, so there's no free text to validate.
    function renderSelect(field, draft, error) {
      const id = fieldId(field.name);
      const show = field.percent ? percentLabel : (v) => v;
      const isOpen = local.openSelect === field.name;
      const current = draft[field.name];

      const close = (focusTrigger) => {
        local.openSelect = null;
        sw.render();
        if (focusTrigger) document.getElementById(id)?.focus();
      };
      const choose = (value) => {
        edit(field.name, value);
        close(true);
      };

      const list = isOpen && h("ul", { class: "metagent-sw-select-list", role: "listbox", "aria-labelledby": `${id}-label` },
        field.options.map((value) => h("li", {
          class: "metagent-sw-select-option",
          role: "option",
          tabindex: "0",
          "aria-selected": value === current ? "true" : "false",
          text: show(value),
          onclick: () => choose(value),
          onkeydown: (e) => {
            const moves = { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" };
            if (moves[e.key]) {
              e.preventDefault();
              e.currentTarget[moves[e.key]]?.focus();
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(value);
            }
          },
        })),
      );

      return h("div", { class: "metagent-sw-field" },
        h("span", { id: `${id}-label`, class: "metagent-sw-label", text: field.label }),
        h("div", { class: "metagent-sw-select" },
          h("button", {
            id,
            type: "button",
            class: "metagent-sw-select-trigger",
            "aria-haspopup": "listbox",
            "aria-expanded": isOpen ? "true" : "false",
            "aria-labelledby": `${id}-label ${id}`,
            "aria-invalid": error ? "true" : null,
            disabled: field.options.length === 0,
            onclick: () => {
              local.openSelect = isOpen ? null : field.name;
              sw.render();
              const trigger = document.getElementById(id);
              placeSelectList(trigger); // Before focus, which would scroll the pane to a list still placed below
              const selected = trigger?.parentElement.querySelector('[aria-selected="true"]') || trigger?.parentElement.querySelector('[role="option"]');
              (selected || trigger)?.focus();
              staggerSelectRows(trigger); // After focus, which scrolls the selected row into view
            },
          },
            h("span", { text: current ? show(current) : "Select" }),
            h("span", { class: "metagent-sw-select-arrow", "aria-hidden": "true", text: isOpen ? "▲" : "▼" }),
          ),
          list,
        ),
        error && h("p", { class: "metagent-sw-error", text: error }),
      );
    }

    function renderForm() {
      const slot = local.slot;
      const draft = draftOf(slot);
      const errors = local.errors[slot] || {};
      const grid = h("div", { class: "metagent-sw-form-grid" });
      for (const field of qf.strategyFields(kind, draft)) {
        const error = errors[field.name];
        if (field.type === "text") grid.append(renderText(field, draft, error));
        else if (field.type === "select") grid.append(renderSelect(field, draft, error));
        else grid.append(renderCheck(field, draft));
      }
      return h("div", { class: "metagent-filter-card metagent-sw-card metagent-sw-form" },
        h("div", { class: "metagent-sw-form-head" },
          h("h3", { class: "metagent-sw-card-title", text: `Strategy ${slot + 1}` }),
          h("div", { class: "metagent-sw-form-tools" },
            h("span", { class: "metagent-sw-hint" }, "Hotkey ", h("span", { class: "metagent-kbd", text: sw.qf.hotkeys[slot].label })),
            h("button", {
              type: "button",
              id: `metagent-sw-${kind}-delete`,
              class: `metagent-btn-freset metagent-sw-delete${local.confirmDelete ? " metagent-sw-delete-armed" : ""}`,
              text: deleteLabel(),
              "aria-label": deleteAria(),
              title: sw.qf[kind].length <= 1 ? "Every page keeps at least one strategy" : null,
              disabled: sw.qf[kind].length <= 1,
              onclick: () => (local.confirmDelete ? deleteStrategy() : armDelete(true)),
              onblur: () => armDelete(false),
            }),
          ),
        ),
        grid,
      );
    }

    async function save() {
      const slot = local.slot;
      const trimmed = {};
      for (const [field, value] of Object.entries(draftOf(slot))) trimmed[field] = typeof value === "string" ? value.trim() : value;
      const errors = qf.validateStrategy(kind, trimmed);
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

    const pane = {
      render() {
        if (local.slot >= sw.qf[kind].length) local.slot = 0;
        // A draft equal to the saved value (also after another tab saved the same) isn't a change
        local.drafts = local.drafts.map((d, i) => (d && !same(d, saved(i)) ? d : null));
        return [
          h("p", { class: "metagent-sw-intro", text: page.where }),
          h("div", { class: "metagent-sw-split" },
            h("div", { class: "metagent-sw-slot-column" }, renderSlotList(), renderAddButton()),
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
        if (local.confirmDelete) {
          armDelete(false);
          return true;
        }
        if (!local.openSelect) return false;
        const id = fieldId(local.openSelect);
        local.openSelect = null;
        sw.render();
        document.getElementById(id)?.focus();
        return true;
      },
      onLeave() {
        local.openSelect = null;
        local.confirmDelete = false;
      },
      discardAll() {
        local.drafts = [];
        local.errors = [];
        local.openSelect = null;
        local.confirmDelete = false;
      },
    };
    return pane;
  }

  sw.panes.dlmm = strategyPane("dlmm");
  sw.panes.createDlmm = strategyPane("createDlmm");
  sw.panes.createDamm = strategyPane("createDamm");

  // ── DAMM v2 positions ──
  const damm = { percentDraft: null, percentError: null };

  sw.panes.damm = {
    render() {
      const id = "metagent-sw-damm-percent";
      const value = damm.percentDraft ?? sw.qf.dammPercent;
      return [
        h("p", { class: "metagent-sw-intro", text: "Used on Meteora DAMM v2 pool pages (meteora.ag/dammv2/…). Strategy hotkey 1 fills the form." }),
        h("div", { class: "metagent-filter-card metagent-sw-card" },
          h("h3", { class: "metagent-sw-card-title", text: "Amount" }),
          h("div", { class: "metagent-sw-field metagent-sw-field-narrow" },
            h("label", { class: "metagent-sw-label", for: id, text: "Token amount (% of your balance)" }),
            h("input", {
              id,
              class: "metagent-sw-input",
              type: "text",
              inputmode: "decimal",
              autocomplete: "off",
              maxlength: "6",
              value,
              "aria-invalid": damm.percentError ? "true" : null,
              "aria-describedby": `${id}-note`,
              oninput: async (e) => {
                const text = e.target.value.trim();
                damm.percentDraft = e.target.value;
                damm.percentError = qf.checkDammPercent(text);
                const note = document.getElementById(`${id}-note`);
                if (note) {
                  note.textContent = damm.percentError || "Saved automatically. The quote side fills itself.";
                  note.className = damm.percentError ? "metagent-sw-error" : "metagent-sw-hint";
                }
                e.target.setAttribute("aria-invalid", damm.percentError ? "true" : "false");
                if (!damm.percentError) await sw.saveQf((s) => ({ ...s, dammPercent: text }));
              },
            }),
            h("p", {
              id: `${id}-note`,
              class: damm.percentError ? "metagent-sw-error" : "metagent-sw-hint",
              text: damm.percentError || "Saved automatically. The quote side fills itself.",
            }),
          ),
          !sw.qf.wallet && h("p", { class: "metagent-sw-warn", text: "Needs your wallet address (General tab) to read the balance." }),
        ),
        h("div", { class: "metagent-filter-card metagent-sw-card" },
          h("h3", { class: "metagent-sw-card-title", text: "Behaviour" }),
          switchRow({
            id: "metagent-sw-damm-autofill",
            label: "Fill automatically when a pool page opens",
            description: "Stops as soon as you type an amount yourself.",
            checked: sw.qf.dammAutoFill,
            onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoFill: on })),
          }),
          switchRow({
            id: "metagent-sw-damm-risk",
            label: "Auto-tick Meteora's unverified-token warning",
            description: "Removes a safety prompt. Only turn this on if you check tokens yourself.",
            warn: true,
            checked: sw.qf.autoTickRisk,
            onChange: (on) => sw.saveQf((s) => ({ ...s, autoTickRisk: on })),
          }),
        ),
      ];
    },
    actions() {
      return [h("span", { class: "metagent-sw-hint", text: "Changes here save automatically." })];
    },
    onLeave() {
      damm.percentDraft = null;
      damm.percentError = null;
    },
    discardAll() {
      damm.percentDraft = null;
      damm.percentError = null;
    },
  };
})();
