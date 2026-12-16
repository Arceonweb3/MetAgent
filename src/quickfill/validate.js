import { KEYS } from "../shared/protocol.js";
import { MINTS, baseTokenOf } from "../shared/pools.js";
import { isPublicKey, rawToDecimal } from "../shared/solana.js";
import { same as sameHotkey } from "../shared/hotkey.js";

export const SETTINGS_KEY = KEYS.quickfill;
export const SETTINGS_VERSION = 1;
const SHAPES = ["Spot", "Curve", "Bid Ask"], QUOTES = ["SOL", "USDC"], DLMM_FEE_MODES = ["Quote", "Base + Quote"];
const DAMM_COLLECTION_MODES = ["Base + Quote", "Quote", "Quote + Compounding"];
const DAMM_FEE_MODES = ["Fixed", "Time Scheduler", "Market Cap Scheduler"], SCHEDULER_TYPES = ["Linear", "Exponential"];
const INITIAL_FEES = ["50", "99"], COMPOUND_PERCENTS = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100"];

const DLMM_FEE_BIN_STEPS = {
  "0.01": ["1", "5", "8", "10", "16", "80", "100"], "0.02": ["2", "5", "10", "80"], "0.03": ["2", "5", "10", "16", "80"],
  "0.04": ["4", "5", "10", "80", "100"], "0.05": ["8", "50", "80", "100"], "0.1": ["10", "50", "80", "100", "200", "250", "400"],
  "0.15": ["15", "75", "80", "100"], "0.2": ["20", "80", "100", "125", "250"], "0.25": ["25", "50", "80", "100", "125", "200", "250"],
  "0.3": ["30", "50", "100", "150", "200"], "0.4": ["50", "100", "160", "200", "400"], "0.5": ["50"], "0.6": ["80", "100"],
  "0.75": ["50", "75"], "0.8": ["80", "100", "160", "200"], "1": ["5", "20", "80", "100", "125", "200", "250", "400"],
  "1.5": ["125"], "2": ["20", "50", "80", "100", "200", "250", "400"], "2.5": ["125"], "3": ["20", "100"],
  "5": ["20", "50", "80", "100", "125", "200", "250", "400"], "6": ["300"], "10": ["125", "200", "250"],
};
export const DLMM_BASE_FEES = Object.keys(DLMM_FEE_BIN_STEPS).sort((a, b) => Number(a) - Number(b));
export const dammFeeTiers = (feeMode) => (feeMode === "Market Cap Scheduler" ? ["1", "2", "4", "6"] : ["0.25", "0.3", "1", "2", "4", "6"]);
export const dammInitialFees = (s) => (s.collection === "Quote + Compounding" && s.feeMode === "Time Scheduler" ? ["99"] : INITIAL_FEES);
export const MAX_STRATEGIES = { dlmm: 5, createDlmm: 3, createDamm: 3 };
export const HOTKEY_SLOTS = Math.max(...Object.values(MAX_STRATEGIES));

export function parseRoute(pathname) {
  const path = String(pathname || "").replace(/\/+$/, "");
  const pool = /^\/(dlmm|dammv2)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path);
  if (pool) return { kind: pool[1] === "dlmm" ? "dlmmPool" : "dammPool", pool: pool[2] };
  if (path === "/create/dlmm/standard") return { kind: "createDlmm" };
  if (path === "/create/dammv2/standard") return { kind: "createDamm" };
  return /^\/create\/(dlmm|dammv2)\/[^/]+$/.test(path) ? { kind: "unsupportedCreate" } : null;
}

const PLAIN_NUMBER = /^\d+(\.\d+)?$/;
export const asText = (v) => (v == null ? "" : String(v).trim());

function checkRange(value, min, max, maxDecimals) {
  const text = asText(value);
  if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 12.5";
  if ((text.split(".")[1] || "").length > maxDecimals) return `Use at most ${maxDecimals} decimals`;
  const n = Number(text);
  return n < min || n > max ? `Must be between ${min} and ${max}` : null;
}
export const checkPercent = (v) => checkRange(v, 0, 100, 2);
export const checkDammPercent = (v) => checkRange(v, 0, 100, 2) || (Number(asText(v)) > 0 ? null : "Must be more than 0");
export function checkSolAmount(v) {
  const text = asText(v);
  if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 0.5";
  if ((text.split(".")[1] || "").length > 9) return "SOL has at most 9 decimals";
  return Number(text) > 10000000 ? "That amount is too large" : null;
}
function checkPriceOffset(v) {
  const text = asText(v);
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(text)) return "Enter a percentage, like -5 or 2.5";
  const n = Number(text);
  return n < -50 || n > 50 ? "Must be between -50 and 50" : null;
}
export const checkMint = (v) => (isPublicKey(asText(v)) ? null : "Not a valid token address");
export function checkWallet(v) {
  const text = asText(v);
  if (!text) return null;
  if (text.length > 44 || text.startsWith("[")) return "This looks like a private key, so it was not saved. Only paste your public wallet address.";
  return isPublicKey(text) ? null : "Not a valid Solana wallet address";
}
function checkName(v) {
  const text = asText(v);
  return !text ? "Enter a name" : text.length > 24 ? "Use at most 24 characters" : null;
}

