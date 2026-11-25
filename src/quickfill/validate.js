/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Shared Rules, Validation & Strategy Union
   Pure logic (no DOM, no storage), covered by tests/quickfill.test.js.
   Strategy-kind union:
     Meteora (Solana): dlmm, createDlmm, createDamm
     Delta   (EVM):    ladder, createPool
   Amounts stay decimal strings: a JS number would lose precision.
   ────────────────────────────────────────────────────────────── */

import { KEYS } from "../shared/protocol.js";
import { MINTS } from "../shared/pools.js";
import { isPublicKey, rawToDecimal } from "../shared/solana.js";
import { isEvmAddress } from "../shared/evm.js";
import { same as sameHotkey } from "../shared/hotkey.js";

export const SETTINGS_KEY = KEYS.quickfill;
export const DELTA_SETTINGS_KEY = KEYS.quickfillDelta;
export const SETTINGS_VERSION = 1;
export const EXPORT_FORMAT = "metagent-quickfill";

export const WIDGET_ID = "metagent-qf";
// Never look inside our own windows (Settings has look-alike labels such as "Base fee" and "50%").
const OWN_UI = ".metagent-root, metagent-host";
export const isOwnUi = (el) => !!el?.closest?.(OWN_UI);

// ── Meteora constants ──
export const SHAPES = ["Spot", "Curve", "Bid Ask"];
const QUOTES = ["SOL", "USDC"];
const DLMM_FEE_MODES = ["Quote", "Base + Quote"];
const DAMM_COLLECTION_MODES = ["Base + Quote", "Quote", "Quote + Compounding"];
const DAMM_FEE_MODES = ["Fixed", "Time Scheduler", "Market Cap Scheduler"];
const SCHEDULER_TYPES = ["Linear", "Exponential"];
const INITIAL_FEES = ["50", "99"];
const COMPOUND_PERCENTS = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100"];

// Read from Meteora's live create form. Re-checked against the real dropdown at fill time.
const DLMM_FEE_BIN_STEPS = {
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
export const DLMM_BASE_FEES = Object.keys(DLMM_FEE_BIN_STEPS).sort((a, b) => Number(a) - Number(b));

export function dammFeeTiers(feeMode) {
  return feeMode === "Market Cap Scheduler" ? ["1", "2", "4", "6"] : ["0.25", "0.3", "1", "2", "4", "6"];
}

// Meteora rule: Time Scheduler with a 50% initial fee removes "Quote + Compounding" from the form
export function dammInitialFees(strategy) {
  const compoundingOnTime = strategy.collection === "Quote + Compounding" && strategy.feeMode === "Time Scheduler";
  return compoundingOnTime ? ["99"] : INITIAL_FEES;
}

// ── Delta constants ──
const DELTA_SHAPES = Object.freeze(["Spot", "Curve", "Bid-Ask"]);
const DELTA_QUOTES = Object.freeze(["ETH", "USD"]);
const DELTA_QUOTE_LABELS = Object.freeze({
  ETH: "Native (ETH / BNB / HYPE)",
  USD: "USD (USDG / USDC / USDT)",
});
const DELTA_CREATE_FEE_TIERS = Object.freeze(["0.05", "0.3", "1", "2", "3", "4"]);

// How many strategies each workflow holds (starts with one). Slot n uses hotkey n.
export const METEORA_STRATEGY_KINDS = Object.freeze(["dlmm", "createDlmm", "createDamm"]);
export const DELTA_STRATEGY_KINDS = Object.freeze(["ladder", "createPool"]);
export const MAX_STRATEGIES = Object.freeze({
  dlmm: 5,
  createDlmm: 3,
  createDamm: 3,
  ladder: 5,
  createPool: 3,
});
// Strategy hotkeys: one shared set (Alt+1..5) for whichever site is active
export const HOTKEY_SLOTS = Math.max(...Object.values(MAX_STRATEGIES));

// ── Routes: Meteora ──
export function parseRoute(pathname) {
  const path = String(pathname || "").replace(/\/+$/, "");
  const pool = /^\/(dlmm|dammv2)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path);
  if (pool) return { kind: pool[1] === "dlmm" ? "dlmmPool" : "dammPool", pool: pool[2] };
  if (path === "/create/dlmm/standard") return { kind: "createDlmm" };
  if (path === "/create/dammv2/standard") return { kind: "createDamm" };
  if (/^\/create\/(dlmm|dammv2)\/[^/]+$/.test(path)) return { kind: "unsupportedCreate" };
  return null;
}

