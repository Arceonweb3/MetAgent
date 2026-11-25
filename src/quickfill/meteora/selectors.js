/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Meteora Page Lookups
   Every lookup of Meteora's DOM lives here, so a site change means
   one fix. Lookups use visible labels and text, not generated class
   names, and always stay inside the labelled field.
   isOwnUi keeps every MetAgent window out of these lookups.
   ────────────────────────────────────────────────────────────── */

import { isOwnUi, isForbiddenControl, isStartControl } from "../validate.js";

// An error whose message is meant for the user's status line (thrown here and by fill.js)
export class FillError extends Error {}

const outsideWidget = (el) => !isOwnUi(el);
const isVisible = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const textOf = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");

// React tracks an input's value, so a plain assignment from page code is ignored.
const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;

const buttonsIn = (root) => [...root.querySelectorAll("button")];

function findLabel(label) {
  const matches = [...document.querySelectorAll("p, span, div, label, h1, h2, h3, h4")].filter((el) =>
    el.children.length === 0 && el.textContent.trim() === label && isVisible(el) && outsideWidget(el)
  );
  return matches[0] || null;
}

// Walks up from a label to the nearest container that satisfies `test`
function fieldWhere(label, test) {
  let node = findLabel(label);
  for (let depth = 0; node && depth < 7; depth++) {
    if (test(node)) return node;
    node = node.parentElement;
  }
  return null;
}

const TRIGGER = "div.\\!w-full > button";

export const dom = {
  textOf,

  setInputValue(input, value) {
    input.focus();
    nativeValueSetter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  },

  // Range and compounding fields only apply their value when you leave them
  commitInput(input) {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.blur();
  },

  // Click Path 1: Safe click for form controls only. Submit, wallet and lock controls are refused.
  safeClick(el) {
    const label = textOf(el) || el.getAttribute("aria-label") || "";
    const wrapping = el.closest("label");
    if (isForbiddenControl(label, "meteora") || (wrapping && isForbiddenControl(textOf(wrapping), "meteora"))) {
      throw new FillError(`Refused to click "${label}"`);
    }
    el.click();
  },

  // Click Path 2: Opt-in auto-start on pool pages only, after fill read-back.
  startPosition(el) {
    const label = textOf(el);
    if (!el.isConnected || el !== dom.startButton() || !isStartControl(label)) {
      throw new FillError(`Refused to click "${label}"`);
    }
    if (el.disabled) throw new FillError(`Meteora's "${label}" button is disabled`);
    el.click();
  },

  hasLabel: (label) => !!findLabel(label),

  fieldButton(label, text) {
    const hasButton = (node) => buttonsIn(node).some((b) => textOf(b) === text);
    const field = fieldWhere(label, hasButton);
    return field ? buttonsIn(field).find((b) => textOf(b) === text) : null;
  },

  fieldInput(label) {
    const field = fieldWhere(label, (node) => !!node.querySelector("input"));
    return field ? field.querySelector("input") : null;
  },

  // ── Dropdowns (Base Fee, Bin Step) ──
  dropdownTrigger(label) {
    const hasTrigger = (node) => [...node.querySelectorAll(TRIGGER)].some(isVisible);
    const field = fieldWhere(label, hasTrigger);
    return field ? [...field.querySelectorAll(TRIGGER)].find(isVisible) : null;
  },

  dropdownOptions(trigger) {
    const scope = trigger?.parentElement?.parentElement;
    return scope ? buttonsIn(scope).filter((b) => b !== trigger) : [];
  },

  // ── Pool pages ──
  createPositionTabActive() {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => textOf(t) === "Create Position");
    return !tab || tab.dataset.state === "active";
  },

  amountInputs: () => [...document.querySelectorAll('input[placeholder="0.00"]')].filter((i) => isVisible(i) && outsideWidget(i)),

  amountInputForSymbol(symbol) {
    const wanted = String(symbol || "").toUpperCase();
    return dom.amountInputs().find((input) => {
      const row = textOf(input.closest("div")?.parentElement || input).toUpperCase();
      return row === wanted || row.startsWith(`${wanted} `);
    }) || null;
  },

  startButton() {
    const forms = new Set(dom.amountInputs().map((input) => input.closest("form")).filter(Boolean));
    if (forms.size !== 1) return null;
    const [form] = forms;
    const submits = buttonsIn(form).filter((b) => b.type === "submit" && isVisible(b) && outsideWidget(b));
    return submits.length === 1 ? submits[0] : null;
  },

  autoFillToggle() {
    const marked = document.querySelector('[data-sentry-source-file="BalancedModeToggle.tsx"] button');
    if (marked) return marked;
    const label = findLabel("Auto-Fill");
    return label?.parentElement?.querySelector("button") || null;
  },

  autoFillIsOn: (toggle) => !!toggle?.className?.includes("bg-primary"),

  rangeInput(label) {
    const hasPercent = (node) => [...node.querySelectorAll("input")].some((i) => i.value.includes("%"));
    const field = fieldWhere(label, hasPercent);
    return field ? [...field.querySelectorAll("input")].find((i) => i.value.includes("%")) : null;
  },

  totalBins() {
    const match = /Total Bins:\s*([\d,]+)/.exec(document.body.innerText);
    return match ? match[1] : null;
  },

  riskCheckbox() {
    return [...document.querySelectorAll('[role="checkbox"]')].find((box) =>
      /unverified/i.test(textOf(box.closest("label") || box.parentElement))
    ) || null;
  },

  connectedWalletShort() {
    const SHORT = /^[1-9A-HJ-NP-Za-km-z]{3,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{3,6}$/;
    const match = [...document.querySelectorAll("button *, button")].find((el) => {
      if (el.children.length !== 0 || !SHORT.test(el.textContent.trim())) return false;
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top < 80 && outsideWidget(el);
    });
    return match ? match.textContent.trim() : null;
  },

  swapButton: () => document.querySelector('footer button[aria-label^="Swap"]'),

  // ── Create pages ──
  tokenField(heading) {
    return fieldWhere(heading, (node) => textOf(node) !== heading);
  },

  tokenPickerTrigger(field) {
    if (!field) return null;
    return [...field.querySelectorAll("*")].find((el) => getComputedStyle(el).cursor === "pointer" && !el.closest("button")) || null;
  },

  tokenDialogSearch: () => document.querySelector('[role="dialog"] input[placeholder*="Search by token"]'),

  tokenDialogRow(mint) {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const short = `${mint.slice(0, 5)}...${mint.slice(-5)}`;
    return [...dialog.querySelectorAll('button[aria-label^="Select "]')].find((button) => textOf(button.parentElement).includes(short)) || null;
  },

  closeDialog() {
    const dialog = document.querySelector('[role="dialog"]');
    dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  },

  marketPriceButton(quote) {
    const escaped = String(quote || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`^[\\d.,]+ ${escaped} per .+\\.$`);
    return buttonsIn(document).find((b) => outsideWidget(b) && re.test(textOf(b))) || null;
  },

  poolAlreadyExists: () => /pool with these settings already exists/i.test(document.body.innerText),
};