const oneOf = (list) => (v) => (list.includes(v) ? null : "Choose an option");
const isBool = (v) => (typeof v === "boolean" ? null : "Choose yes or no");

const validators = {
  dlmm(s) {
    const errors = {
      name: checkName(s.name), tokenPct: checkPercent(s.tokenPct), solAmount: checkSolAmount(s.solAmount),
      rangeDown: checkRange(s.rangeDown, 0, 99, 2), rangeUp: checkRange(s.rangeUp, 0, 2000, 2),
      shape: oneOf(SHAPES)(s.shape), autoStart: isBool(s.autoStart),
    };
    if (!errors.rangeDown && !errors.rangeUp && Number(s.rangeDown) === 0 && Number(s.rangeUp) === 0) errors.rangeUp = "Bottom and top can't both be 0";
    return errors;
  },
  createDlmm: (s) => ({
    name: checkName(s.name), quote: oneOf(QUOTES)(s.quote), priceOffset: checkPriceOffset(s.priceOffset),
    baseFee: oneOf(DLMM_BASE_FEES)(s.baseFee),
    binStep: (DLMM_FEE_BIN_STEPS[s.baseFee] || []).includes(s.binStep) ? null : "Not available for this base fee",
    feeMode: oneOf(DLMM_FEE_MODES)(s.feeMode), liquidityMining: isBool(s.liquidityMining),
  }),
  createDamm: (s) => ({
    name: checkName(s.name), quote: oneOf(QUOTES)(s.quote), basePct: checkPercent(s.basePct),
    collection: oneOf(DAMM_COLLECTION_MODES)(s.collection), compoundPct: oneOf(COMPOUND_PERCENTS)(s.compoundPct),
    feeMode: oneOf(DAMM_FEE_MODES)(s.feeMode), schedulerType: oneOf(SCHEDULER_TYPES)(s.schedulerType),
    initialFee: dammInitialFees(s).includes(s.initialFee) ? null
      : (s.collection === "Quote + Compounding" && s.feeMode === "Time Scheduler" ? "Compounding on Time Scheduler needs a 99% initial fee" : "Choose an option"),
    feeTier: oneOf(dammFeeTiers(s.feeMode))(s.feeTier), dynamicFee: isBool(s.dynamicFee),
  }),
};

export function validateStrategy(kind, strategy) {
  const raw = validators[kind](strategy || {}), errors = {};
  for (const key of Object.keys(raw)) if (raw[key]) errors[key] = raw[key];
  return errors;
}

export function reconcileStrategy(kind, strategy) {
  const s = { ...strategy };
  if (kind === "createDlmm" && !(DLMM_FEE_BIN_STEPS[s.baseFee] || []).includes(s.binStep)) s.binStep = "";
  if (kind === "createDamm") {
    if (!dammFeeTiers(s.feeMode).includes(s.feeTier)) s.feeTier = "";
    if (!dammInitialFees(s).includes(s.initialFee)) s.initialFee = "99";
  }
  return s;
}

const textField = (name, label, hint = "") => ({ name, type: "text", label, hint });
const selectField = (name, label, options, percent = false) => ({ name, type: "select", label, options, percent });
const checkField = (name, label, wide = true, description = "", warn = false) => ({ name, type: "check", label, wide, description, warn });
const segmented = (field) => ({ ...field, segmented: true });
const sub = (field) => ({ ...field, sub: true });

export const AUTO_START_LABEL = "Auto-submit";

export function strategyFields(kind, d) {
  const draft = d || {};
  /** @type {any[]} */ const fields = [textField("name", "Name")];
  if (kind === "dlmm") {
    fields.push(segmented(selectField("shape", "Shape", SHAPES)), textField("solAmount", "SOL amount"),
      textField("tokenPct", "Token amount (%)"), textField("rangeDown", "Range below (%)", "0–99"),
      textField("rangeUp", "Range above (%)", "0–2000"), checkField("autoStart", AUTO_START_LABEL, true, "You still approve in your wallet.", true));
  } else if (kind === "createDlmm") {
    fields.push(segmented(selectField("quote", "Quote token", QUOTES)), textField("priceOffset", "Price offset (%)"),
      selectField("baseFee", "Base fee", DLMM_BASE_FEES, true), selectField("binStep", "Bin step", DLMM_FEE_BIN_STEPS[draft.baseFee] || []),
      selectField("feeMode", "Fee collection", DLMM_FEE_MODES), checkField("liquidityMining", "Liquidity mining support"));
  } else if (kind === "createDamm") {
    fields.push(segmented(selectField("quote", "Quote token", QUOTES)), textField("basePct", "Base token amount (%)", "% of balance; quote auto-fills."),
      selectField("collection", "Fee collection", DAMM_COLLECTION_MODES));
    if (draft.collection === "Quote + Compounding") fields.push(sub(selectField("compoundPct", "Compounding", COMPOUND_PERCENTS, true)));
    fields.push(selectField("feeMode", "Base fee mode", DAMM_FEE_MODES));
    if (draft.feeMode !== "Fixed") fields.push(sub(selectField("schedulerType", "Scheduler type", SCHEDULER_TYPES)));
    if (draft.feeMode === "Time Scheduler") fields.push(sub(segmented(selectField("initialFee", "Initial fee", dammInitialFees(draft), true))));
    fields.push(selectField("feeTier", "Base fee", dammFeeTiers(draft.feeMode), true), checkField("dynamicFee", "Dynamic fee"));
  }
  return fields;
}

