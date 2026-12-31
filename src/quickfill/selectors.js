import { createKindOf, isForbiddenControl, isStartControl } from "./validate.js";

export class FillError extends Error {}
export const WIDGET_ID = "metagent-qf";

const OWN_UI = ".metagent-root, metagent-host";
export const isOwnUi = (el) => !!el?.closest?.(OWN_UI);
const outsideWidget = (el) => !isOwnUi(el);
const isVisible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
// Meteora puts inline <style> blocks (and SVG <title>s) inside some buttons, e.g. the animated
// Spot/Curve/Bid Ask icons. textContent includes their text, so match on what the user reads instead.
const NON_LABEL_TEXT = "style, script, noscript, template, title";
const labelTextContent = (el) => {
  if (!el.querySelector?.(NON_LABEL_TEXT)) return el.textContent || "";
  const copy = el.cloneNode(true);
  for (const n of copy.querySelectorAll(NON_LABEL_TEXT)) n.remove();
  return copy.textContent || "";
};
const textOf = (el) => (el ? (el.innerText || labelTextContent(el)).replace(/\s+/g, " ").trim() : "");
const rawTextOf = (el) => (el ? labelTextContent(el).replace(/\s+/g, " ").trim() : "");
const isSubmitControl = (el) =>
  (el?.getAttribute?.("type") || "").toLowerCase() === "submit" ||
  (el?.type === "submit" && (!!el.closest?.("form") || !!el.hasAttribute?.("form")));
const isTokenPickerRow = (el) => !!el?.matches?.('button[aria-label^="Select "]') && !isSubmitControl(el) &&
  !!el.closest('[role="dialog"]')?.querySelector('input[placeholder*="Search by token"]');

const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
const buttonsIn = (root) => [...root.querySelectorAll("button")];

const LABEL_SELECTOR = "p, span, div, label, h1, h2, h3, h4";
const FIELD_BOUNDARY_TAGS = new Set(["FORM", "MAIN", "BODY", "HTML"]);
const KNOWN_FIELD_LABELS = new Set([
  "Min Price", "Max Price", "Strategy", "Auto-Fill", "Base Token", "Quote Token", "Initial Price",
  "Base Token Amount", "Base Fee", "Bin Step", "Fee Collection Mode", "Liquidity Mining Support",
  "Base Fee Mode", "Scheduler Type", "Starting Fee", "Fee Tier", "Compounding Fee", "Dynamic Fee",
  "Fee Preset", "Start Time", "Liquidity Lock", "Ending Fee", "Tick Spacing", "Liquidity Mining",
]);

const titleOf = (dialog) => [...dialog.querySelectorAll("h1, h2, h3")].map(rawTextOf).find(createKindOf) || "";
// The token picker opens as a second dialog on top, so "the first dialog" isn't always the form
// Closing dialogs and menus stay in the page (data-state="closed") until their animation ends
const isClosing = (el) => el.getAttribute("data-state") === "closed";
const createDialog = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => !isClosing(d) && titleOf(d)) || null;
const inCreateDialog = (el) => !!createDialog()?.contains(el);

function findLabel(label) {
  /** @param {Document | Element} root @param {Element | null} [skip] */
  const findIn = (root, skip = null) => {
    for (const el of root.querySelectorAll(LABEL_SELECTOR)) {
      if (skip?.contains(el)) continue;
      if (el.children.length === 0 && (el.textContent || "").trim() === label && outsideWidget(el) && isVisible(el)) return el;
    }
    return null;
  };
  const dialog = createDialog();
  if (dialog) return findIn(dialog);
  const main = document.querySelector("main");
  return (main && findIn(main)) || findIn(document, main);
}

function hasCompetingFieldLabel(container, ownLabel) {
  for (const el of container.querySelectorAll(LABEL_SELECTOR)) {
    if (el.children.length !== 0 || !outsideWidget(el) || !isVisible(el)) continue;
    const text = (el.textContent || "").trim();
    if (text !== ownLabel && KNOWN_FIELD_LABELS.has(text)) return true;
  }
  return false;
}

