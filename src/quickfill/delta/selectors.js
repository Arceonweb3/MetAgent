/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — deltaliquidity.app DOM Lookups
   All DOM queries for Delta's Ladder builder and CreatePoolModal
   live here. Lookups use visible labels, ARIA attributes, and
   stable structural selectors verified on deltaliquidity.app.
   isOwnUi keeps every MetAgent window out of page lookups.
   ────────────────────────────────────────────────────────────── */

import { isOwnUi, isForbiddenControl, isStartControl } from "../validate.js";

export class FillError extends Error {}

const outsideWidget = (el) => !isOwnUi(el);
const isVisible = (el) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};
const textOf = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");

const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
const buttonsIn = (root) => [...(root || document).querySelectorAll("button")].filter(outsideWidget);

function findLabel(label, root = document) {
  const wanted = String(label || "").toLowerCase();
  const matches = [...root.querySelectorAll("label, h1, h2, h3, h4, span, p, div")].filter((el) =>
    el.children.length === 0 &&
    el.textContent.trim().toLowerCase() === wanted &&
    isVisible(el) &&
    outsideWidget(el)
  );
  return matches[0] || null;
}

function sectionByHeading(heading, root = document) {
  const h = findLabel(heading, root);
  if (!h) return null;
  return h.closest("section") || h.parentElement;
}