export const isPlainHotkey = (hk) => !!hk && !hk.alt && !hk.ctrl;
const PLAIN_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/;
export const hotkeyNote = (hk) => (isPlainHotkey(hk) ? "No Alt or Ctrl/Cmd: it won't fire while you type in a field" : null);

export function checkKey(hk) {
  if (!hk || !/^[A-Za-z0-9]+$/.test(String(hk.code || ""))) return "Press a key";
  return isPlainHotkey(hk) && !PLAIN_KEY.test(hk.code) ? "Without Alt or Ctrl/Cmd, use a letter or digit" : null;
}

export function checkHotkey(hk, others) {
  const keyError = checkKey(hk);
  if (keyError) return keyError;
  if (hk.ctrl && !hk.alt && hk.code === "KeyE") return "Meteora uses this for Swap";
  if (hk.alt && !hk.ctrl && hk.code === "KeyT") return "Meteora uses this for notifications";
  return (others || []).some((other) => sameHotkey(other, hk)) ? "Another strategy hotkey already uses this" : null;
}

/** @param {any} info @param {Set<string> | null} [trustedQuotes] */
export function poolSides(info, trustedQuotes = null) {
  const { tokenX, tokenY } = info, wsol = MINTS.WSOL;
  const solSide = tokenX.mint === wsol ? tokenX : tokenY.mint === wsol ? tokenY : null;
  if (solSide) return { tokenSide: solSide === tokenX ? tokenY : tokenX, solSide };
  if (trustedQuotes) return { tokenSide: trustedQuotes.has(tokenX.mint) && !trustedQuotes.has(tokenY.mint) ? tokenY : tokenX, solSide: null };
  return { tokenSide: baseTokenOf(tokenX, tokenY), solSide: null };
}

export function applyOffset(price, offset) {
  const text = String(price).replace(/,/g, "").trim();
  if (!PLAIN_NUMBER.test(text) || checkPriceOffset(offset)) return null;
  const decimals = (text.split(".")[1] || "").length;
  return rawToDecimal((BigInt(text.replace(".", "")) * BigInt(Math.round((100 + Number(offset)) * 100))).toString(), decimals + 4);
}

export function marketPriceOf(text) {
  const price = /^([\d.,]+) \S+ per .+\.$/.exec(String(text || "").trim())?.[1]?.replace(/,/g, "") || "";
  return PLAIN_NUMBER.test(price) && Number(price) > 0 ? price : null;
}

export function sameAmount(shown, wanted) {
  const clean = (v) => {
    const text = String(v).replace(/,/g, "").trim();
    if (!text) return "";
    const [whole, fraction = ""] = text.split(".");
    const f = fraction.replace(/0+$/, ""), w = whole.replace(/^0+(?=\d)/, "");
    return f ? `${w}.${f}` : w;
  };
  return clean(shown) === clean(wanted);
}

export function rangeWithinSnap(shown, wanted, binStep) {
  const n = parseFloat(String(shown).replace(/[%,]/g, ""));
  if (!Number.isFinite(n) || !Number.isFinite(wanted)) return false;
  if (Math.abs(n - wanted) <= 0.01) return true;
  if (n <= -100 || wanted <= -100) return false;
  const step = Number(binStep) > 0 ? Number(binStep) : 100;
  return Math.abs(Math.log((100 + n) / (100 + wanted))) <= 1.5 * Math.log1p(step / 10000);
}

const FORBIDDEN_EXACT = /^(create position|create pool|create|connect wallet|wallet not connected|add liquidity|add position|add|swap|deposit|withdraw|now|custom|max)$/i;
const FORBIDDEN_ANYWHERE = /permanently lock|start time|go to pool|ape in|\bsign\b|confirm/i;
const MARKET_PRICE_PREFIX = /^([\d.,]+ \S+ per ).+\.$/;

export function isForbiddenControl(label) {
  const text = String(label || "").replace(/\s+/g, " ").trim();
  const checkText = MARKET_PRICE_PREFIX.test(text) ? text.replace(MARKET_PRICE_PREFIX, "$1") : text;
  return FORBIDDEN_EXACT.test(text) || FORBIDDEN_ANYWHERE.test(checkText);
}

const START_EXACT = /^(add liquidity|add position|create position|deposit)$/i;
export function isStartControl(label) {
  const text = String(label || "").replace(/\s+/g, " ").trim();
  return START_EXACT.test(text) && !FORBIDDEN_ANYWHERE.test(text);
}