// ── Routes: Delta Liquidity (deltaliquidity.app) ──
const DELTA_PREFIX_TO_CHAIN = Object.freeze({
  base: "base",
  bnb: "bsc",
  bsc: "bsc",
  arc: "arc",
  elysium: "elysium",
});

export function parseDeltaRoute(pathname, search = "") {
  const path = String(pathname || "").replace(/\/+$/, "");
  const params = new URLSearchParams(String(search || ""));

  const tokenMatch = /^\/(?:(base|bnb|bsc|arc|elysium)\/)?pools\/(0x[0-9a-fA-F]{40})$/i.exec(path);
  if (tokenMatch) {
    const prefix = tokenMatch[1]?.toLowerCase() || "";
    const chain = prefix ? DELTA_PREFIX_TO_CHAIN[prefix] : "robinhood";
    const token = tokenMatch[2];
    if (params.get("create") === "1") return { kind: "createPool", chain, token };
    const mode = (params.get("mode") || "").toLowerCase();
    if (mode === "limit" || mode === "swap") return { kind: "unsupported", reason: mode, chain, token };
    const pool = params.get("v4pool") || params.get("pool") || null;
    return { kind: "ladder", chain, token, pool };
  }

  if (/^\/(?:(?:base|bnb|bsc|arc|elysium)\/)?stakes(?:\/|$)/i.test(path)) {
    return { kind: "unsupported", reason: "stakes" };
  }

  return null;
}

// ── Field validators: return an error message, or null when valid ──
const PLAIN_NUMBER = /^\d+(\.\d+)?$/;
const PLAIN_INTEGER = /^\d+$/;
export const asText = (v) => (v === null || v === undefined ? "" : String(v).trim());

function checkRange(value, min, max, maxDecimals) {
  const text = asText(value);
  if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 12.5";
  if ((text.split(".")[1] || "").length > maxDecimals) return `Use at most ${maxDecimals} decimals`;
  const n = Number(text);
  if (n < min || n > max) return `Must be between ${min} and ${max}`;
  return null;
}

export const checkPercent = (v) => checkRange(v, 0, 100, 2);

export function checkDammPercent(v) {
  const error = checkRange(v, 0, 100, 2);
  if (error) return error;
  return Number(asText(v)) > 0 ? null : "Must be more than 0";
}

export function checkSolAmount(v) {
  const text = asText(v);
  if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 0.5";
  if ((text.split(".")[1] || "").length > 9) return "SOL has at most 9 decimals";
  if (Number(text) > 10000000) return "That amount is too large";
  return null;
}

function checkBins(v) {
  const text = asText(v);
  if (!PLAIN_INTEGER.test(text)) return "Enter a whole number, like 20";
  const n = Number(text);
  if (n < 1 || n > 100) return "Must be between 1 and 100";
  return null;
}

function checkQuoteAmount(v) {
  const text = asText(v);
  if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 0.05";
  if ((text.split(".")[1] || "").length > 18) return "Use at most 18 decimals";
  if (Number(text) > 10000000) return "That amount is too large";
  return null;
}

function checkPriceOffset(v) {
  const text = asText(v);
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(text)) return "Enter a percentage, like -5 or 2.5";
  const n = Number(text);
  return n < -50 || n > 50 ? "Must be between -50 and 50" : null;
}

export const checkMint = (v) => (isPublicKey(asText(v)) ? null : "Not a valid token address");

// Public EVM 0x wallet validator. Never echoes the input back: blocks 64-hex private keys and seed phrases.
export function checkEvmWallet(v) {
  const text = asText(v);
  if (!text) return null;
  if (
    text.includes(" ") ||
    text.startsWith("[") ||
    /^(0x)?[0-9a-fA-F]{64}$/.test(text) ||
    text.length > 42
  ) {
    return "This looks like a private key or seed phrase, so it was not saved. Only paste your public 0x wallet address.";
  }
  return isEvmAddress(text) ? null : "Not a valid EVM wallet address (0x…)";
}

