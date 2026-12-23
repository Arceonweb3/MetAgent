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

// DLMM Pro prices move in ticks of 0.01%. Meteora only offers these pairs (its public /api/pool/static-configs).
const PRO_FEE_TICKS = {
  "0.01": ["1", "2"], "0.02": ["2", "4"], "0.03": ["2", "4"], "0.04": ["4", "8"], "0.05": ["4", "8"], "0.1": ["8", "16"], "0.15": ["16"],
  "0.2": ["16", "32"], "0.25": ["32"], "0.3": ["32"], "0.4": ["32", "64"], "0.5": ["64"], "0.6": ["64"], "0.75": ["64", "128"], "0.8": ["64", "128"],
  "1": ["128"], "1.5": ["128", "256"], "2": ["256"], "2.5": ["256"], "3": ["256"], "5": ["256"], "6": ["256"],
};
const PRO_BASE_FEES = Object.keys(PRO_FEE_TICKS).sort((a, b) => Number(a) - Number(b)), PRO_FEE_MODES = ["Fixed", "Time Scheduler"];
// Meteora's built-in shapes. Users draw their own ("Custom") and choose which buttons show, in which order.
const PRO_SHAPES = ["Spot", "Curve", "Bid-Ask", "Wave"];
export const CUSTOM_SHAPE = "Custom";
export const proShapeName = (s) => (s.shape === CUSTOM_SHAPE ? s.customShape : s.shape);
export const MAX_STRATEGIES = { dlmm: 5, dlmmPro: 5, createDlmm: 3, createDlmmPro: 3, createDamm: 3 };
export const HOTKEY_SLOTS = Math.max(...Object.values(MAX_STRATEGIES));

// Meteora opens its create forms as a dialog and rewrites /create/dlmm/standard to plain /create,
// so there the dialog's title is the only thing that says which form is open.
export const createKindOf = (title) => ({ "create dlmm standard pool": "createDlmm", "create dlmm pro standard pool": "createDlmmPro", "create damm v2 standard pool": "createDamm" })[String(title || "").replace(/\s+/g, " ").trim().toLowerCase()] || null;

/** @param {string} pathname @param {string} [createTitle] title of the open create dialog */
export function parseRoute(pathname, createTitle = "") {
  const path = String(pathname || "").replace(/\/+$/, "");
  const pool = /^\/(dlmm|dlmm-pro|dammv2)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path);
  if (pool) return { kind: { dlmm: "dlmmPool", "dlmm-pro": "dlmmProPool", dammv2: "dammPool" }[pool[1]], pool: pool[2] };
  if (path === "/create/dlmm/standard") return { kind: "createDlmm" };
  if (path === "/create/dlmm-pro/standard") return { kind: "createDlmmPro" };
  if (path === "/create/dammv2/standard") return { kind: "createDamm" };
  if (path === "/create") { const kind = createKindOf(createTitle); return kind ? { kind } : null; }
  return /^\/create\/(dlmm|dlmm-pro|dammv2)\/[^/]+$/.test(path) ? { kind: "unsupportedCreate" } : null;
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

function checkPosition(s) {
  const errors = {
    name: checkName(s.name), tokenPct: checkPercent(s.tokenPct), solAmount: checkSolAmount(s.solAmount),
    rangeDown: checkRange(s.rangeDown, 0, 99, 2), rangeUp: checkRange(s.rangeUp, 0, 2000, 2),
  };
  if (!errors.rangeDown && !errors.rangeUp && Number(s.rangeDown) === 0 && Number(s.rangeUp) === 0) errors.rangeUp = "Bottom and top can't both be 0";
  return errors;
}

function checkCustomShape(s) {
  if (s.shape !== CUSTOM_SHAPE) return asText(s.customShape).length > 24 ? "Use at most 24 characters" : null;
  if (PRO_SHAPES.includes(asText(s.customShape))) return "Meteora has a built-in strategy with this name";
  return asText(s.customShape) ? checkName(s.customShape) : "Enter your curve's name";
}

