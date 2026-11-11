/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: strategy panes
   DLMM positions, Create DLMM, Create DAMM v2: a slot list that
   starts with one strategy, grows with the add button up to
   qf.MAX_STRATEGIES and shrinks with delete (never below one), and
   one form per slot. Each slot keeps its draft
   until it is saved or discarded, also while the window is closed.
   Fields and their conditions come from qf.strategyFields; the
   controls for them are in strategy-fields.js.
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
    const local = {
      slot: 0,
      drafts: [],      // per slot: edited copy, or null when unchanged
      errors: [],      // per slot: { field: message }
      openSelect: null,
      openMenu: null,  // slot whose ••• menu is open
      confirmDelete: false,
    };

    const { fieldId, renderText, renderCheck, renderSelect } = sw.strategyFieldRenderers({ kind, local, edit });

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
      sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot} .metagent-sw-dirty`)?.toggleAttribute("hidden", !dirty);
      sw.refreshNavDirty();
      for (const id of [`metagent-sw-${kind}-save`, `metagent-sw-${kind}-discard`]) {
        const btn = MetAgent.$(id);
        if (btn) btn.disabled = !dirty;
      }
    }

    function selectSlot(slot) {
      local.slot = slot;
      local.openSelect = null;
      closeMenu(false);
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

    // Short labels keep the menu inside the narrow slot column; aria-label carries the full wording
    const deleteLabel = () => (local.confirmDelete ? "Confirm" : "Delete");
    const deleteAria = () => `${local.confirmDelete ? "Confirm deleting" : "Delete"} strategy ${(local.openMenu ?? local.slot) + 1}`;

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

    async function deleteStrategy(slot) {
      const name = slotName(slot);
      const wasLast = slot === sw.qf[kind].length - 1;
      closeMenu(false);
      const result = await sw.saveQf((s) => qf.removeStrategy(s, kind, slot));
      if (!result) return;
      local.drafts.splice(slot, 1);
      local.errors.splice(slot, 1);
      // The selection stays on the same strategy; deleting the selected one selects the next
      if (slot < local.slot) local.slot -= 1;
      local.slot = Math.min(local.slot, result[kind].length - 1);
      local.confirmDelete = false;
      local.openSelect = null;
      sw.message = { text: `Deleted "${name}".${wasLast ? "" : " The strategies after it moved up one hotkey."}`, kind: "ok" };
      sw.render();
      sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot}`)?.focus();
    }

    // ── ••• menu per row ──
    // Opened and closed in place, not by a full render: a render on blur would swap out
    // whatever the pointer is pressing, and the click would be lost.
    const moreId = (slot) => `metagent-sw-${kind}-more-${slot}`;
    const MENU_EDGE_GAP = 8;

    function onOutsidePointer(e) {
      if (local.openMenu === null) return;
      const row = MetAgent.$(moreId(local.openMenu))?.closest(".metagent-sw-slot-row");
      if (row && !row.contains(MetAgent.eventTarget(e))) closeMenu(false);
    }

    function renderMenu(slot) {
      const only = sw.qf[kind].length <= 1;
      return h("div", { class: "metagent-sw-menu", role: "menu", "aria-labelledby": moreId(slot) },
        h("button", {
          type: "button",
          id: `metagent-sw-${kind}-delete`,
          class: `metagent-sw-menu-item metagent-sw-delete${local.confirmDelete ? " metagent-sw-delete-armed" : ""}`,
          role: "menuitem",
          text: deleteLabel(),
          "aria-label": deleteAria(),
          title: only ? "Every page keeps at least one strategy" : null,
          disabled: only,
          onclick: () => (local.confirmDelete ? deleteStrategy(slot) : armDelete(true)),
          onblur: () => armDelete(false),
        }),
      );
    }

    // Opens upward when the pane has more room above the row than below
    function placeMenu(menu) {
      const pane = menu.closest(".metagent-sw-pane");
      if (!pane) return;
      const paneBox = pane.getBoundingClientRect();
      const box = menu.getBoundingClientRect();
      const rowBox = menu.parentElement.getBoundingClientRect();
      const below = paneBox.bottom - rowBox.bottom - MENU_EDGE_GAP;
      menu.classList.toggle("metagent-sw-menu-up", box.height > below && rowBox.top - paneBox.top > below);
    }

    function openMenu(slot) {
      closeMenu(false);
      local.openMenu = slot;
      local.confirmDelete = false;
      const button = MetAgent.$(moreId(slot));
      if (!button) return;
      button.setAttribute("aria-expanded", "true");
      const menu = renderMenu(slot);
      button.after(menu);
      placeMenu(menu);
      menu.querySelector('[role="menuitem"]')?.focus(); // A disabled item can't take focus: it then stays on •••
      sw.root.addEventListener("pointerdown", onOutsidePointer, true);
    }

    function closeMenu(focusButton) {
      if (local.openMenu === null) return;
      const button = MetAgent.$(moreId(local.openMenu));
      local.openMenu = null;
      local.confirmDelete = false;
      sw.root?.removeEventListener("pointerdown", onOutsidePointer, true);
      button?.setAttribute("aria-expanded", "false");
      button?.parentElement.querySelector(".metagent-sw-menu")?.remove();
      if (focusButton) button?.focus();
    }

    function renderSlotList() {
      const list = h("div", { class: "metagent-sw-slots", role: "list", "aria-label": `${page.title} strategies` });
      sw.qf[kind].forEach((_, slot) => {
        const draft = draftOf(slot);
        const current = slot === local.slot;
        const menuOpen = local.openMenu === slot;
        list.append(h("div", {
          class: `metagent-sw-slot-row${current ? " active" : ""}`,
          role: "listitem",
          // Tabbing out of the row closes its menu; a pointer elsewhere is caught by onOutsidePointer
          onfocusout: (e) => {
            if (local.openMenu === slot && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) closeMenu(false);
          },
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
            id: moreId(slot),
            class: "metagent-btn-icon metagent-sw-row-more",
            "aria-haspopup": "menu",
            "aria-expanded": menuOpen ? "true" : "false",
            "aria-label": `Actions for ${draft.name || "Unnamed"}`,
            onclick: () => (local.openMenu === slot ? closeMenu(true) : openMenu(slot)),
            onkeydown: (e) => {
              if (e.key === "ArrowDown" && local.openMenu !== slot) {
                e.preventDefault();
                openMenu(slot);
              }
            },
          }, MetAgent.icon("more", { size: 16 })),
          menuOpen && renderMenu(slot),
        ));
      });
      return list;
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
        if (local.confirmDelete) {
          armDelete(false);
          return true;
        }
        if (local.openMenu !== null) {
          closeMenu(true);
          return true;
        }
        if (!local.openSelect) return false;
        const id = fieldId(local.openSelect);
        local.openSelect = null;
        sw.render();
        MetAgent.$(id)?.focus();
        return true;
      },
      onLeave() {
        local.openSelect = null;
        closeMenu(false);
        local.confirmDelete = false;
      },
      discardAll() {
        local.drafts = [];
        local.errors = [];
        local.openSelect = null;
        closeMenu(false);
        local.confirmDelete = false;
      },
    };
    return pane;
  }

  sw.panes.dlmm = strategyPane("dlmm");
  sw.panes.createDlmm = strategyPane("createDlmm");
  sw.panes.createDamm = strategyPane("createDamm");
})();