// Venue-aware public wallet validator (default "meteora" = Solana; "delta" = EVM 0x).
// Never echoes the value back: a pasted secret must never end up in a message or in storage.
export function checkWallet(v, venue = "meteora") {
  if (venue === "delta") return checkEvmWallet(v);
  const text = asText(v);
  if (!text) return null;
  if (text.length > 44 || text.startsWith("[") || text.includes(" ")) {
    return "This looks like a private key or seed phrase, so it was not saved. Only paste your public wallet address.";
  }
  return isPublicKey(text) ? null : "Not a valid Solana wallet address";
}

function checkName(v) {
  const text = asText(v);
  if (!text) return "Enter a name";
  return text.length > 24 ? "Use at most 24 characters" : null;
}

const oneOf = (list) => (v) => (list.includes(v) ? null : "Choose an option");
const isBool = (v) => (typeof v === "boolean" ? null : "Choose yes or no");

// ── Strategies (all 5 kinds) ──
const validators = {
  dlmm(s) {
    const errors = {
      name: checkName(s.name),
      tokenPct: checkPercent(s.tokenPct),
      solAmount: checkSolAmount(s.solAmount),
      rangeDown: checkRange(s.rangeDown, 0, 99, 2),
      rangeUp: checkRange(s.rangeUp, 0, 2000, 2),
      shape: oneOf(SHAPES)(s.shape),
      autoStart: isBool(s.autoStart),
    };
    if (!errors.rangeDown && !errors.rangeUp && Number(s.rangeDown) === 0 && Number(s.rangeUp) === 0) {
      errors.rangeUp = "Bottom and top can't both be 0";
    }
    return errors;
  },
  createDlmm(s) {
    const bins = DLMM_FEE_BIN_STEPS[s.baseFee] || [];
    return {
      name: checkName(s.name),
      quote: oneOf(QUOTES)(s.quote),
      priceOffset: checkPriceOffset(s.priceOffset),
      baseFee: oneOf(DLMM_BASE_FEES)(s.baseFee),
      binStep: bins.includes(s.binStep) ? null : "Not available for this base fee",
      feeMode: oneOf(DLMM_FEE_MODES)(s.feeMode),
      liquidityMining: isBool(s.liquidityMining),
    };
  },
  createDamm(s) {
    const compoundingOnTime = s.collection === "Quote + Compounding" && s.feeMode === "Time Scheduler";
    return {
      name: checkName(s.name),
      quote: oneOf(QUOTES)(s.quote),
      basePct: checkPercent(s.basePct),
      collection: oneOf(DAMM_COLLECTION_MODES)(s.collection),
      compoundPct: oneOf(COMPOUND_PERCENTS)(s.compoundPct),
      feeMode: oneOf(DAMM_FEE_MODES)(s.feeMode),
      schedulerType: oneOf(SCHEDULER_TYPES)(s.schedulerType),
      initialFee: dammInitialFees(s).includes(s.initialFee)
        ? null
        : (compoundingOnTime ? "Compounding on Time Scheduler needs a 99% initial fee" : "Choose an option"),
      feeTier: oneOf(dammFeeTiers(s.feeMode))(s.feeTier),
      dynamicFee: isBool(s.dynamicFee),
    };
  },
  ladder(s) {
    const errors = {
      name: checkName(s.name),
      shape: oneOf(DELTA_SHAPES)(s.shape),
      bins: checkBins(s.bins),
      quoteAmount: checkQuoteAmount(s.quoteAmount),
      tokenPct: checkPercent(s.tokenPct),
      rangeDown: checkRange(s.rangeDown, 0, 99, 2),
      rangeUp: checkRange(s.rangeUp, 0, 2000, 2),
      autoStart: isBool(s.autoStart),
    };
    if (!errors.rangeDown && !errors.rangeUp && Number(s.rangeDown) === 0 && Number(s.rangeUp) === 0) {
      errors.rangeUp = "Bottom and top can't both be 0";
    }
    return errors;
  },
  createPool(s) {
    return {
      name: checkName(s.name),
      quote: oneOf(DELTA_QUOTES)(s.quote),
      feeTier: oneOf(DELTA_CREATE_FEE_TIERS)(s.feeTier),
      priceOffset: checkPriceOffset(s.priceOffset),
    };
  },
};

