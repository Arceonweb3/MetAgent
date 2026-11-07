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
  qf.SETTINGS_KEY = "metagent_quickfill";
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

  // Which strategies each page has. Slot n uses hotkey n.
  qf.STRATEGY_COUNTS = { dlmm: 5, createDlmm: 3, createDamm: 3 };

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
        rangeUp: checkRange(s.rangeUp, 0, 1000, 2),
        shape: oneOf(qf.SHAPES)(s.shape),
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
  const check = (name, label) => ({ name, type: "check", label });

  qf.strategyFields = function(kind, d) {
    const draft = d || {};
    const fields = [text("name", "Name", "Shown in the strategy window. Up to 24 characters.")];
    if (kind === "dlmm") {
      fields.push(
        text("tokenPct", "Token amount (% of your balance)", "0 leaves the token side empty."),
        text("solAmount", "SOL amount"),
        text("rangeDown", "Range below price (%)", "0 to 99."),
        text("rangeUp", "Range above price (%)", "0 to 1000. Meteora snaps both to the nearest bin."),
        select("shape", "Shape", qf.SHAPES),
      );
    } else if (kind === "createDlmm") {
      fields.push(
        select("quote", "Quote token", qf.QUOTES),
        text("priceOffset", "Initial price offset (%)", "Starts from Meteora's market price. 0 uses it unchanged."),
        select("baseFee", "Base fee", qf.DLMM_BASE_FEES, true),
        select("binStep", "Bin step", qf.DLMM_FEE_BIN_STEPS[draft.baseFee] || []),
        select("feeMode", "Fee collection", qf.DLMM_FEE_MODES),
        check("liquidityMining", "Liquidity mining support"),
      );
    } else if (kind === "createDamm") {
      fields.push(
        select("quote", "Quote token", qf.QUOTES),
        text("basePct", "Base token amount (% of your balance)", "The quote amount fills automatically. Initial price uses Meteora's market price."),
        select("collection", "Fee collection", qf.DAMM_COLLECTION_MODES),
      );
      if (draft.collection === "Quote + Compounding") fields.push(select("compoundPct", "Compounding", qf.COMPOUND_PERCENTS, true));
      fields.push(select("feeMode", "Base fee mode", qf.DAMM_FEE_MODES));
      if (draft.feeMode !== "Fixed") fields.push(select("schedulerType", "Scheduler type", qf.SCHEDULER_TYPES));
      if (draft.feeMode === "Time Scheduler") fields.push(select("initialFee", "Initial fee", qf.dammInitialFees(draft), true));
      fields.push(
        select("feeTier", "Base fee", qf.dammFeeTiers(draft.feeMode), true),
        check("dynamicFee", "Dynamic fee"),
      );
    }
    return fields;
  };

  // ── Hotkeys ──
  const defaultHotkey = (n) => ({ code: `Digit${n}`, keyChar: "", alt: true, ctrl: false, shift: false, label: `Alt + ${n}` });

  qf.hotkeyLabel = function(e) {
    const parts = [];
    if (e.ctrlKey || e.metaKey || e.ctrl) parts.push("Ctrl");
    if (e.altKey || e.alt) parts.push("Alt");
    if (e.shiftKey || e.shift) parts.push("Shift");
    const code = String(e.code || "");
    parts.push(code.replace(/^Key/, "").replace(/^Digit/, ""));
    return parts.join(" + ");
  };

  // Keys Meteora itself uses (/ search, Cmd+E swap, Alt+T notifications)
  qf.checkHotkey = function(hk, others) {
    if (!hk || !/^[A-Za-z0-9]+$/.test(String(hk.code || ""))) return "Press a key";
    if (!hk.alt && !hk.ctrl) return "Include Alt or Ctrl/Cmd, so normal typing can't trigger it";
    if (hk.ctrl && !hk.alt && hk.code === "KeyE") return "Meteora uses this for Swap";
    if (hk.alt && !hk.ctrl && hk.code === "KeyT") return "Meteora uses this for notifications";
    const same = (other) => other.code === hk.code && !!other.alt === !!hk.alt && !!other.ctrl === !!hk.ctrl && !!other.shift === !!hk.shift;
    return (others || []).some(same) ? "Another strategy hotkey already uses this" : null;
  };

  // ── Defaults ──
  qf.defaultStrategies = function(kind) {
    if (kind === "dlmm") {
      return [
        { name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot" },
        { name: "Spot wide", tokenPct: "0", solAmount: "0.1", rangeDown: "30", rangeUp: "30", shape: "Spot" },
        { name: "Curve", tokenPct: "0", solAmount: "0.1", rangeDown: "15", rangeUp: "15", shape: "Curve" },
        { name: "Bid Ask", tokenPct: "0", solAmount: "0.1", rangeDown: "30", rangeUp: "10", shape: "Bid Ask" },
        { name: "Sell into pump", tokenPct: "100", solAmount: "0", rangeDown: "0", rangeUp: "50", shape: "Bid Ask" },
      ];
    }
    if (kind === "createDlmm") {
      const base = { quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false };
      return [
        { ...base, name: "1% / 100", baseFee: "1", binStep: "100" },
        { ...base, name: "2% / 200", baseFee: "2", binStep: "200" },
        { ...base, name: "5% / 250", baseFee: "5", binStep: "250" },
      ];
    }
    const base = {
      quote: "SOL", basePct: "100", collection: "Base + Quote", compoundPct: "50",
      schedulerType: "Linear", initialFee: "50", dynamicFee: false,
    };
    return [
      { ...base, name: "Fixed 1%", feeMode: "Fixed", feeTier: "1" },
      { ...base, name: "Time 50%", feeMode: "Time Scheduler", feeTier: "2" },
      { ...base, name: "Market cap", feeMode: "Market Cap Scheduler", feeTier: "2" },
    ];
  };

  qf.defaultSettings = function() {
    return {
      version: qf.SETTINGS_VERSION,
      wallet: "",
      autoTickRisk: false,
      dammAutoFill: true,
      dammPercent: "100",
      hotkeys: [1, 2, 3, 4, 5].map(defaultHotkey),
      dlmm: qf.defaultStrategies("dlmm"),
      createDlmm: qf.defaultStrategies("createDlmm"),
      createDamm: qf.defaultStrategies("createDamm"),
    };
  };

  // Copies only the fields a strategy has, so unknown or hostile keys can't reach storage
  function pickStrategy(kind, input) {
    const template = qf.defaultStrategies(kind)[0];
    const out = {};
    for (const key of Object.keys(template)) {
      const value = input?.[key];
      if (typeof template[key] === "boolean") out[key] = value;
      else out[key] = typeof value === "number" || typeof value === "string" ? asText(value) : "";
    }
    return out;
  }

  // Lenient: used on load, so one bad stored value falls back to its default instead of losing the rest
  qf.sanitizeSettings = function(input) {
    const defaults = qf.defaultSettings();
    if (!input || typeof input !== "object") return defaults;
    const out = { ...defaults };
    if (typeof input.wallet === "string" && input.wallet.trim() && !qf.checkWallet(input.wallet)) out.wallet = input.wallet.trim();
    if (typeof input.autoTickRisk === "boolean") out.autoTickRisk = input.autoTickRisk;
    if (typeof input.dammAutoFill === "boolean") out.dammAutoFill = input.dammAutoFill;
    if (!qf.checkDammPercent(input.dammPercent)) out.dammPercent = asText(input.dammPercent);

    for (const kind of Object.keys(qf.STRATEGY_COUNTS)) {
      const list = Array.isArray(input[kind]) ? input[kind] : [];
      out[kind] = defaults[kind].map((fallback, i) => {
        const picked = pickStrategy(kind, list[i]);
        return Object.keys(qf.validateStrategy(kind, picked)).length ? fallback : picked;
      });
    }

    if (Array.isArray(input.hotkeys)) {
      const accepted = [];
      out.hotkeys = defaults.hotkeys.map((fallback, i) => {
        const raw = input.hotkeys[i] || {};
        const hk = {
          code: String(raw.code || ""), keyChar: "", alt: !!raw.alt, ctrl: !!raw.ctrl, shift: !!raw.shift,
          label: qf.hotkeyLabel({ code: raw.code, alt: raw.alt, ctrl: raw.ctrl, shift: raw.shift }),
        };
        const chosen = qf.checkHotkey(hk, accepted) ? fallback : hk;
        accepted.push(chosen);
        return chosen;
      });
    }
    return out;
  };

  // ── Backup files ──
  qf.exportSettings = function(settings) {
    return JSON.stringify({ format: qf.EXPORT_FORMAT, ...settings, version: qf.SETTINGS_VERSION }, null, 2);
  };

  // Strict: a file is all-or-nothing, so an invalid one changes nothing.
  // Returns { settings } or { error }.
  qf.parseImport = function(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: "This file isn't valid JSON." };
    }
    if (!data || typeof data !== "object" || data.format !== qf.EXPORT_FORMAT) return { error: "This isn't a MetAgent Quick Fill backup." };
    if (data.version !== qf.SETTINGS_VERSION) return { error: "This backup is from an unsupported version." };
    return qf.checkImportedSettings(data);
  };

  // Strict check of a parsed Quick Fill settings object (the format/version marker is checked by the caller).
  // Also used by the full backup file (src/settings/backup.js). Returns { settings } or { error }.
  qf.checkImportedSettings = function(data) {
    if (!data || typeof data !== "object") return { error: "This backup has no Quick Fill settings." };
    const walletError = qf.checkWallet(data.wallet);
    if (walletError) return { error: walletError };
    if (qf.checkDammPercent(data.dammPercent)) return { error: "The DAMM percentage in this file is invalid." };
    if (typeof data.autoTickRisk !== "boolean" || typeof data.dammAutoFill !== "boolean") return { error: "This backup has invalid options." };

    for (const kind of Object.keys(qf.STRATEGY_COUNTS)) {
      const list = data[kind];
      if (!Array.isArray(list) || list.length !== qf.STRATEGY_COUNTS[kind]) return { error: "This backup has the wrong number of strategies." };
      for (const strategy of list) {
        const errors = qf.validateStrategy(kind, pickStrategy(kind, strategy));
        const field = Object.keys(errors)[0];
        if (field) return { error: `Invalid value for "${field}" in this backup.` };
      }
    }

    if (!Array.isArray(data.hotkeys) || data.hotkeys.length !== 5) return { error: "This backup has invalid hotkeys." };
    const seen = [];
    for (const raw of data.hotkeys) {
      const hk = { code: raw?.code, alt: !!raw?.alt, ctrl: !!raw?.ctrl, shift: !!raw?.shift };
      if (qf.checkHotkey(hk, seen)) return { error: "This backup has invalid hotkeys." };
      seen.push(hk);
    }
    return { settings: qf.sanitizeSettings(data) };
  };

  // ── Pool sides ──
  // Which side is "the token" and which is SOL, by mint, so a flipped SOL-X pool fills correctly.
  // `trustedQuotes` is a Set of quote mints (SOL, USDC, ...).
  qf.poolSides = function(info, trustedQuotes) {
    const { tokenX, tokenY } = info;
    const wsol = MetAgent.solana.WSOL_MINT;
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

  // A range value snaps to the nearest bin, so "close" is correct. How close depends on bin
  // size and distance: -99 stayed -99, 1000 became 991.84 on a pool with bin step 80.
  qf.rangeWithinSnap = function(shown, wanted) {
    const n = parseFloat(String(shown).replace(/[%,]/g, ""));
    if (!Number.isFinite(n)) return false;
    return Math.abs(n - wanted) <= 5 + 0.05 * Math.abs(wanted);
  };

  // ── Safety ──
  // The runner must never submit, connect, swap or lock. Every click passes through this.
  const FORBIDDEN_EXACT = /^(create position|create pool|create|connect wallet|wallet not connected|add liquidity|add|swap|deposit|withdraw|now|custom|max)$/i;
  const FORBIDDEN_ANYWHERE = /permanently lock|start time|go to pool|ape in|sign |confirm/i;

  qf.isForbiddenControl = function(label) {
    const text = String(label || "").replace(/\s+/g, " ").trim();
    return FORBIDDEN_EXACT.test(text) || FORBIDDEN_ANYWHERE.test(text);
  };
})(MetAgent.qf);