const validators = {
  dlmm: (s) => ({ ...checkPosition(s), shape: oneOf(SHAPES)(s.shape), autoStart: isBool(s.autoStart) }),
  dlmmPro: (s) => ({ ...checkPosition(s), shape: oneOf([...PRO_SHAPES, CUSTOM_SHAPE])(s.shape), customShape: checkCustomShape(s) }),
  createDlmmPro: (s) => ({
    name: checkName(s.name), quote: oneOf(QUOTES)(s.quote), priceOffset: checkPriceOffset(s.priceOffset),
    feeMode: oneOf(PRO_FEE_MODES)(s.feeMode), schedulerType: oneOf(SCHEDULER_TYPES)(s.schedulerType), initialFee: oneOf(INITIAL_FEES)(s.initialFee),
    baseFee: oneOf(PRO_BASE_FEES)(s.baseFee),
    tickSpacing: (PRO_FEE_TICKS[s.baseFee] || []).includes(s.tickSpacing) ? null : "Not available for this fee",
    collection: oneOf(DLMM_FEE_MODES)(s.collection), dynamicFee: isBool(s.dynamicFee), liquidityMining: isBool(s.liquidityMining),
  }),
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
  if (kind === "createDlmmPro") {
    const ticks = PRO_FEE_TICKS[s.baseFee] || [];
    if (!ticks.includes(s.tickSpacing)) s.tickSpacing = ticks.length === 1 ? ticks[0] : "";
  }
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
  } else if (kind === "dlmmPro") {
    fields.push(selectField("shape", "Shape", [...PRO_SHAPES, CUSTOM_SHAPE]));
    if (draft.shape === CUSTOM_SHAPE) fields.push(sub({ ...textField("customShape", "Curve name", "Exactly as named on Meteora."), words: true }));
    fields.push(textField("solAmount", "SOL amount"), textField("tokenPct", "Token amount (%)"),
      textField("rangeDown", "Range below (%)", "0–99"), textField("rangeUp", "Range above (%)", "0–2000"));
  } else if (kind === "createDlmmPro") {
    fields.push(segmented(selectField("quote", "Quote token", QUOTES)), textField("priceOffset", "Price offset (%)"),
      segmented(selectField("feeMode", "Base fee mode", PRO_FEE_MODES)));
    if (draft.feeMode === "Time Scheduler") fields.push(sub(segmented(selectField("schedulerType", "Scheduler type", SCHEDULER_TYPES))), sub(segmented(selectField("initialFee", "Starting fee", INITIAL_FEES, true))));
    fields.push(selectField("baseFee", draft.feeMode === "Time Scheduler" ? "Ending fee" : "Base fee", PRO_BASE_FEES, true), selectField("tickSpacing", "Tick spacing", PRO_FEE_TICKS[draft.baseFee] || []),
      selectField("collection", "Fee collection", DLMM_FEE_MODES), checkField("dynamicFee", "Dynamic fee"), checkField("liquidityMining", "Liquidity mining"));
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
  return (others || []).some((other) => sameHotkey(other, hk)) ? "Another strategy already uses this" : null;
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

// "Market Price: 0.003247 SOL / JUP ($0.19)" -> "0.003247", only when it is quoted in `quote`.
// The button shows about 3 significant digits: use it to check the filled price, not as the price.
export function marketPriceOf(text, quote) {
  const m = /^Market Price:\s*([\d.,]+)\s*([A-Za-z]+)\s*\//.exec(String(text || "").trim());
  const price = m && m[2] === quote ? m[1].replace(/,/g, "") : "";
  return PLAIN_NUMBER.test(price) && Number(price) > 0 ? price : null;
}

export function priceIsNear(shown, market, tolerance = 0.02) {
  const a = Number(String(shown ?? "").replace(/,/g, "").trim()), b = Number(market);
  return a > 0 && b > 0 && Math.abs(a / b - 1) <= tolerance;
}

/** DLMM presets end in "Bin Step: 100", DLMM Pro presets in "Tick Spacing: 128". */
export function presetMatches(text, baseFee, step) {
  const m = /Base Fee:\s*([\d.]+)%[\s·]*(?:Bin Step|Tick Spacing):\s*(\d+)$/.exec(String(text || "").trim());
  return !!m && Number(m[1]) === Number(baseFee) && m[2] === String(step);
}

/** `scheduled`: a DLMM Pro fee schedule ends near the round fee, not on it ("1.001%" or "1.0093%" for 1%). */
export function feeMatches(text, wanted, scheduled = false) {
  const m = /^([\d.]+)%$/.exec(String(text || "").trim());
  return !!m && Math.abs(Number(m[1]) / Number(wanted) - 1) <= (scheduled ? 0.04 : 1e-9);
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
// Drops the token symbol, which its creator chose: "Market Price: 0.1 SOL / SIGN ($1)" isn't a "sign" button
const MARKET_PRICE_PREFIX = /^(Market Price: ?[\d.,]+ ?[A-Za-z]+ ?\/).+$/;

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