export function validateStrategy(kind, strategy) {
  const fn = validators[kind];
  if (!fn) return { kind: "Unknown strategy type" };
  const raw = fn(strategy || {});
  const errors = {};
  for (const key of Object.keys(raw)) if (raw[key]) errors[key] = raw[key];
  return errors;
}

// Keeps dependent fields valid after an edit, so a stale choice can't be saved
export function reconcileStrategy(kind, strategy) {
  const s = { ...strategy };
  if (kind === "createDlmm" && !(DLMM_FEE_BIN_STEPS[s.baseFee] || []).includes(s.binStep)) s.binStep = "";
  if (kind === "createDamm") {
    if (!dammFeeTiers(s.feeMode).includes(s.feeTier)) s.feeTier = "";
    if (!dammInitialFees(s).includes(s.initialFee)) s.initialFee = "99";
  }
  return s;
}

// ── Strategy forms ──
const textField = (name, label, hint) => ({ name, type: "text", label, hint: hint || "" });
const selectField = (name, label, options, opts = false) => {
  const { percent = false, labelOf = null } = typeof opts === "boolean" ? { percent: opts } : (opts || {});
  return { name, type: "select", label, options, percent: !!percent, labelOf };
};
const checkField = (name, label, wide, description, warn) => ({
  name, type: "check", label, wide: !!wide, description: description || "", warn: !!warn,
});

export const AUTO_START_LABEL = "Auto-submit";

export function strategyFields(kind, d) {
  const draft = d || {};
  const fields = [textField("name", "Name")];
  if (kind === "dlmm") {
    fields.push(
      selectField("shape", "Shape", SHAPES),
      textField("solAmount", "SOL amount"),
      textField("tokenPct", "Token amount (%)"),
      textField("rangeDown", "Range below (%)", "0–99"),
      textField("rangeUp", "Range above (%)", "0–2000"),
      checkField("autoStart", AUTO_START_LABEL, true, "You still approve in your wallet.", true),
    );
  } else if (kind === "createDlmm") {
    fields.push(
      selectField("quote", "Quote token", QUOTES),
      textField("priceOffset", "Price offset (%)"),
      selectField("baseFee", "Base fee", DLMM_BASE_FEES, true),
      selectField("binStep", "Bin step", DLMM_FEE_BIN_STEPS[draft.baseFee] || []),
      selectField("feeMode", "Fee collection", DLMM_FEE_MODES),
      checkField("liquidityMining", "Liquidity mining support", true),
    );
  } else if (kind === "createDamm") {
    fields.push(
      selectField("quote", "Quote token", QUOTES),
      textField("basePct", "Base token amount (%)", "% of balance; quote auto-fills."),
      selectField("collection", "Fee collection", DAMM_COLLECTION_MODES),
    );
    if (draft.collection === "Quote + Compounding") fields.push(selectField("compoundPct", "Compounding", COMPOUND_PERCENTS, true));
    fields.push(selectField("feeMode", "Base fee mode", DAMM_FEE_MODES));
    if (draft.feeMode !== "Fixed") fields.push(selectField("schedulerType", "Scheduler type", SCHEDULER_TYPES));
    if (draft.feeMode === "Time Scheduler") fields.push(selectField("initialFee", "Initial fee", dammInitialFees(draft), true));
    fields.push(
      selectField("feeTier", "Base fee", dammFeeTiers(draft.feeMode), true),
      checkField("dynamicFee", "Dynamic fee", true),
    );
  } else if (kind === "ladder") {
    fields.push(
      selectField("shape", "Shape", DELTA_SHAPES),
      textField("bins", "Bins", "1–100 (capped at 40 on Base, BNB, Arc & Elysium)"),
      textField("quoteAmount", "Quote amount (Native / USD)"),
      textField("tokenPct", "Token amount (%)", "% of wallet balance"),
      textField("rangeDown", "Range below (%)", "0–99"),
      textField("rangeUp", "Range above (%)", "0–2000"),
      checkField("autoStart", AUTO_START_LABEL, true, "You still approve in your wallet.", true),
    );
  } else if (kind === "createPool") {
    fields.push(
      selectField("quote", "Quote token", DELTA_QUOTES, { labelOf: (v) => DELTA_QUOTE_LABELS[v] || v }),
      selectField("feeTier", "Fee tier", DELTA_CREATE_FEE_TIERS, { percent: true }),
      textField("priceOffset", "Starting price offset (%)", "-50 to +50 (optional)"),
    );
  }
  return fields;
}

