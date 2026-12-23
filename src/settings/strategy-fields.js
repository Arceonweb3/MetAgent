import { h } from "../config.js";
import { $, activeElement } from "../ui/shadow.js";
import { settingsUi as sw } from "./window.js";

export function switchRow({ id, label, description = "", warn = false, checked, onChange, wide = false, sub = false }) {
  const text = h("span", { class: "metagent-sw-label metagent-sw-label-inline", text: label });
  return h("div", { class: `metagent-sw-field metagent-sw-field-check${wide ? " metagent-sw-field-wide" : ""}${sub ? " metagent-sw-field-sub" : ""}` },
    h("label", { class: "metagent-sw-switch-row", for: id },
      description ? h("span", { class: "metagent-sw-switch-text" }, text, h("span", { class: warn ? "metagent-sw-hint metagent-sw-warn" : "metagent-sw-hint", text: description })) : text,
      h("span", { class: "metagent-switch" },
        h("input", { id, type: "checkbox", class: "metagent-switch-input", role: "switch", checked, onchange: (e) => onChange(e.target.checked) }),
        h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" })))));
}

const SELECT_EDGE_GAP = 8, SELECT_MIN_HEIGHT = 80;
const percentLabel = (v) => `${v}%`;
const fieldClass = (field) => `metagent-sw-field${field.sub ? " metagent-sw-field-sub" : ""}`;

export function strategyFieldRenderers({ kind, local, edit }) {
  const fieldId = (name) => `metagent-sw-${kind}-${name}`;

  function renderText(field, draft, error) {
    const id = fieldId(field.name), isWords = field.name === "name" || field.words === true;
    const describedBy = [field.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || null;
    return h("div", { class: `${fieldClass(field)}${isWords ? " metagent-sw-field-name" : ""}` },
      h("label", { class: "metagent-sw-label", for: id, text: field.label }),
      h("input", {
        id, class: "metagent-sw-input", type: "text", inputmode: isWords ? "text" : "decimal",
        autocomplete: "off", spellcheck: "false", maxlength: isWords ? "24" : "16",
        value: draft[field.name], "aria-invalid": error ? "true" : null, "aria-describedby": describedBy,
        oninput: (e) => {
          edit(field.name, e.target.value);
          if (field.name === "name") sw.root.querySelector(`#metagent-sw-${kind}-slot-${local.slot}`)?.setAttribute("aria-label", `Strategy ${local.slot + 1}: ${e.target.value || "Unnamed"}`);
        },
      }),
      field.hint && h("p", { id: `${id}-hint`, class: "metagent-sw-hint", text: field.hint }),
      error && h("p", { id: `${id}-error`, class: "metagent-sw-error", text: error }));
  }

  const renderCheck = (field, draft) => switchRow({
    id: fieldId(field.name), label: field.label, description: field.description, warn: field.warn,
    checked: !!draft[field.name], wide: field.wide, sub: field.sub, onChange: (checked) => edit(field.name, checked),
  });

  function placeSelectList(trigger) {
    const list = trigger?.parentElement.querySelector(".metagent-sw-select-list"), pane = trigger?.closest(".metagent-sw-pane");
    if (!list || !pane) return;
    const pBox = pane.getBoundingClientRect(), tBox = trigger.getBoundingClientRect();
    const below = pBox.bottom - tBox.bottom - SELECT_EDGE_GAP, above = tBox.top - pBox.top - SELECT_EDGE_GAP;
    const opensUp = list.offsetHeight > below && above > below, room = opensUp ? above : below;
    list.classList.toggle("metagent-sw-select-list-up", opensUp);
    if (list.offsetHeight > room) list.style.maxHeight = `${Math.max(SELECT_MIN_HEIGHT, room)}px`;
  }

  function staggerSelectRows(trigger) {
    const list = trigger?.parentElement.querySelector(".metagent-sw-select-list");
    if (!list) return;
    const box = list.getBoundingClientRect();
    const inView = [...list.children].filter((r) => { const rb = r.getBoundingClientRect(); return rb.bottom > box.top && rb.top < box.bottom; });
    if (list.classList.contains("metagent-sw-select-list-up")) inView.reverse();
    inView.forEach((row, i) => row.style.setProperty("--metagent-select-row", i));
  }

  function renderSelect(field, draft, error) {
    const id = fieldId(field.name), show = field.percent ? percentLabel : (field.labelOf || ((v) => v));
    const isOpen = local.openSelect === field.name, current = draft[field.name];
    const close = (focusTrigger) => { local.openSelect = null; sw.render(); if (focusTrigger) $(id)?.focus(); };
    const choose = (value) => { edit(field.name, value); close(true); };

    const list = isOpen && h("ul", { class: "metagent-sw-select-list", role: "listbox", "aria-labelledby": `${id}-label` },
      field.options.map((value) => h("li", {
        class: "metagent-sw-select-option", role: "option", tabindex: "0",
        "aria-selected": value === current ? "true" : "false", text: show(value), onclick: () => choose(value),
        onkeydown: (e) => {
          const moves = { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" };
          if (moves[e.key]) { e.preventDefault(); e.currentTarget[moves[e.key]]?.focus(); }
          else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(value); }
        },
      })));

    const onFocusOut = (e) => {
      const box = e.currentTarget;
      setTimeout(() => {
        if (!box.isConnected || local.openSelect !== field.name || box.contains(activeElement())) return;
        local.openSelect = null;
        box.querySelector(".metagent-sw-select-list")?.remove();
        const trigger = box.querySelector(".metagent-sw-select-trigger");
        if (trigger) {
          trigger.setAttribute("aria-expanded", "false");
          const arrow = trigger.querySelector(".metagent-sw-select-arrow");
          if (arrow) arrow.textContent = "▼";
        }
      }, 0);
    };

    return h("div", { class: fieldClass(field) },
      h("span", { id: `${id}-label`, class: "metagent-sw-label", text: field.label }),
      h("div", { class: "metagent-sw-select", onfocusout: isOpen ? onFocusOut : null },
        h("button", {
          id, type: "button", class: "metagent-sw-select-trigger", "aria-haspopup": "listbox",
          "aria-expanded": isOpen ? "true" : "false", "aria-labelledby": `${id}-label ${id}`,
          "aria-invalid": error ? "true" : null, disabled: field.options.length === 0,
          onclick: () => {
            const opening = local.openSelect !== field.name;
            local.openSelect = opening ? field.name : null;
            sw.render();
            if (!opening) return;
            const trigger = $(id);
            placeSelectList(trigger);
            const selected = trigger?.parentElement.querySelector('[aria-selected="true"]') || trigger?.parentElement.querySelector('[role="option"]');
            (selected || trigger)?.focus();
            staggerSelectRows(trigger);
          },
        }, h("span", { text: current ? show(current) : "Select" }), h("span", { class: "metagent-sw-select-arrow", "aria-hidden": "true", text: isOpen ? "▲" : "▼" })),
        list),
      error && h("p", { class: "metagent-sw-error", text: error }));
  }

  function renderSegmented(field, draft, error) {
    const id = fieldId(field.name), show = field.percent ? percentLabel : (field.labelOf || ((v) => v));
    const current = draft[field.name], at = Math.max(0, field.options.indexOf(current));
    const choose = (index) => {
      const value = field.options[index];
      if (value !== draft[field.name]) edit(field.name, value);
      sw.render();
      $(`${id}-${index}`)?.focus();
    };
    const onKey = (e) => {
      const n = field.options.length, from = Number(e.target.dataset?.index);
      if (!n || Number.isNaN(from)) return;
      const keys = { ArrowRight: from + 1, ArrowDown: from + 1, ArrowLeft: from - 1, ArrowUp: from - 1, Home: 0, End: n - 1 };
      if (!(e.key in keys)) return;
      e.preventDefault();
      choose((keys[e.key] + n) % n);
    };
    return h("div", { class: `${fieldClass(field)} metagent-sw-field-segmented` },
      h("span", { id: `${id}-label`, class: "metagent-sw-label", text: field.label }),
      h("div", { id, class: "metagent-sw-segmented", role: "radiogroup", "aria-labelledby": `${id}-label`, "aria-invalid": error ? "true" : null, onkeydown: onKey },
        field.options.map((value, i) => h("button", {
          type: "button", id: `${id}-${i}`, class: "metagent-sw-segment", role: "radio",
          "aria-checked": String(value === current), tabindex: i === at ? "0" : "-1", "data-index": String(i), text: show(value), onclick: () => choose(i),
        }))),
      error && h("p", { class: "metagent-sw-error", text: error }));
  }

  return { fieldId, renderText, renderCheck, renderSelect, renderSegmented };
}