function fieldWhere(label, test) {
  /** @type {Element | null} */
  let node = findLabel(label);
  for (let depth = 0; node && depth < 7; depth++) {
    if (FIELD_BOUNDARY_TAGS.has(node.tagName) || (depth > 0 && hasCompetingFieldLabel(node, label))) break;
    if (test(node)) return node;
    node = node.parentElement;
  }
  return null;
}

// Option rows also hold a dropdown trigger (shown on narrow screens) that repeats the current value
const MENU_TRIGGER = 'button[aria-haspopup="menu"]';
const optionButton = (root, text) => buttonsIn(root).find((b) => !b.matches(MENU_TRIGGER) && rawTextOf(b) === text) || null;
const SHORT_ADDRESS = /[1-9A-HJ-NP-Za-km-z]{4}\.\.\.[1-9A-HJ-NP-Za-km-z]{4}$/;
const tokenButton = (root) => buttonsIn(root).find((b) => rawTextOf(b) === "Select token" || SHORT_ADDRESS.test(rawTextOf(b))) || null;
const menuOf = (trigger) => (trigger?.id ? [...document.querySelectorAll('[role="menu"]')].find((m) => !isClosing(m) && m.getAttribute("aria-labelledby") === trigger.id) || null : null);
const feePresetTrigger = () => fieldWhere("Fee Preset", (node) => !!node.querySelector(MENU_TRIGGER))?.querySelector(MENU_TRIGGER) || null;
// Two harmless controls whose text looks forbidden: the "Advanced" section toggle (its description names
// the start time and lock) and "Custom" in the fee preset menu ("Custom" elsewhere sets a start time).
const isAdvancedToggle = (el) => !!el?.matches?.("button[aria-expanded]:not([aria-haspopup])") && !isSubmitControl(el) && inCreateDialog(el) && [...el.querySelectorAll("span")].some((s) => !s.children.length && rawTextOf(s) === "Advanced");
const isCustomPreset = (el) => !!el?.matches?.('[role="menuitem"]') && rawTextOf(el) === "Custom" && !!menuOf(feePresetTrigger())?.contains(el);
// DLMM Pro strategy buttons. Users name their curves, so one can be called "Max" or "Add": match the button, not its text.
const isStrategyChip = (el) => !!el?.matches?.('button[type="button"][aria-pressed]') && !!el.querySelector("span[title]") &&
  !el.closest('[role="dialog"]') && !!el.closest("form")?.querySelector('input[placeholder="0.00"]') && /^\/dlmm-pro\//.test(location.pathname);