// ── Hotkeys (one shared strategy hotkey set for Meteora + Delta) ──
export const isPlainHotkey = (hk) => !!hk && !hk.alt && !hk.ctrl;
const PLAIN_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/;

export const hotkeyNote = (hk) => (isPlainHotkey(hk) ? "No Alt or Ctrl/Cmd: it won't fire while you type in a field" : null);

export function checkKey(hk) {
  if (!hk || !/^[A-Za-z0-9]+$/.test(String(hk.code || ""))) return "Press a key";
  if (isPlainHotkey(hk) && !PLAIN_KEY.test(hk.code)) return "Without Alt or Ctrl/Cmd, use a letter or digit";
  return null;
}

// Reserves Meteora's own shortcuts (Cmd+E Swap, Alt+T notifications) and Delta's (Cmd+K Search)
export function checkHotkey(hk, others) {
  const keyError = checkKey(hk);
  if (keyError) return keyError;
  if (hk.ctrl && !hk.alt && hk.code === "KeyE") return "Meteora uses this for Swap";
  if (hk.alt && !hk.ctrl && hk.code === "KeyT") return "Meteora uses this for notifications";
  if (hk.ctrl && !hk.alt && hk.code === "KeyK") return "Delta uses this for Search";
  return (others || []).some((other) => sameHotkey(other, hk)) ? "Another strategy hotkey already uses this" : null;
}

// ── Pool sides (Meteora) ──
export function poolSides(info, trustedQuotes) {
  const { tokenX, tokenY } = info;
  const wsol = MINTS.WSOL;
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
}

// ── Deposit field picker (Delta) ──
// Matches the pool's base `tokenSymbol` first so quote-vs-quote pairs (e.g. WETH/USDC) never swap.
export function pickDepositFields(fields, tokenSymbol, quoteSymbols) {
  const list = Array.isArray(fields) ? fields : [];
  if (!list.length) return { quoteField: null, tokenField: null };
  const matchOne = (candidates, symbols) => {
    const wanted = (Array.isArray(symbols) ? symbols : [symbols]).filter(Boolean).map((s) => String(s).toUpperCase());
    for (const sym of wanted) {
      const hit = candidates.find((f) => {
        const lbl = String(f?.label || "").toUpperCase();
        return lbl === sym || lbl.startsWith(`${sym} `);
      });
      if (hit) return hit;
    }
    return null;
  };
  const knownToken = tokenSymbol && String(tokenSymbol).toUpperCase() !== "TOKEN" ? tokenSymbol : null;
  const matchedToken = knownToken ? matchOne(list, [knownToken]) : null;
  if (matchedToken) {
    const others = list.filter((f) => f !== matchedToken);
    const quoteField = matchOne(others, quoteSymbols) || others[0] || null;
    return { quoteField, tokenField: matchedToken };
  }
  const quoteField = matchOne(list, quoteSymbols) || list[1] || null;
  const tokenField = list.find((f) => f !== quoteField) || (quoteField ? null : list[0] || null);
  return { quoteField, tokenField };
}

// ── Amounts & range checks ──
export function applyOffset(price, offset) {
  const text = String(price).replace(/,/g, "").trim();
  if (!PLAIN_NUMBER.test(text) || checkPriceOffset(offset)) return null;
  const decimals = (text.split(".")[1] || "").length;
  const scaled = BigInt(text.replace(".", ""));
  const factor = BigInt(Math.round((100 + Number(offset)) * 100));
  return rawToDecimal((scaled * factor).toString(), decimals + 4);
}

