/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: strategy panes
   DLMM positions (5), Create DLMM (3), Create DAMM v2 (3): a slot
   list and one form per slot. Each slot keeps its draft until it is
   saved or discarded, also while the window is closed.
   DAMM v2 positions: balance %, auto-fill and the risk checkbox.
   Fields and their conditions come from qf.strategyFields.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const sw = MetAgent.settingsUi;
  if (!sw || sw.panes.dlmm) return;
  const h = MetAgent.h;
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

  const percentLabel = (v) => `${v}%`;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function strategyPane(kind) {
    const page = PAGES[kind];
    const local = {
      slot: 0,
      drafts: [],      // per slot: edited copy, or null when unchanged
      errors: [],      // per slot: { field: message }
      openSelect: null,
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
          ?.append(h("span", { class: "metagent-sw-dirty-dot", title: "Unsaved changes", "aria-label": "Unsaved changes" }));
      }
      for (const id of [`metagent-sw-${kind}-save`, `metagent-sw-${kind}-discard`]) {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = !dirty;
      }
    }

    function selectSlot(slot) {
      local.slot = slot;
      local.openSelect = null;
      sw.message = null;
      sw.render();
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
            h("span", { class: "metagent-sw-dirty-dot", hidden: !isSlotDirty(slot), title: "Unsaved changes", "aria-label": "Unsaved changes" }),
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
      const id = fieldId(field.name);
      return h("div", { class: "metagent-sw-field metagent-sw-field-check" },
        h("label", { class: "metagent-sw-switch-row", for: id },
          h("span", { class: "metagent-sw-label metagent-sw-label-inline", text: field.label }),
          h("span", { class: "metagent-switch" },
            h("input", {
              id,
              type: "checkbox",
              class: "metagent-switch-input",
              role: "switch",
              checked: !!draft[field.name],
              onchange: (e) => edit(field.name, e.target.checked),
            }),
            h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" })),
          ),
        ),
      );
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
            const selected = trigger?.parentElement.querySelector('[aria-selected="true"]') || trigger?.parentElement.querySelector('[role="option"]');
            (selected || trigger)?.focus();
          },
        },
          h("span", { text: current ? show(current) : "Select" }),
          h("span", { class: "metagent-sw-select-arrow", "aria-hidden": "true", text: isOpen ? "▲" : "▼" }),
        ),
        list,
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
          h("span", { class: "metagent-sw-hint" }, "Hotkey ", h("span", { class: "metagent-kbd", text: sw.qf.hotkeys[slot].label })),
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
          h("div", { class: "metagent-sw-split" }, renderSlotList(), renderForm()),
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
        if (!local.openSelect) return false;
        const id = fieldId(local.openSelect);
        local.openSelect = null;
        sw.render();
        document.getElementById(id)?.focus();
        return true;
      },
      onLeave() {
        local.openSelect = null;
      },
      discardAll() {
        local.drafts = [];
        local.errors = [];
        local.openSelect = null;
      },
    };
    return pane;
  }

  sw.panes.dlmm = strategyPane("dlmm");
  sw.panes.createDlmm = strategyPane("createDlmm");
  sw.panes.createDamm = strategyPane("createDamm");

  // ── DAMM v2 positions ──
  const damm = { percentDraft: null, percentError: null };

  function switchRow(id, label, description, checked, onChange, warn) {
    return h("div", { class: "metagent-sw-field metagent-sw-field-check" },
      h("label", { class: "metagent-sw-switch-row", for: id },
        h("span", { class: "metagent-sw-switch-text" },
          h("span", { class: "metagent-sw-label metagent-sw-label-inline", text: label }),
          h("span", { class: warn ? "metagent-sw-hint metagent-sw-warn" : "metagent-sw-hint", text: description }),
        ),
        h("span", { class: "metagent-switch" },
          h("input", { id, type: "checkbox", class: "metagent-switch-input", role: "switch", checked, onchange: (e) => onChange(e.target.checked) }),
          h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" })),
        ),
      ),
    );
  }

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
          switchRow("metagent-sw-damm-autofill", "Fill automatically when a pool page opens",
            "Stops as soon as you type an amount yourself.",
            sw.qf.dammAutoFill, (on) => sw.saveQf((s) => ({ ...s, dammAutoFill: on }))),
          switchRow("metagent-sw-damm-risk", "Auto-tick Meteora's unverified-token warning",
            "Removes a safety prompt. Only turn this on if you check tokens yourself.",
            sw.qf.autoTickRisk, (on) => sw.saveQf((s) => ({ ...s, autoTickRisk: on })), true),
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