export const dom = {
  textOf,

  setInputValue(input, value) {
    input.focus();
    nativeValueSetter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  },

  commitInput(input) {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    input.blur();
  },

  // Click Path 1: Safe click for form controls only. Refuses submit, wallet, swap, and approval buttons.
  safeClick(el) {
    const label = textOf(el) || el.getAttribute("aria-label") || "";
    const wrapping = el.closest("label");
    if (isForbiddenControl(label, "delta") || (wrapping && isForbiddenControl(textOf(wrapping), "delta"))) {
      throw new FillError(`Refused to click "${label}"`);
    }
    el.click();
  },

  // Click Path 2: Opt-in Auto-submit (Ladder pages only, never Create Pool).
  // Clicks only the exact position submit button found by dom.startButton() after fill verification.
  startPosition(el) {
    const label = textOf(el);
    if (!el.isConnected || el !== dom.startButton() || !isStartControl(label)) {
      throw new FillError(`Refused to click "${label}"`);
    }
    if (el.disabled) throw new FillError(`Delta's "${label}" button is disabled`);
    el.click();
  },

  // ── CreatePoolModal detection & controls ──
  createPoolModal() {
    const dialogs = [...document.querySelectorAll('[role="dialog"], .modal, .tup-modal')].filter((d) => isVisible(d) && outsideWidget(d));
    return dialogs.find((d) => {
      const txt = textOf(d);
      return /quote side/i.test(txt) && /fee tier/i.test(txt);
    }) || null;
  },

  createPoolQuoteButton(modal, quoteSymbols) {
    const sec = sectionByHeading("Quote side", modal) || modal;
    const wanted = (Array.isArray(quoteSymbols) ? quoteSymbols : [quoteSymbols]).map((s) => s.toUpperCase());
    return buttonsIn(sec).find((btn) => {
      if (!isVisible(btn)) return false;
      const t = textOf(btn).toUpperCase();
      return wanted.some((sym) => t === sym || t.startsWith(`${sym} `) || t.startsWith(`${sym}\n`) || new RegExp(`\\b${sym}\\b`).test(t));
    }) || null;
  },

  createPoolFeeButton(modal, feeTier) {
    const sec = sectionByHeading("Fee tier", modal) || modal;
    const targetPct = `${Number(feeTier)}%`;
    return buttonsIn(sec).find((btn) => {
      if (!isVisible(btn)) return false;
      const bold = btn.querySelector("b");
      const label = bold ? textOf(bold) : textOf(btn);
      return label === targetPct || label.startsWith(`${targetPct} `);
    }) || null;
  },

  createPoolCustomFeeTrigger(modal) {
    const sec = sectionByHeading("Fee tier", modal) || modal;
    return [...sec.querySelectorAll('[role="button"], button')].find((el) =>
      outsideWidget(el) && isVisible(el) && /custom/i.test(textOf(el))
    ) || null;
  },

  createPoolCustomFeeInput(modal) {
    const sec = sectionByHeading("Fee tier", modal) || modal;
    return [...sec.querySelectorAll("input")].find((i) => isVisible(i) && outsideWidget(i)) || null;
  },

  createPoolPriceInput(modal) {
    const sec = sectionByHeading("Starting price", modal) || sectionByHeading("Initial price", modal);
    if (sec) {
      const inp = [...sec.querySelectorAll("input")].find((i) => isVisible(i) && outsideWidget(i));
      if (inp) return inp;
    }
    return [...modal.querySelectorAll('input[inputmode="decimal"], input[placeholder*="price" i]')].find(
      (i) => isVisible(i) && outsideWidget(i) && !i.closest(".cp-tiers")
    ) || null;
  },

  // ── Ladder Builder controls ──
  builderRoot() {
    const panel = [...document.querySelectorAll(".builder-panel, .td-action, main")].find((el) => isVisible(el) && outsideWidget(el));
    return panel || document.body;
  },

  binsInput() {
    const aria = document.querySelector('input[aria-label="Number of bins"], input.bp-count');
    if (aria && isVisible(aria) && outsideWidget(aria)) return aria;
    const lbl = findLabel("Bins");
    const field = lbl?.closest(".field") || lbl?.parentElement;
    const inp = field?.querySelector("input");
    return inp && isVisible(inp) && outsideWidget(inp) ? inp : null;
  },

  shapeButton(shapeName) {
    const wanted = String(shapeName || "").toLowerCase().replace(/\s+/g, "-");
    const alt = wanted.replace(/-/g, " ");
    const candidates = [...document.querySelectorAll('button[role="tab"], .builder-panel button, .td-action button')]
      .filter((b) => isVisible(b) && outsideWidget(b));
    return candidates.find((b) => {
      const t = textOf(b).toLowerCase();
      return t === wanted || t === alt;
    }) || null;
  },

  rangePctInput(side) {
    const prefix = side === "min" ? "min" : "max";
    const re = new RegExp(`^${prefix}\\s+(price|market cap)\\s+as a percentage`, "i");
    const byAria = [...document.querySelectorAll("input.rb-pct, input[aria-label]")].find(
      (i) => isVisible(i) && outsideWidget(i) && re.test(i.getAttribute("aria-label") || "")
    );
    if (byAria) return byAria;

    const lbl = findLabel(side === "min" ? "Min price" : "Max price")
      || findLabel(side === "min" ? "Min market cap" : "Max market cap");
    const box = lbl?.closest(".field, .rb") || lbl?.parentElement?.parentElement;
    const pct = box?.querySelector("input.rb-pct");
    return pct && isVisible(pct) && outsideWidget(pct) ? pct : null;
  },

  depositFields() {
    const fields = [...document.querySelectorAll(".field.rbf-amt")].filter((f) => isVisible(f) && outsideWidget(f));
    if (fields.length) {
      return fields.map((field) => {
        const label = textOf(field.querySelector("label"));
        const input = field.querySelector("input");
        const off = field.classList.contains("field-off") || !!input?.disabled;
        return { field, label, input, off };
      }).filter((f) => f.input);
    }
    const root = dom.builderRoot();
    return [...root.querySelectorAll('input[placeholder="0.0"], input[placeholder="0.00"]')]
      .filter((i) => isVisible(i) && outsideWidget(i) && !i.classList.contains("rb-pct") && !i.classList.contains("bp-count"))
      .map((input) => {
        const field = input.closest(".field") || input.parentElement?.parentElement;
        const label = textOf(field?.querySelector("label")) || "";
        return { field, label, input, off: !!input.disabled };
      });
  },

  startButton() {
    const root = dom.builderRoot();
    const candidates = buttonsIn(root).filter((b) => isVisible(b) && isStartControl(textOf(b)));
    return candidates.length === 1 ? candidates[0] : null;
  },

  connectedWalletShort() {
    const SHORT = /^0x[0-9a-fA-F]{2,6}(?:\.\.\.|…)[0-9a-fA-F]{3,6}$/;
    const match = [...document.querySelectorAll("header button *, header button, nav button *, nav button, button")].find((el) => {
      if (el.children.length !== 0 || !SHORT.test(el.textContent.trim())) return false;
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top < 96 && outsideWidget(el);
    });
    return match ? match.textContent.trim() : null;
  },
};