export function marketPriceOf(text) {
  const match = /^([\d.,]+) \S+ per .+\.$/.exec(String(text || "").trim());
  const price = match ? match[1].replace(/,/g, "") : "";
  return PLAIN_NUMBER.test(price) && Number(price) > 0 ? price : null;
}

export function sameAmount(shown, wanted) {
  const clean = (v) => {
    const text = String(v).replace(/,/g, "").trim();
    if (!text) return "";
    const [whole, fraction = ""] = text.split(".");
    const trimmedFraction = fraction.replace(/0+$/, "");
    const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
    return trimmedFraction ? `${trimmedWhole}.${trimmedFraction}` : trimmedWhole;
  };
  return clean(shown) === clean(wanted);
}

// Delta accepts leading-dot decimals (".5" === "0.5") without matching bare "."
export function sameDeltaAmount(shown, wanted) {
  const clean = (v) => {
    const text = String(v).replace(/,/g, "").trim();
    if (!text) return "";
    if (!/\d/.test(text)) return text;
    const [whole, fraction = ""] = text.split(".");
    const trimmedFraction = fraction.replace(/0+$/, "");
    const trimmedWhole = whole.replace(/^0+(?=\d)/, "") || "0";
    return trimmedFraction ? `${trimmedWhole}.${trimmedFraction}` : trimmedWhole;
  };
  return clean(shown) === clean(wanted);
}

const RANGE_SNAP_BINS = 1.5;

export function rangeWithinSnap(shown, wanted, binStep) {
  const n = parseFloat(String(shown).replace(/[%,]/g, ""));
  if (!Number.isFinite(n) || !Number.isFinite(wanted)) return false;
  if (Math.abs(n - wanted) <= 0.01) return true;
  if (n <= -100 || wanted <= -100) return false;
  const step = Number(binStep) > 0 ? Number(binStep) : 100;
  return Math.abs(Math.log((100 + n) / (100 + wanted))) <= RANGE_SNAP_BINS * Math.log1p(step / 10000);
}

export function rangeWithinSnapDelta(shown, wanted, tolerancePct = 2.0) {
  const n = parseFloat(String(shown).replace(/[%,+\s]/g, ""));
  if (!Number.isFinite(n) || !Number.isFinite(wanted)) return false;
  if (Math.abs(n - wanted) <= 0.15) return true;
  if (n <= -100 || wanted <= -100) return false;
  const relDiff = Math.abs((100 + n) / (100 + wanted) - 1) * 100;
  return relDiff <= tolerancePct;
}

// ── Safety ──
// Every non-submit click passes through dom.safeClick which refuses wallet, submit, swap, lock, and approval controls.
const FORBIDDEN_EXACT_SHARED = /^(create position|build position|create pool|deploy pool|initialize pool|create|connect wallet|wallet not connected|add liquidity|add position|add|approve|swap|deposit|withdraw|claim|stake|unstake|now|max)$/i;
const FORBIDDEN_ANYWHERE = /\b(permanently lock|start time|go to pool|ape in|confirm|sign|approve|execute|submit|allow|allowance|unlock|revoke|transfer|send)\b|sign /i;

export function isForbiddenControl(label, venue = "meteora") {
  const text = String(label || "").replace(/\s+/g, " ").trim();
  if (venue !== "delta" && /^custom$/i.test(text)) return true; // Meteora start-time "Custom" (Delta allows V4 Custom fee)
  return FORBIDDEN_EXACT_SHARED.test(text) || FORBIDDEN_ANYWHERE.test(text);
}

// Opt-in Auto-submit (pool / ladder pages only, never Create Pool): clicks only the exact position submit button.
const START_EXACT = /^(add liquidity|add position|create position|build position|deposit)$/i;

export function isStartControl(label) {
  const text = String(label || "").replace(/\s+/g, " ").trim();
  return START_EXACT.test(text) && !FORBIDDEN_ANYWHERE.test(text);
}
