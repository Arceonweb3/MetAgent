/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Meteora Page Lookups
   Every lookup of Meteora's DOM lives here, so a site change means
   one fix. Lookups use visible labels and text, not generated class
   names, and always stay inside the labelled field: the page has
   look-alikes, such as "Initial Fee 50%" and the quick "50%" amount
   button, or two identical "Select token" boxes.
   Dropdown options have zero height while opening: check DOM
   presence, not size. Button groups expose no selected state and
   can't be read back. isOwnUi keeps every MetAgent window out of
   these lookups (Settings has look-alike labels).
   ────────────────────────────────────────────────────────────── */

import { isForbiddenControl, isStartControl } from "./validate.js";

// An error whose message is meant for the user's status line (thrown here and by fill.js)
export class FillError extends Error {}

export const WIDGET_ID = "metagent-qf";

// Never look inside our own windows. The main window and its Settings can also be on this
// page (toolbar icon), and Settings has look-alike labels such as "Base fee" and "50%".
// Every MetAgent window (styles/base.css, src/theme.js), and the shadow host they live in: that is
// what a listener on window or document gets as e.target unless it uses eventTarget.
const OWN_UI = ".metagent-root, metagent-host";
export const isOwnUi = (el) => !!el?.closest?.(OWN_UI);
const outsideWidget = (el) => !isOwnUi(el);
const isVisible = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const textOf = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");

// ── Writing values ──
// React tracks an input's value, so a plain assignment from page code is ignored. The prototype's
// native setter plus an input event makes React see a real change.
const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

const buttonsIn = (root) => [...root.querySelectorAll("button")];

function findLabel(label) {
  const findIn = (root) => {
    for (const el of root.querySelectorAll("p, span, div, label, h1, h2, h3, h4")) {
      if (el.children.length === 0 && (el.textContent || "").trim() === label && outsideWidget(el) && isVisible(el)) {
        return el;
      }
    }
    return null;
  };
  const main = document.querySelector("main");
  return (main && findIn(main)) || findIn(document);
}

// Walks up from a label to the nearest container that satisfies `test`
function fieldWhere(label, test) {
  /** @type {Element | null} */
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
    if (nativeValueSetter) nativeValueSetter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  },

  // Range and compounding fields only apply their value when you leave them
  commitInput(input) {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.blur();
  },

  // The only way this extension clicks anything on the page. Submit, wallet and lock controls are refused.
  safeClick(el) {
    const label = textOf(el) || el.getAttribute("aria-label") || "";
    const wrapping = el.closest("label");
    if (isForbiddenControl(label) || (wrapping && isForbiddenControl(textOf(wrapping)))) {
      throw new FillError(`Refused to click "${label}"`);
    }
    el.click();
  },

  // The second and last click path: only for a strategy with auto-start on, on a pool page, after the fill
  // was checked. It clicks only the button dom.startButton found, and only while its label is an exact
  // start label (isStartControl). The user's wallet still asks for approval.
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
  /** @returns {HTMLButtonElement | null} */
  dropdownTrigger(label) {
    const hasTrigger = (node) => [...node.querySelectorAll(TRIGGER)].some(isVisible);
    const field = fieldWhere(label, hasTrigger);
    return field ? /** @type {HTMLButtonElement | null} */ ([...field.querySelectorAll(TRIGGER)].find(isVisible) || null) : null;
  },

  // Options are in the DOM as soon as the list opens, but have zero height during its animation,
  // so this checks presence, not size.
  dropdownOptions(trigger) {
    const scope = trigger?.parentElement?.parentElement;
    return scope ? buttonsIn(scope).filter((b) => b !== trigger) : [];
  },

  // ── Pool pages ──
  createPositionTabActive() {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => textOf(t) === "Create Position");
    return !tab || tab.getAttribute("data-state") === "active";
  },

  /** @returns {HTMLInputElement[]} */
  amountInputs: () => /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll('input[placeholder="0.00"]')].filter((i) => isVisible(i) && outsideWidget(i))),

  // The row around an amount input starts with its token symbol ("STONKS $0.00")
  amountInputForSymbol(symbol) {
    const wanted = String(symbol || "").toUpperCase();
    return dom.amountInputs().find((input) => {
      const row = textOf(input.closest("div")?.parentElement || input).toUpperCase();
      return row === wanted || row.startsWith(`${wanted} `);
    }) || null;
  },

  // The position form's own submit button: the form holding the amount fields has exactly one (checked on
  // the live DLMM and DAMM v2 pool pages, 14 Nov 2026; without a wallet it reads "Wallet Not Connected").
  // Null when there's no such form or it has more than one, so a changed page never gets guessed at.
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
    const form = dom.amountInputs()[0]?.closest("form");
    const text = (form || document.querySelector("main") || document.body)?.textContent || "";
    const match = /Total Bins:\s*([\d,]+)/.exec(text);
    return match ? match[1] : null;
  },

  // The checkbox is only there when a token is unverified
  /** @returns {HTMLElement | null} */
  riskCheckbox() {
    return /** @type {HTMLElement | null} */ ([...document.querySelectorAll('[role="checkbox"]')].find((box) =>
      /unverified/i.test(textOf(box.closest("label") || box.parentElement))
    ) || null);
  },

  // Connected wallet as Meteora shows it in its header ("BE2L...p3eZ"). Null when not connected.
  connectedWalletShort() {
    const SHORT = /^[1-9A-HJ-NP-Za-km-z]{3,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{3,6}$/;
    const findIn = (root) => {
      for (const el of root.querySelectorAll("button *, button")) {
        const text = (el.textContent || "").trim();
        if (el.children.length !== 0 || !SHORT.test(text) || !outsideWidget(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.top < 80) return text;
      }
      return null;
    };
    const bar = document.querySelector("header, nav");
    return (bar && findIn(bar)) || findIn(document);
  },

  // Meteora's footer Swap button. Only measured, to place the strategy window beside it.
  // The label ends in the platform's shortcut ("Swap (Command E)"), so match the start.
  swapButton: () => document.querySelector('footer button[aria-label^="Swap"]'),

  // ── Create pages ──
  // Base Token and Quote Token look identical, so each is found by its own heading
  tokenField(heading) {
    // The nearest container holding more than the heading itself (some headings have an extra wrapper)
    return fieldWhere(heading, (node) => textOf(node) !== heading);
  },

  tokenPickerTrigger(field) {
    if (!field) return null;
    for (const el of field.querySelectorAll('[role="button"], [tabindex], [class*="cursor-pointer"]')) {
      if (!el.closest("button")) return el;
    }
    return [...field.querySelectorAll("*")].find((el) => !el.closest("button") && getComputedStyle(el).cursor === "pointer") || null;
  },

  tokenDialogSearch: () => document.querySelector('[role="dialog"] input[placeholder*="Search by token"]'),

  // A row's visible text shows the mint as "DezXA...PB263". That is checked before selecting,
  // so a look-alike token with the same name can't be picked.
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

  // The clickable "Estimated market price: 0.00000003 SOL per Bonk."
  marketPriceButton(quote) {
    const escaped = String(quote || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`^[\\d.,]+ ${escaped} per .+\\.$`);
    const root = document.querySelector("main") || document;
    return buttonsIn(root).find((b) =>
      outsideWidget(b) && re.test((b.textContent || "").replace(/\s+/g, " ").trim()) && isVisible(b)
    ) || null;
  },

  poolAlreadyExists: () => /pool with these settings already exists/i.test((document.querySelector("main") || document.body)?.textContent || ""),
};
