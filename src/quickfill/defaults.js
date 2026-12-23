import { createStore } from "../shared/store.js";
import { fromStored } from "../shared/hotkey.js";
import {
  SETTINGS_KEY, SETTINGS_VERSION, MAX_STRATEGIES, HOTKEY_SLOTS,
  asText, checkWallet, checkDammPercent, validateStrategy, checkHotkey,
} from "./validate.js";

const defaultHotkey = (n) => fromStored({ code: `Digit${n}`, alt: true });
const DEFAULT_HOTKEYS = Array.from({ length: HOTKEY_SLOTS }, (_, i) => defaultHotkey(i + 1));
const EXTRA_HOTKEY_FALLBACKS = [6, 7, 8, 9, 0].map((n) => fromStored({ code: `Digit${n}`, alt: true }))
  .concat([1, 2, 3, 4, 5].map((n) => fromStored({ code: `Digit${n}`, alt: true, shift: true })));
const HOTKEY_FALLBACKS = [...DEFAULT_HOTKEYS, ...EXTRA_HOTKEY_FALLBACKS];

function pickUnusedHotkey(preferred, used) {
  if (preferred && !checkHotkey(preferred, used)) return preferred;
  return HOTKEY_FALLBACKS.find((c) => !checkHotkey(c, used)) || preferred || DEFAULT_HOTKEYS[0];
}

const STRATEGY_DEFAULTS = {
  dlmm: { name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: false },
  dlmmPro: { name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", customShape: "" },
  createDlmmPro: {
    name: "1% / 128", quote: "SOL", priceOffset: "0", feeMode: "Fixed", schedulerType: "Linear", initialFee: "50",
    baseFee: "1", tickSpacing: "128", collection: "Base + Quote", dynamicFee: true, liquidityMining: false,
  },
  createDlmm: { name: "1% / 100", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" },
  createDamm: {
    name: "Fixed 1%", quote: "SOL", basePct: "100", collection: "Base + Quote", compoundPct: "50",
    schedulerType: "Linear", initialFee: "50", dynamicFee: false, feeMode: "Fixed", feeTier: "1",
  },
};

export const defaultStrategies = (kind) => [{ ...STRATEGY_DEFAULTS[kind], hotkey: defaultHotkey(1) }];
export const newStrategy = (kind, slot, usedHotkeys = []) => {
  const [template] = defaultStrategies(kind);
  const slotHk = DEFAULT_HOTKEYS[slot];
  const preferred = slotHk && !checkHotkey(slotHk, usedHotkeys) ? slotHk : DEFAULT_HOTKEYS.find((c) => !checkHotkey(c, usedHotkeys));
  return { ...template, ...(slot === 0 ? {} : { name: `Strategy ${slot + 1}` }), hotkey: pickUnusedHotkey(preferred, usedHotkeys) };
};

export function addStrategy(settings, kind) {
  const list = settings[kind];
  if (list.length >= MAX_STRATEGIES[kind]) return settings;
  const taken = new Set(list.map((s) => s.name));
  let number = list.length + 1;
  while (taken.has(`Strategy ${number}`)) number++;
  const usedHotkeys = list.map((s) => s.hotkey).filter(Boolean);
  return { ...settings, [kind]: [...list, newStrategy(kind, number - 1, usedHotkeys)] };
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
  dammHotkey: defaultHotkey(1),
  dlmm: defaultStrategies("dlmm"),
  dlmmPro: defaultStrategies("dlmmPro"),
  createDlmm: defaultStrategies("createDlmm"),
  createDlmmPro: defaultStrategies("createDlmmPro"),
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

  const legacyHotkeys = Array.isArray(input.hotkeys)
    ? input.hotkeys.map((raw) => { const hk = fromStored(raw); return hk && !checkHotkey(hk, []) ? hk : null; })
    : [];

  if (input.dammHotkey !== undefined) {
    const hk = fromStored(input.dammHotkey);
    out.dammHotkey = hk && !checkHotkey(hk, []) ? hk : defaults.dammHotkey;
  } else if (legacyHotkeys[0]) {
    out.dammHotkey = legacyHotkeys[0];
  }

  for (const kind of Object.keys(MAX_STRATEGIES)) {
    const list = Array.isArray(input[kind]) ? input[kind].slice(0, MAX_STRATEGIES[kind]) : [];
    if (!list.length) {
      if (legacyHotkeys[0]) out[kind] = [{ ...STRATEGY_DEFAULTS[kind], hotkey: legacyHotkeys[0] }];
      continue;
    }
    const accepted = [];
    const rows = list.map((stored, slot) => {
      const picked = pickStrategy(kind, stored);
      const strategy = Object.keys(validateStrategy(kind, picked)).length
        ? { ...STRATEGY_DEFAULTS[kind], ...(slot === 0 ? {} : { name: `Strategy ${slot + 1}` }) }
        : picked;
      const candidate = stored?.hotkey !== undefined ? fromStored(stored.hotkey) : legacyHotkeys[slot];
      return { strategy, candidate };
    });
    const resolvedHks = rows.map(({ candidate }) => {
      if (candidate && !checkHotkey(candidate, accepted)) { accepted.push(candidate); return candidate; }
      return null;
    });
    out[kind] = rows.map(({ strategy }, slot) => {
      let hk = resolvedHks[slot];
      if (!hk) {
        hk = pickUnusedHotkey(DEFAULT_HOTKEYS[slot] || DEFAULT_HOTKEYS[0], accepted);
        accepted.push(hk);
      }
      return { ...strategy, hotkey: hk };
    });
  }
  return out;
}

export const qfStore = createStore(SETTINGS_KEY, { sanitize: sanitizeSettings });
