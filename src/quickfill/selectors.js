import { isForbiddenControl, isStartControl } from "./validate.js";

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

/** @type {Map<string, RegExp>} */
const marketPriceRegexCache = new Map();
const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
const buttonsIn = (root) => [...root.querySelectorAll("button")];

const LABEL_SELECTOR = "p, span, div, label, h1, h2, h3, h4";
const FIELD_BOUNDARY_TAGS = new Set(["FORM", "MAIN", "BODY", "HTML"]);
const KNOWN_FIELD_LABELS = new Set([
  "Min Price", "Max Price", "Strategy", "Auto-Fill", "Base Token", "Quote Token", "Initial Price",
  "Base Token Amount", "Base Fee", "Bin Step", "Fee Collection Mode", "Liquidity Mining Support",
  "Base Fee Mode", "Scheduler Type", "Initial Fee", "Fee Tier", "Compounding Fee", "Dynamic Fee",
]);

function findLabel(label) {
  /** @param {Document | Element} root @param {Element | null} [skip] */
  const findIn = (root, skip = null) => {
    for (const el of root.querySelectorAll(LABEL_SELECTOR)) {
      if (skip?.contains(el)) continue;
      if (el.children.length === 0 && (el.textContent || "").trim() === label && outsideWidget(el) && isVisible(el)) return el;
    }
    return null;
  };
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

const TRIGGER = "div.\\!w-full > button";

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
    if (!isTokenPickerRow(el) && (isForbiddenControl(text) || isForbiddenControl(ariaLabel))) {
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
    const field = fieldWhere(label, (node) => buttonsIn(node).some((b) => rawTextOf(b) === text));
    return field ? buttonsIn(field).find((b) => rawTextOf(b) === text) : null;
  },
  fieldInput(label) {
    const field = fieldWhere(label, (node) => !!node.querySelector("input"));
    return field ? field.querySelector("input") : null;
  },
  /** @returns {HTMLButtonElement | null} */
  dropdownTrigger(label) {
    const field = fieldWhere(label, (node) => [...node.querySelectorAll(TRIGGER)].some(isVisible));
    return field ? /** @type {HTMLButtonElement | null} */ ([...field.querySelectorAll(TRIGGER)].find(isVisible) || null) : null;
  },
  dropdownOptions(trigger) {
    const scope = trigger?.parentElement?.parentElement;
    return scope ? buttonsIn(scope).filter((b) => b !== trigger) : [];
  },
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
  rangeInput(label) {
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
  tokenField: (heading) => fieldWhere(heading, (node) => rawTextOf(node) !== heading),
  tokenPickerTrigger(field) {
    if (!field) return null;
    for (const el of field.querySelectorAll('[role="button"], [tabindex], [class*="cursor-pointer"]')) if (!el.closest("button")) return el;
    return [...field.querySelectorAll("*")].find((el) => !el.closest("button") && getComputedStyle(el).cursor === "pointer") || null;
  },
  tokenDialogSearch: () => document.querySelector('[role="dialog"] input[placeholder*="Search by token"]'),
  tokenDialogRow(mint) {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const short = `${mint.slice(0, 5)}...${mint.slice(-5)}`;
    return [...dialog.querySelectorAll('button[aria-label^="Select "]')].find((b) => rawTextOf(b.parentElement).includes(short)) || null;
  },
  closeDialog() {
    document.querySelector('[role="dialog"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  },
  marketPriceButton(quote) {
    const key = String(quote || "");
    let re = marketPriceRegexCache.get(key);
    if (!re) {
      re = new RegExp(`^[\\d.,]+ ${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} per .+\\.$`);
      marketPriceRegexCache.set(key, re);
    }
    return buttonsIn(document.querySelector("main") || document).find((b) => outsideWidget(b) && re.test(rawTextOf(b)) && isVisible(b)) || null;
  },
  poolAlreadyExists: () => /pool with these settings already exists/i.test((document.querySelector("main") || document.body)?.textContent || ""),
};
