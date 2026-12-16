import { createStore } from "../shared/store.js";
import { fromStored } from "../shared/hotkey.js";
import {
  SETTINGS_KEY, SETTINGS_VERSION, MAX_STRATEGIES, HOTKEY_SLOTS,
  asText, checkWallet, checkDammPercent, validateStrategy, checkHotkey,
} from "./validate.js";

const defaultHotkey = (n) => fromStored({ code: `Digit${n}`, alt: true });
const EXTRA_HOTKEY_FALLBACKS = [6, 7, 8, 9, 0].map((n) => fromStored({ code: `Digit${n}`, alt: true }))
  .concat([1, 2, 3, 4, 5].map((n) => fromStored({ code: `Digit${n}`, alt: true, shift: true })));

const STRATEGY_DEFAULTS = {
  dlmm: { name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: false },
  createDlmm: { name: "1% / 100", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" },
  createDamm: {
    name: "Fixed 1%", quote: "SOL", basePct: "100", collection: "Base + Quote", compoundPct: "50",
    schedulerType: "Linear", initialFee: "50", dynamicFee: false, feeMode: "Fixed", feeTier: "1",
  },
};

export const defaultStrategies = (kind) => [{ ...STRATEGY_DEFAULTS[kind] }];
export const newStrategy = (kind, slot) => {
  const [template] = defaultStrategies(kind);
  return slot === 0 ? template : { ...template, name: `Strategy ${slot + 1}` };
};

export function addStrategy(settings, kind) {
  const list = settings[kind];
  if (list.length >= MAX_STRATEGIES[kind]) return settings;
  const taken = new Set(list.map((s) => s.name));
  let number = list.length + 1;
  while (taken.has(`Strategy ${number}`)) number++;
  return { ...settings, [kind]: [...list, newStrategy(kind, number - 1)] };
}

export function removeStrategy(settings, kind, slot) {
  const list = settings[kind];
  return list.length <= 1 || !list[slot] ? settings : { ...settings, [kind]: list.filter((_, i) => i !== slot) };
}

export const defaultSettings = () => ({
  version: SETTINGS_VERSION,
  wallet: "",
  autoTickRisk: false,
  dammAutoFill: true,
  dammAutoStart: false,
  dammPercent: "100",
  hotkeys: Array.from({ length: HOTKEY_SLOTS }, (_, i) => defaultHotkey(i + 1)),
  dlmm: defaultStrategies("dlmm"),
  createDlmm: defaultStrategies("createDlmm"),
  createDamm: defaultStrategies("createDamm"),
});

const ADDED_LATER = new Set(["autoStart"]);

function pickStrategy(kind, input) {
  const template = STRATEGY_DEFAULTS[kind], out = {};
  for (const key of Object.keys(template)) {
    const v = input?.[key];
    if (v === undefined && ADDED_LATER.has(key)) out[key] = template[key];
    else if (typeof template[key] === "boolean") out[key] = v;
    else out[key] = typeof v === "number" || typeof v === "string" ? asText(v) : "";
  }
  return out;
}

export function sanitizeSettings(input) {
  const defaults = defaultSettings();
  if (!input || typeof input !== "object") return defaults;
  const out = { ...defaults };
  if (typeof input.wallet === "string" && input.wallet.trim() && !checkWallet(input.wallet)) out.wallet = input.wallet.trim();
  for (const k of ["autoTickRisk", "dammAutoFill", "dammAutoStart"]) if (typeof input[k] === "boolean") out[k] = input[k];
  if (!checkDammPercent(input.dammPercent)) out.dammPercent = asText(input.dammPercent);

  for (const kind of Object.keys(MAX_STRATEGIES)) {
    const list = Array.isArray(input[kind]) ? input[kind].slice(0, MAX_STRATEGIES[kind]) : [];
    if (!list.length) continue;
    out[kind] = list.map((stored, slot) => {
      const picked = pickStrategy(kind, stored);
      return Object.keys(validateStrategy(kind, picked)).length ? newStrategy(kind, slot) : picked;
    });
  }

  if (Array.isArray(input.hotkeys)) {
    const accepted = [];
    const resolved = defaults.hotkeys.map((_, i) => {
      const hk = fromStored(input.hotkeys[i]);
      if (hk && !checkHotkey(hk, accepted)) { accepted.push(hk); return hk; }
      return null;
    });
    const fallbacks = [...defaults.hotkeys, ...EXTRA_HOTKEY_FALLBACKS];
    out.hotkeys = resolved.map((hk, i) => {
      if (hk) return hk;
      const fallback = defaults.hotkeys[i];
      const chosen = (!checkHotkey(fallback, accepted) ? fallback : fallbacks.find((c) => !checkHotkey(c, accepted))) || fallback;
      accepted.push(chosen);
      return chosen;
    });
  }
  return out;
}

export const qfStore = createStore(SETTINGS_KEY, { sanitize: sanitizeSettings });
