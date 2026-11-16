/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Meteora Page Lookups
   Every lookup of Meteora's DOM lives here, so a site change means
   one fix. Lookups use visible labels and text, not generated class
   names, and always stay inside the labelled field: the page has
   look-alikes, such as "Initial Fee 50%" and the quick "50%" amount
   button, or two identical "Select token" boxes.
   Dropdown options have zero height while opening: check DOM
   presence, not size. Button groups expose no selected state and
   can't be read back. qf.isOwnUi keeps every MetAgent window out of
   these lookups (Settings has look-alike labels).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  // An error whose message is meant for the user's status line (thrown here and by fill.js)
  qf.FillError = class FillError extends Error {};

  const dom = {};
  const WIDGET_ID = "metagent-qf";

  // Never look inside our own windows. The main window and its Settings can also be on this
  // page (toolbar icon), and Settings has look-alike labels such as "Base fee" and "50%".
  // Every MetAgent window (styles/base.css, src/theme.js), and the shadow host they live in: that is
  // what a listener on window or document gets as e.target unless it uses MetAgent.eventTarget.
  const OWN_UI = ".metagent-root, metagent-host";
  const isOwnUi = (el) => !!el?.closest?.(OWN_UI);
  const outsideWidget = (el) => !isOwnUi(el);
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const textOf = (el) => (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();

  dom.textOf = textOf;

  // ── Writing values ──
  // React tracks an input's value, so a plain assignment from page code is ignored. The prototype's
  // native setter plus an input event makes React see a real change.
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;

  dom.setInputValue = function(input, value) {
    input.focus();
    nativeValueSetter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  // Range and compounding fields only apply their value when you leave them
  dom.commitInput = function(input) {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.blur();
  };

  // The only way this extension clicks anything on the page. Submit, wallet and lock controls are refused.
  dom.safeClick = function(el) {
    const label = textOf(el) || el.getAttribute("aria-label") || "";
    const wrapping = el.closest("label");
    if (qf.isForbiddenControl(label) || (wrapping && qf.isForbiddenControl(textOf(wrapping)))) {
      throw new qf.FillError(`Refused to click "${label}"`);
    }
    el.click();
  };

  // The second and last click path: only for a strategy with auto-start on, on a pool page, after the fill
  // was checked. It clicks only the button dom.startButton found, and only while its label is an exact
  // start label (qf.isStartControl). The user's wallet still asks for approval.
  dom.startPosition = function(el) {
    const label = textOf(el);
    if (!el.isConnected || el !== dom.startButton() || !qf.isStartControl(label)) {
      throw new qf.FillError(`Refused to click "${label}"`);
    }
    if (el.disabled) throw new qf.FillError(`Meteora's "${label}" button is disabled`);
    el.click();
  };

  // ── Labelled fields ──
  function findLabel(label) {
    const matches = [...document.querySelectorAll("p, span, div, label, h1, h2, h3, h4")].filter((el) =>
      el.children.length === 0 && el.textContent.trim() === label && isVisible(el) && outsideWidget(el)
    );
    return matches[0] || null;
  }

  dom.hasLabel = (label) => !!findLabel(label);

  // Walks up from a label to the nearest container that satisfies `test`
  function fieldWhere(label, test) {
    let node = findLabel(label);
    for (let depth = 0; node && depth < 7; depth++) {
      if (test(node)) return node;
      node = node.parentElement;
    }
    return null;
  }

  const buttonsIn = (root) => [...root.querySelectorAll("button")];

  dom.fieldButton = function(label, text) {
    const hasButton = (node) => buttonsIn(node).some((b) => textOf(b) === text);
    const field = fieldWhere(label, hasButton);
    return field ? buttonsIn(field).find((b) => textOf(b) === text) : null;
  };

  dom.fieldInput = function(label) {
    const field = fieldWhere(label, (node) => !!node.querySelector("input"));
    return field ? field.querySelector("input") : null;
  };

  // ── Dropdowns (Base Fee, Bin Step) ──
  const TRIGGER = "div.\\!w-full > button";

  dom.dropdownTrigger = function(label) {
    const hasTrigger = (node) => [...node.querySelectorAll(TRIGGER)].some(isVisible);
    const field = fieldWhere(label, hasTrigger);
    return field ? [...field.querySelectorAll(TRIGGER)].find(isVisible) : null;
  };

  // Options are in the DOM as soon as the list opens, but have zero height during its animation,
  // so this checks presence, not size.
  dom.dropdownOptions = function(trigger) {
    const scope = trigger.parentElement?.parentElement;
    return scope ? buttonsIn(scope).filter((b) => b !== trigger) : [];
  };

  // ── Pool pages ──
  dom.createPositionTabActive = function() {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => textOf(t) === "Create Position");
    return !tab || tab.dataset.state === "active";
  };

  dom.amountInputs = () => [...document.querySelectorAll('input[placeholder="0.00"]')].filter((i) => isVisible(i) && outsideWidget(i));

  // The row around an amount input starts with its token symbol ("STONKS $0.00")
  dom.amountInputForSymbol = function(symbol) {
    const wanted = String(symbol || "").toUpperCase();
    return dom.amountInputs().find((input) => {
      const row = textOf(input.closest("div")?.parentElement || input).toUpperCase();
      return row === wanted || row.startsWith(`${wanted} `);
    }) || null;
  };

  // The position form's own submit button: the form holding the amount fields has exactly one (checked on
  // the live DLMM and DAMM v2 pool pages, 14 Nov 2026; without a wallet it reads "Wallet Not Connected").
  // Null when there's no such form or it has more than one, so a changed page never gets guessed at.
  dom.startButton = function() {
    const forms = new Set(dom.amountInputs().map((input) => input.closest("form")).filter(Boolean));
    if (forms.size !== 1) return null;
    const [form] = forms;
    const submits = buttonsIn(form).filter((b) => b.type === "submit" && isVisible(b) && outsideWidget(b));
    return submits.length === 1 ? submits[0] : null;
  };

  dom.autoFillToggle = function() {
    const marked = document.querySelector('[data-sentry-source-file="BalancedModeToggle.tsx"] button');
    if (marked) return marked;
    const label = findLabel("Auto-Fill");
    return label?.parentElement?.querySelector("button") || null;
  };

  dom.autoFillIsOn = (toggle) => toggle.className.includes("bg-primary");

  dom.rangeInput = function(label) {
    const hasPercent = (node) => [...node.querySelectorAll("input")].some((i) => i.value.includes("%"));
    const field = fieldWhere(label, hasPercent);
    return field ? [...field.querySelectorAll("input")].find((i) => i.value.includes("%")) : null;
  };

  dom.totalBins = function() {
    const match = /Total Bins:\s*([\d,]+)/.exec(document.body.innerText);
    return match ? match[1] : null;
  };

  // The checkbox is only there when a token is unverified
  dom.riskCheckbox = function() {
    return [...document.querySelectorAll('[role="checkbox"]')].find((box) =>
      /unverified/i.test(textOf(box.closest("label") || box.parentElement))
    ) || null;
  };

  // Connected wallet as Meteora shows it in its header ("BE2L...p3eZ"). Null when not connected.
  dom.connectedWalletShort = function() {
    const SHORT = /^[1-9A-HJ-NP-Za-km-z]{3,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{3,6}$/;
    const match = [...document.querySelectorAll("button *, button")].find((el) => {
      if (el.children.length !== 0 || !SHORT.test(el.textContent.trim())) return false;
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top < 80 && outsideWidget(el);
    });
    return match ? match.textContent.trim() : null;
  };

  // Meteora's footer Swap button. Only measured, to place the strategy window beside it.
  // The label ends in the platform's shortcut ("Swap (Command E)"), so match the start.
  dom.swapButton = () => document.querySelector('footer button[aria-label^="Swap"]');

  // ── Create pages ──
  // Base Token and Quote Token look identical, so each is found by its own heading
  dom.tokenField = function(heading) {
    // The nearest container holding more than the heading itself (some headings have an extra wrapper)
    return fieldWhere(heading, (node) => textOf(node) !== heading);
  };

  dom.tokenPickerTrigger = function(field) {
    return [...field.querySelectorAll("*")].find((el) => getComputedStyle(el).cursor === "pointer" && !el.closest("button")) || null;
  };

  dom.tokenDialogSearch = () => document.querySelector('[role="dialog"] input[placeholder*="Search by token"]');

  // A row's visible text shows the mint as "DezXA...PB263". That is checked before selecting,
  // so a look-alike token with the same name can't be picked.
  dom.tokenDialogRow = function(mint) {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const short = `${mint.slice(0, 5)}...${mint.slice(-5)}`;
    return [...dialog.querySelectorAll('button[aria-label^="Select "]')].find((button) => textOf(button.parentElement).includes(short)) || null;
  };

  dom.closeDialog = function() {
    const dialog = document.querySelector('[role="dialog"]');
    dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  };

  // The clickable "Estimated market price: 0.00000003 SOL per Bonk."
  dom.marketPriceButton = function(quote) {
    return buttonsIn(document).find((b) => outsideWidget(b) && new RegExp(`^[\\d.,]+ ${quote} per .+\\.$`).test(textOf(b))) || null;
  };

  dom.poolAlreadyExists = () => /pool with these settings already exists/i.test(document.body.innerText);

  qf.dom = dom;
  qf.WIDGET_ID = WIDGET_ID;
  qf.isOwnUi = isOwnUi;
})(MetAgent.qf);
