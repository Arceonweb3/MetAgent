/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Rules, Validation & Settings
   Pure logic (no DOM, no storage), covered by tests/quickfill.test.js.
   Meteora's own inputs can't be trusted to reject bad values (it turns
   -5 into 5), so nothing reaches the page without passing through here.
   Amounts stay decimal strings: a JS number would lose precision.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  qf.SETTINGS_KEY = MetAgent.KEYS.quickfill;
  qf.SETTINGS_VERSION = 1;
  qf.EXPORT_FORMAT = "metagent-quickfill";

  qf.SHAPES = ["Spot", "Curve", "Bid Ask"];
  qf.QUOTES = ["SOL", "USDC"];
  qf.DLMM_FEE_MODES = ["Quote", "Base + Quote"];
  qf.DAMM_COLLECTION_MODES = ["Base + Quote", "Quote", "Quote + Compounding"];
  qf.DAMM_FEE_MODES = ["Fixed", "Time Scheduler", "Market Cap Scheduler"];
  qf.SCHEDULER_TYPES = ["Linear", "Exponential"];
  qf.INITIAL_FEES = ["50", "99"];
  qf.COMPOUND_PERCENTS = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100"];

  // Read from Meteora's live create form. Re-checked against the real dropdown at fill time.
  qf.DLMM_FEE_BIN_STEPS = {
    "0.01": ["1", "5", "8", "10", "16", "80", "100"],
    "0.02": ["2", "5", "10", "80"],
    "0.03": ["2", "5", "10", "16", "80"],
    "0.04": ["4", "5", "10", "80", "100"],
    "0.05": ["8", "50", "80", "100"],
    "0.1": ["10", "50", "80", "100", "200", "250", "400"],
    "0.15": ["15", "75", "80", "100"],
    "0.2": ["20", "80", "100", "125", "250"],
    "0.25": ["25", "50", "80", "100", "125", "200", "250"],
    "0.3": ["30", "50", "100", "150", "200"],
    "0.4": ["50", "100", "160", "200", "400"],
    "0.5": ["50"],
    "0.6": ["80", "100"],
    "0.75": ["50", "75"],
    "0.8": ["80", "100", "160", "200"],
    "1": ["5", "20", "80", "100", "125", "200", "250", "400"],
    "1.5": ["125"],
    "2": ["20", "50", "80", "100", "200", "250", "400"],
    "2.5": ["125"],
    "3": ["20", "100"],
    "5": ["20", "50", "80", "100", "125", "200", "250", "400"],
    "6": ["300"],
    "10": ["125", "200", "250"],
  };
  qf.DLMM_BASE_FEES = Object.keys(qf.DLMM_FEE_BIN_STEPS).sort((a, b) => Number(a) - Number(b));

  qf.dammFeeTiers = function(feeMode) {
    return feeMode === "Market Cap Scheduler" ? ["1", "2", "4", "6"] : ["0.25", "0.3", "1", "2", "4", "6"];
  };

  // Meteora rule: Time Scheduler with a 50% initial fee removes "Quote + Compounding" from the form
  qf.dammInitialFees = function(strategy) {
    const compoundingOnTime = strategy.collection === "Quote + Compounding" && strategy.feeMode === "Time Scheduler";
    return compoundingOnTime ? ["99"] : qf.INITIAL_FEES;
  };

  // How many strategies each page can hold (it starts with one). Slot n uses hotkey n.
  qf.MAX_STRATEGIES = { dlmm: 5, createDlmm: 3, createDamm: 3 };
  // Strategy hotkeys: one per slot of the page with the most strategies
  qf.HOTKEY_SLOTS = Math.max(...Object.values(qf.MAX_STRATEGIES));

  // ── Routes ──
  qf.parseRoute = function(pathname) {
    const path = String(pathname || "").replace(/\/+$/, "");
    const pool = /^\/(dlmm|dammv2)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path);
    if (pool) return { kind: pool[1] === "dlmm" ? "dlmmPool" : "dammPool", pool: pool[2] };
    if (path === "/create/dlmm/standard") return { kind: "createDlmm" };
    if (path === "/create/dammv2/standard") return { kind: "createDamm" };
    if (/^\/create\/(dlmm|dammv2)\/[^/]+$/.test(path)) return { kind: "unsupportedCreate" };
    return null;
  };

  // ── Field validators: return an error message, or null when valid ──
  const PLAIN_NUMBER = /^\d+(\.\d+)?$/;
  const asText = (v) => (v === null || v === undefined ? "" : String(v).trim());
  qf.asText = asText; // also used by defaults.js

  function checkRange(value, min, max, maxDecimals) {
    const text = asText(value);
    if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 12.5";
    if ((text.split(".")[1] || "").length > maxDecimals) return `Use at most ${maxDecimals} decimals`;
    const n = Number(text);
    if (n < min || n > max) return `Must be between ${min} and ${max}`;
    return null;
  }

  qf.checkPercent = (v) => checkRange(v, 0, 100, 2);

  qf.checkDammPercent = function(v) {
    const error = checkRange(v, 0, 100, 2);
    if (error) return error;
    return Number(asText(v)) > 0 ? null : "Must be more than 0";
  };

  qf.checkSolAmount = function(v) {
    const text = asText(v);
    if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 0.5";
    if ((text.split(".")[1] || "").length > 9) return "SOL has at most 9 decimals";
    if (Number(text) > 10000000) return "That amount is too large";
    return null;
  };

  qf.checkPriceOffset = function(v) {
    const text = asText(v);
    if (!/^[+-]?\d+(\.\d{1,2})?$/.test(text)) return "Enter a percentage, like -5 or 2.5";
    const n = Number(text);
    return n < -50 || n > 50 ? "Must be between -50 and 50" : null;
  };

  qf.checkMint = (v) => (MetAgent.solana.isPublicKey(asText(v)) ? null : "Not a valid token address");

  // Never echoes the value back: a pasted secret must not end up in a message or in storage
  qf.checkWallet = function(v) {
    const text = asText(v);
    if (!text) return null;
    if (text.length > 44 || text.startsWith("[")) {
      return "This looks like a private key, so it was not saved. Only paste your public wallet address.";
    }
    return MetAgent.solana.isPublicKey(text) ? null : "Not a valid Solana wallet address";
  };

  qf.checkName = function(v) {
    const text = asText(v);
    if (!text) return "Enter a name";
    return text.length > 24 ? "Use at most 24 characters" : null;
  };

  const oneOf = (list) => (v) => (list.includes(v) ? null : "Choose an option");
  const isBool = (v) => (typeof v === "boolean" ? null : "Choose yes or no");

  // ── Strategies ──
  // Each validator returns { field: message }. An empty object means valid.
  const validators = {
    dlmm(s) {
      const errors = {
        name: qf.checkName(s.name),
        tokenPct: qf.checkPercent(s.tokenPct),
        solAmount: qf.checkSolAmount(s.solAmount),
        rangeDown: checkRange(s.rangeDown, 0, 99, 2),
        rangeUp: checkRange(s.rangeUp, 0, 2000, 2),
        shape: oneOf(qf.SHAPES)(s.shape),
        autoStart: isBool(s.autoStart),
      };
      if (!errors.rangeDown && !errors.rangeUp && Number(s.rangeDown) === 0 && Number(s.rangeUp) === 0) {
        errors.rangeUp = "Bottom and top can't both be 0";
      }
      return errors;
    },
    createDlmm(s) {
      const bins = qf.DLMM_FEE_BIN_STEPS[s.baseFee] || [];
      return {
        name: qf.checkName(s.name),
        quote: oneOf(qf.QUOTES)(s.quote),
        priceOffset: qf.checkPriceOffset(s.priceOffset),
        baseFee: oneOf(qf.DLMM_BASE_FEES)(s.baseFee),
        binStep: bins.includes(s.binStep) ? null : "Not available for this base fee",
        feeMode: oneOf(qf.DLMM_FEE_MODES)(s.feeMode),
        liquidityMining: isBool(s.liquidityMining),
      };
    },
    createDamm(s) {
      return {
        name: qf.checkName(s.name),
        quote: oneOf(qf.QUOTES)(s.quote),
        basePct: qf.checkPercent(s.basePct),
        collection: oneOf(qf.DAMM_COLLECTION_MODES)(s.collection),
        compoundPct: oneOf(qf.COMPOUND_PERCENTS)(s.compoundPct),
        feeMode: oneOf(qf.DAMM_FEE_MODES)(s.feeMode),
        schedulerType: oneOf(qf.SCHEDULER_TYPES)(s.schedulerType),
        initialFee: qf.dammInitialFees(s).includes(s.initialFee) ? null : "Compounding on Time Scheduler needs a 99% initial fee",
        feeTier: oneOf(qf.dammFeeTiers(s.feeMode))(s.feeTier),
        dynamicFee: isBool(s.dynamicFee),
      };
    },
  };

  qf.validateStrategy = function(kind, strategy) {
    const raw = validators[kind](strategy || {});
    const errors = {};
    for (const key of Object.keys(raw)) if (raw[key]) errors[key] = raw[key];
    return errors;
  };

  // Keeps the dependent fields valid after an edit, so a stale choice can't be saved
  qf.reconcileStrategy = function(kind, strategy) {
    const s = { ...strategy };
    if (kind === "createDlmm" && !(qf.DLMM_FEE_BIN_STEPS[s.baseFee] || []).includes(s.binStep)) s.binStep = "";
    if (kind === "createDamm") {
      if (!qf.dammFeeTiers(s.feeMode).includes(s.feeTier)) s.feeTier = "";
      if (!qf.dammInitialFees(s).includes(s.initialFee)) s.initialFee = "99";
    }
    return s;
  };

  // ── Strategy forms ──
  // The fields a strategy form shows, in order, for the current draft. Some fields only appear
  // for certain choices (compounding %, scheduler type, initial fee), so the list depends on the draft.
  // type: text | select | check. `percent` shows select options as "50%".
  const text = (name, label, hint) => ({ name, type: "text", label, hint: hint || "" });
  const select = (name, label, options, percent) => ({ name, type: "select", label, options, percent: !!percent });
  // wide: the field fills its whole row instead of half of it. description/warn: a note under the label
  const check = (name, label, wide, description, warn) => ({ name, type: "check", label, wide: !!wide, description: description || "", warn: !!warn });

  qf.AUTO_START_LABEL = "Auto-submit";

  qf.strategyFields = function(kind, d) {
    const draft = d || {};
    // The name field caps itself at 24 characters (maxlength), so it needs no hint. Hints name the
    // limits the validators above enforce, kept to one line under a half-width field.
    const fields = [text("name", "Name")];
    // Order is the form's: two per row, so related fields share a row (amounts, then the range)
    if (kind === "dlmm") {
      fields.push(
        select("shape", "Shape", qf.SHAPES),
        text("solAmount", "SOL amount"),
        text("tokenPct", "Token amount (%)"),
        text("rangeDown", "Range below (%)", "0–99"),
        text("rangeUp", "Range above (%)", "0–2000"),
        check("autoStart", qf.AUTO_START_LABEL, true, "You still approve in your wallet.", true),
      );
    } else if (kind === "createDlmm") {
      fields.push(
        select("quote", "Quote token", qf.QUOTES),
        text("priceOffset", "Price offset (%)"), // no hint: it would push the last row out of view; the error names the limits
        select("baseFee", "Base fee", qf.DLMM_BASE_FEES, true),
        select("binStep", "Bin step", qf.DLMM_FEE_BIN_STEPS[draft.baseFee] || []),
        select("feeMode", "Fee collection", qf.DLMM_FEE_MODES),
        check("liquidityMining", "Liquidity mining support", true),
      );
    } else if (kind === "createDamm") {
      fields.push(
        select("quote", "Quote token", qf.QUOTES),
        text("basePct", "Base token amount (%)", "% of balance; quote auto-fills."),
        select("collection", "Fee collection", qf.DAMM_COLLECTION_MODES),
      );
      if (draft.collection === "Quote + Compounding") fields.push(select("compoundPct", "Compounding", qf.COMPOUND_PERCENTS, true));
      fields.push(select("feeMode", "Base fee mode", qf.DAMM_FEE_MODES));
      if (draft.feeMode !== "Fixed") fields.push(select("schedulerType", "Scheduler type", qf.SCHEDULER_TYPES));
      if (draft.feeMode === "Time Scheduler") fields.push(select("initialFee", "Initial fee", qf.dammInitialFees(draft), true));
      fields.push(
        select("feeTier", "Base fee", qf.dammFeeTiers(draft.feeMode), true),
        check("dynamicFee", "Dynamic fee", true),
      );
    }
    return fields;
  };

  // ── Hotkeys ──
  // A hotkey without Alt or Ctrl/Cmd (a bare letter, or Shift + letter). Allowed, but it is skipped
  // while the cursor is in a text field (src/quickfill/hotkeys.js), so it can't eat typed characters.
  qf.isPlainHotkey = (hk) => !!hk && !hk.alt && !hk.ctrl;
  const PLAIN_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/;

  // The note shown under a plain hotkey in Settings, or null
  qf.hotkeyNote = (hk) => qf.isPlainHotkey(hk) ? "No Alt or Ctrl/Cmd: it won't fire while you type in a field" : null;

  // Keys Meteora itself uses (/ search, Cmd+E swap, Alt+T notifications)
  // Whether a key can be a hotkey on any page (the main window's too), or why not
  qf.checkKey = function(hk) {
    if (!hk || !/^[A-Za-z0-9]+$/.test(String(hk.code || ""))) return "Press a key";
    // Tab, Enter, Space, arrows… alone would break using the page itself
    if (qf.isPlainHotkey(hk) && !PLAIN_KEY.test(hk.code)) return "Without Alt or Ctrl/Cmd, use a letter or digit";
    return null;
  };

  qf.checkHotkey = function(hk, others) {
    const keyError = qf.checkKey(hk);
    if (keyError) return keyError;
    if (hk.ctrl && !hk.alt && hk.code === "KeyE") return "Meteora uses this for Swap";
    if (hk.alt && !hk.ctrl && hk.code === "KeyT") return "Meteora uses this for notifications";
    return (others || []).some((other) => MetAgent.hotkey.same(other, hk)) ? "Another strategy hotkey already uses this" : null;
  };

  // ── Pool sides ──
  // Which side is "the token" and which is SOL, by mint, so a flipped SOL-X pool fills correctly.
  // `trustedQuotes` is a Set of quote mints (SOL, USDC, ...).
  qf.poolSides = function(info, trustedQuotes) {
    const { tokenX, tokenY } = info;
    const wsol = MetAgent.MINTS.WSOL;
    const solSide = tokenX.mint === wsol ? tokenX : tokenY.mint === wsol ? tokenY : null;
    let tokenSide;
    if (solSide) {
      tokenSide = solSide === tokenX ? tokenY : tokenX;
    } else {
      const xIsQuote = trustedQuotes.has(tokenX.mint);
      const yIsQuote = trustedQuotes.has(tokenY.mint);
      tokenSide = xIsQuote && !yIsQuote ? tokenY : tokenX;
    }
    return { tokenSide, solSide };
  };

  // ── Amounts ──
  // Applies a +/- % to a decimal price string without losing digits (prices can be 0.00000003...)
  qf.applyOffset = function(price, offset) {
    const text = String(price).replace(/,/g, "").trim();
    if (!PLAIN_NUMBER.test(text) || qf.checkPriceOffset(offset)) return null;
    const decimals = (text.split(".")[1] || "").length;
    const scaled = BigInt(text.replace(".", ""));
    const factor = BigInt(Math.round((100 + Number(offset)) * 100)); // 100% = 10000
    return MetAgent.solana.rawToDecimal(((scaled * factor) / 10000n).toString(), decimals);
  };

  // The price in Meteora's market-price button ("0.003256 SOL per JUP." → "0.003256"), or null.
  // It is exactly what the button enters into Initial Price (checked on the live page).
  qf.marketPriceOf = function(text) {
    const match = /^([\d.,]+) \S+ per .+\.$/.exec(String(text || "").trim());
    const price = match ? match[1].replace(/,/g, "") : "";
    return PLAIN_NUMBER.test(price) && Number(price) > 0 ? price : null;
  };

  // Compares a filled amount ("12,345.50") with the wanted one ("12345.5")
  qf.sameAmount = function(shown, wanted) {
    const clean = (v) => {
      const text = String(v).replace(/,/g, "").trim();
      if (!text) return "";
      const [whole, fraction = ""] = text.split(".");
      const trimmedFraction = fraction.replace(/0+$/, "");
      const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
      return trimmedFraction ? `${trimmedWhole}.${trimmedFraction}` : trimmedWhole;
    };
    return clean(shown) === clean(wanted);
  };

  // A range value snaps to a bin, so "close" is correct: within 1.5 bins of the target, measured as a
  // price ratio (1000 became 991.84 on a pool with bin step 80: 0.94 bins). A 0.01 difference is the
  // page's rounding. Unknown bin step: 1% bins, so a fill stops with an error rather than keep a
  // range that is wrong (with fixed points, −3% counted as set while the field still showed 0%).
  qf.RANGE_SNAP_BINS = 1.5;
  qf.rangeWithinSnap = function(shown, wanted, binStep) {
    const n = parseFloat(String(shown).replace(/[%,]/g, ""));
    if (!Number.isFinite(n) || !Number.isFinite(wanted)) return false;
    if (Math.abs(n - wanted) <= 0.01) return true;
    if (n <= -100 || wanted <= -100) return false;
    const step = Number(binStep) > 0 ? Number(binStep) : 100;
    return Math.abs(Math.log((100 + n) / (100 + wanted))) <= qf.RANGE_SNAP_BINS * Math.log1p(step / 10000);
  };

  // ── Safety ──
  // The runner must never submit, connect, swap or lock. Every click passes through this.
  const FORBIDDEN_EXACT = /^(create position|create pool|create|connect wallet|wallet not connected|add liquidity|add position|add|swap|deposit|withdraw|now|custom|max)$/i;
  const FORBIDDEN_ANYWHERE = /permanently lock|start time|go to pool|ape in|sign |confirm/i;

  qf.isForbiddenControl = function(label) {
    const text = String(label || "").replace(/\s+/g, " ").trim();
    return FORBIDDEN_EXACT.test(text) || FORBIDDEN_ANYWHERE.test(text);
  };

  // Auto-start (a strategy's opt-in, pool pages only): the one control besides safeClick's that may be
  // clicked, through dom.startPosition only. Exact labels of the position form's own submit button;
  // anything else, including a wallet, swap, lock or confirm control, is refused.
  const START_EXACT = /^(add liquidity|add position|create position|deposit)$/i;

  qf.isStartControl = function(label) {
    const text = String(label || "").replace(/\s+/g, " ").trim();
    return START_EXACT.test(text) && !FORBIDDEN_ANYWHERE.test(text);
  };
})(MetAgent.qf);