export const dom = {
  textOf,
  setInputValue(input, value) {
    input.focus();
    if (nativeValueSetter) nativeValueSetter.call(input, value); else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  },
  commitInput(input) {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.blur();
  },
  safeClick(el) {
    const text = textOf(el), ariaLabel = el.getAttribute("aria-label") || "";
    const wrapping = el.closest("label"), wrappingText = wrapping ? textOf(wrapping) : "";
    if (isSubmitControl(el)) throw new FillError(`Refused to click "${text || ariaLabel}"`);
    if (!isTokenPickerRow(el) && !isAdvancedToggle(el) && !isCustomPreset(el) && !isStrategyChip(el) && (isForbiddenControl(text) || isForbiddenControl(ariaLabel))) {
      throw new FillError(`Refused to click "${text || ariaLabel}"`);
    }
    if (wrappingText && isForbiddenControl(wrappingText)) throw new FillError(`Refused to click "${wrappingText}"`);
    el.click();
  },
  startPosition(el) {
    const label = textOf(el);
    if (!el.isConnected || el !== dom.startButton() || !isStartControl(label)) throw new FillError(`Refused to click "${label}"`);
    if (el.disabled) throw new FillError(`Meteora's "${label}" button is disabled`);
    el.click();
  },
  hasLabel: (label) => !!findLabel(label),
  fieldButton(label, text) {
    const field = fieldWhere(label, (node) => !!optionButton(node, text));
    return field ? optionButton(field, text) : null;
  },
  fieldInput(label) {
    const field = fieldWhere(label, (node) => !!node.querySelector("input"));
    return field ? field.querySelector("input") : null;
  },
  /** @returns {HTMLButtonElement | null} */
  dropdownTrigger(label) {
    return fieldWhere(label, (node) => !!node.querySelector(MENU_TRIGGER))?.querySelector(MENU_TRIGGER) || null;
  },
  feePresetTrigger,
  // Meteora's menus ignore a scripted click but open on ArrowDown, which never presses the button
  openMenu(trigger) {
    if (!trigger?.matches(MENU_TRIGGER) || isSubmitControl(trigger) || !inCreateDialog(trigger)) throw new FillError("Refused to open this menu");
    if (menuOf(trigger)) return;
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true }));
  },
  menuIsOpen: (trigger) => !!menuOf(trigger),
  closeMenu(trigger) { menuOf(trigger)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })); },
  menuItems: (trigger) => /** @type {HTMLElement[]} */ ([...(menuOf(trigger)?.querySelectorAll('[role^="menuitem"]') || [])]),
  createDialogTitle: () => { const dialog = createDialog(); return dialog ? titleOf(dialog) : ""; },
  /** @returns {HTMLButtonElement | null} */
  advancedToggle: () => buttonsIn(createDialog() || document.createElement("div")).find(isAdvancedToggle) || null,
  /** DLMM Pro strategy buttons, in the order the user arranged them. @returns {HTMLButtonElement[]} */
  strategyChips: () => buttonsIn(dom.amountInputs()[0]?.closest("form") || document.createElement("div")).filter((b) => outsideWidget(b) && isStrategyChip(b)),
  chipName: (chip) => (chip.querySelector("span[title]")?.getAttribute("title") || "").replace(/\s+/g, " ").trim(),
  /** Names of the curves the user drew, including those without a button. Only used to explain a missing or ambiguous name. */
  savedCurveNames() {
    try {
      const saved = JSON.parse(localStorage.getItem("@meteoraag/dlmm-pro-custom-shapes") || "[]");
      return Array.isArray(saved) ? saved.map((c) => String(c?.name || "").replace(/\s+/g, " ").trim()).filter(Boolean) : [];
    } catch { return []; }
  },
  /** DLMM Pro is in private beta: without access Meteora covers the form with a notice. */
  proAccessNotice: () => [...document.querySelectorAll('[role="dialog"]')].some((d) => !isClosing(d) && outsideWidget(d) && /whitelisted wallet/i.test(d.textContent || "")),
  createPositionTabActive() {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => rawTextOf(t) === "Create Position");
    return !tab || tab.getAttribute("data-state") === "active";
  },
  /** @returns {HTMLInputElement[]} */
  amountInputs: () => /** @type {HTMLInputElement[]} */ ([...document.querySelectorAll('input[placeholder="0.00"]')].filter((i) => isVisible(i) && outsideWidget(i))),
  amountInputForSymbol(symbol, mint = "") {
    const wanted = String(symbol || "").trim().toUpperCase();
    if (!wanted) return null;
    const matches = dom.amountInputs().filter((input) => {
      const row = textOf(input.closest("div")?.parentElement || input).toUpperCase();
      return row === wanted || row.startsWith(`${wanted} `);
    });
    if (matches.length <= 1) return matches[0] || null;
    if (mint) {
      const byMint = matches.filter((input) => {
        const row = input.closest("div")?.parentElement || input;
        return [...row.querySelectorAll("[src], [href], [data-mint]")].some((el) =>
          (el.getAttribute("src") || "").includes(mint) || (el.getAttribute("href") || "").includes(mint) || el.getAttribute("data-mint") === mint);
      });
      if (byMint.length === 1) return byMint[0];
    }
    throw new FillError(`Multiple ${wanted} amount fields found. Fill this pool manually.`);
  },
  startButton() {
    const forms = new Set(dom.amountInputs().map((i) => i.closest("form")).filter(Boolean));
    if (forms.size !== 1) return null;
    const submits = buttonsIn([...forms][0]).filter((b) => b.type === "submit" && isVisible(b) && outsideWidget(b));
    return submits.length === 1 ? submits[0] : null;
  },
  autoFillToggle() {
    return document.querySelector('[data-sentry-source-file="BalancedModeToggle.tsx"] button')
      || findLabel("Auto-Fill")?.parentElement?.querySelector("button") || null;
  },
  autoFillIsOn: (toggle) => !!toggle?.className?.includes("bg-primary"),
  /** @returns {HTMLInputElement | null | undefined} */
  rangeInput(label) {
    // DLMM Pro names the field. Open positions repeat the "Min Price" label without a field, so look inside the form only.
    const form = dom.amountInputs()[0]?.closest("form");
    const named = /** @type {HTMLInputElement[]} */ ([...(form?.querySelectorAll(`input[aria-label="${label} percentage"]`) || [])]).find((i) => isVisible(i) && outsideWidget(i));
    if (named) return named;
    const hasPct = (i) => i.value.includes("%");
    const field = fieldWhere(label, (node) => [...node.querySelectorAll("input")].some(hasPct));
    return field ? [...field.querySelectorAll("input")].find(hasPct) : null;
  },
  totalBins() {
    const root = dom.amountInputs()[0]?.closest("form") || document.querySelector("main") || document.body;
    return /Total Bins:\s*([\d,]+)/.exec(root?.textContent || "")?.[1] || null;
  },
  /** @returns {HTMLElement | null} */
  riskCheckbox: () => /** @type {HTMLElement | null} */ ([...document.querySelectorAll('[role="checkbox"]')].find((box) =>
    /unverified/i.test(rawTextOf(box.closest("label") || box.parentElement))) || null),
  connectedWalletShort() {
    const SHORT = /^[1-9A-HJ-NP-Za-km-z]{3,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{3,6}$/;
    const findIn = (root) => {
      for (const el of root.querySelectorAll("button *, button")) {
        const text = (el.textContent || "").trim();
        if (el.children.length !== 0 || !SHORT.test(text) || !outsideWidget(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.bottom > 0 && r.top < 80) return text;
      }
      return null;
    };
    const bar = document.querySelector("header, nav");
    return (bar && findIn(bar)) || findIn(document);
  },
  swapButton: () => document.querySelector('footer button[aria-label^="Swap"]'),
  tokenField: (heading) => fieldWhere(heading, (node) => !!tokenButton(node)),
  tokenPickerTrigger: (field) => (field ? tokenButton(field) : null),
  tokenDialogSearch: () => document.querySelector('[role="dialog"] input[placeholder*="Search by token"]'),
  tokenDialogRow(mint) {
    const dialog = dom.tokenDialogSearch()?.closest('[role="dialog"]');
    if (!dialog) return null;
    const short = `${mint.slice(0, 5)}...${mint.slice(-5)}`;
    return [...dialog.querySelectorAll('button[aria-label^="Select "]')].find((b) => rawTextOf(b.parentElement).includes(short)) || null;
  },
  closeDialog() {
    dom.tokenDialogSearch()?.closest('[role="dialog"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  },
  /** @returns {HTMLInputElement | null} */
  initialPriceInput: () => createDialog()?.querySelector('input[aria-label^="Initial price in "]') || null,
  /** @returns {HTMLButtonElement | null} */
  invertPriceButton: () => createDialog()?.querySelector('button[aria-label="Invert price"]') || null,
  /** @returns {HTMLInputElement | null} */
  baseAmountInput: () => createDialog()?.querySelector('input[aria-label="Base token amount"]') || null,
  /** @returns {HTMLButtonElement | null} */
  marketPriceButton: () => createDialog()?.querySelector('button[aria-label="Set initial price to the market price"]') || null,
  // Small prices read "0.0<sub>7</sub>325" for 0.0000000325: write the zeros out, or it parses as 0.07325
  marketPriceText(button) {
    const copy = button.cloneNode(true);
    for (const sub of copy.querySelectorAll("sub")) {
      const zeros = Number(sub.textContent);
      sub.replaceWith(Number.isInteger(zeros) && zeros > 0 && zeros < 40 ? "0".repeat(zeros - 1) : "?");
    }
    return (copy.textContent || "").replace(/\s+/g, " ").trim();
  },
  poolAlreadyExists: () => /pool already exists/i.test(createDialog()?.textContent || ""),
};
