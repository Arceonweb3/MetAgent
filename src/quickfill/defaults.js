/* ──────────────────────────────────────────────────────────────
   MetAgent — Quick Fill: defaults, stored settings, backup files
   Handles both Quick Fill stores:
     - `metagent_quickfill`       (Meteora strategies, Solana wallet, shared hotkeys)
     - `metagent_quickfill_delta` (Delta strategies, EVM wallet)
   Pure logic; loads in all content-script entries.
   ────────────────────────────────────────────────────────────── */

import { fromStored } from "../shared/hotkey.js";
import {
  SETTINGS_VERSION, EXPORT_FORMAT,
  METEORA_STRATEGY_KINDS, DELTA_STRATEGY_KINDS, MAX_STRATEGIES, HOTKEY_SLOTS,
  asText, checkWallet, checkEvmWallet, checkDammPercent, validateStrategy, checkHotkey,
} from "./validate.js";

const defaultHotkey = (n) => ({ code: `Digit${n}`, keyChar: String(n), alt: true, ctrl: false, shift: false, label: `Alt + ${n}` });

// ── Defaults (all 5 strategy kinds) ──
export function defaultStrategies(kind) {
  if (kind === "dlmm") {
    return [{ name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: false }];
  }
  if (kind === "createDlmm") {
    return [{ name: "1% / 100", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }];
  }
  if (kind === "createDamm") {
    return [{
      name: "Fixed 1%", quote: "SOL", basePct: "100", collection: "Base + Quote", compoundPct: "50",
      schedulerType: "Linear", initialFee: "50", dynamicFee: false, feeMode: "Fixed", feeTier: "1",
    }];
  }
  if (kind === "ladder") {
    return [{
      name: "Spot tight",
      shape: "Spot",
      bins: "20",
      quoteAmount: "0.05",
      tokenPct: "0",
      rangeDown: "10",
      rangeUp: "10",
      autoStart: false,
    }];
  }
  return [{
    name: "ETH 1%",
    quote: "ETH",
    feeTier: "1",
    priceOffset: "0",
  }];
}

// What a newly added slot starts with: the default values under a neutral name
export function newStrategy(kind, slot) {
  const [template] = defaultStrategies(kind);
  return slot === 0 ? template : { ...template, name: `Strategy ${slot + 1}` };
}

// Adds a strategy unless the page is full. Skips numbers already in use, which deleting can leave behind.
export function addStrategy(settings, kind) {
  const list = settings[kind];
  if (list.length >= MAX_STRATEGIES[kind]) return settings;
  const taken = new Set(list.map((s) => s.name));
  let number = list.length + 1;
  while (taken.has(`Strategy ${number}`)) number++;
  return { ...settings, [kind]: [...list, newStrategy(kind, number - 1)] };
}

// Removes one strategy; later ones move up a slot. A page always keeps at least one.
export function removeStrategy(settings, kind, slot) {
  const list = settings[kind];
  if (list.length <= 1 || !list[slot]) return settings;
  return { ...settings, [kind]: list.filter((_, i) => i !== slot) };
}

export function defaultSettings() {
  return {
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
  };
}

export function defaultDeltaSettings() {
  return {
    version: SETTINGS_VERSION,
    wallet: "",
    ladder: defaultStrategies("ladder"),
    createPool: defaultStrategies("createPool"),
  };
}

// Options added after strategies were first saved: missing means off, so older settings and backups stay valid
const ADDED_LATER = new Set(["autoStart"]);

// Copies only the fields a strategy has, so unknown or hostile keys can't reach storage
function pickStrategy(kind, input) {
  const template = defaultStrategies(kind)[0];
  const out = {};
  for (const key of Object.keys(template)) {
    const value = input?.[key];
    if (value === undefined && ADDED_LATER.has(key)) out[key] = template[key];
    else if (typeof template[key] === "boolean") out[key] = value;
    else out[key] = typeof value === "number" || typeof value === "string" ? asText(value) : "";
  }
  return out;
}

function sanitizeStrategyLists(input, out, kinds) {
  for (const kind of kinds) {
    const list = Array.isArray(input[kind]) ? input[kind].slice(0, MAX_STRATEGIES[kind]) : [];
    if (!list.length) continue;
    // A bad entry is replaced where it stands, so the strategies after it keep their hotkeys
    out[kind] = list.map((stored, slot) => {
      const picked = pickStrategy(kind, stored);
      return Object.keys(validateStrategy(kind, picked)).length ? newStrategy(kind, slot) : picked;
    });
  }
}

// Lenient: used on load, so one bad stored value falls back to its default instead of losing the rest
export function sanitizeSettings(input) {
  const defaults = defaultSettings();
  if (!input || typeof input !== "object") return defaults;
  const out = { ...defaults };
  if (typeof input.wallet === "string" && input.wallet.trim() && !checkWallet(input.wallet, "meteora")) out.wallet = input.wallet.trim();
  if (typeof input.autoTickRisk === "boolean") out.autoTickRisk = input.autoTickRisk;
  if (typeof input.dammAutoFill === "boolean") out.dammAutoFill = input.dammAutoFill;
  if (typeof input.dammAutoStart === "boolean") out.dammAutoStart = input.dammAutoStart;
  if (!checkDammPercent(input.dammPercent)) out.dammPercent = asText(input.dammPercent);

  sanitizeStrategyLists(input, out, METEORA_STRATEGY_KINDS);

  if (Array.isArray(input.hotkeys)) {
    const accepted = [];
    out.hotkeys = defaults.hotkeys.map((fallback, i) => {
      const hk = fromStored(input.hotkeys[i]);
      let chosen = hk && !checkHotkey(hk, accepted) ? hk : null;
      if (!chosen) {
        chosen = !checkHotkey(fallback, accepted)
          ? fallback
          : (defaults.hotkeys.find((cand) => !checkHotkey(cand, accepted)) || fallback);
      }
      accepted.push(chosen);
      return chosen;
    });
  }
  return out;
}

export function sanitizeDeltaSettings(input) {
  const defaults = defaultDeltaSettings();
  if (!input || typeof input !== "object") return defaults;
  const out = { ...defaults };
  if (typeof input.wallet === "string" && input.wallet.trim() && !checkEvmWallet(input.wallet)) {
    out.wallet = input.wallet.trim();
  }
  sanitizeStrategyLists(input, out, DELTA_STRATEGY_KINDS);
  return out;
}

// ── Backup files ──
// Strict: a file is all-or-nothing, so an invalid one changes nothing.
export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "This file isn't valid JSON." };
  }
  if (!data || typeof data !== "object" || data.format !== EXPORT_FORMAT) return { error: "This isn't a MetAgent Quick Fill backup." };
  if (data.version !== SETTINGS_VERSION) return { error: "This backup is from an unsupported version." };
  return checkImportedSettings(data);
}

// Strict check of a parsed Meteora Quick Fill settings object (used by backup.js)
export function checkImportedSettings(data) {
  if (!data || typeof data !== "object") return { error: "This backup has no Quick Fill settings." };
  const walletError = checkWallet(data.wallet, "meteora");
  if (walletError) return { error: walletError };
  if (checkDammPercent(data.dammPercent)) return { error: "The DAMM percentage in this file is invalid." };
  if (typeof data.autoTickRisk !== "boolean" || typeof data.dammAutoFill !== "boolean") return { error: "This backup has invalid options." };
  if (data.dammAutoStart !== undefined && typeof data.dammAutoStart !== "boolean") return { error: "This backup has invalid options." };

  for (const kind of METEORA_STRATEGY_KINDS) {
    const list = data[kind];
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_STRATEGIES[kind]) return { error: "This backup has the wrong number of strategies." };
    for (const strategy of list) {
      const errors = validateStrategy(kind, pickStrategy(kind, strategy));
      const field = Object.keys(errors)[0];
      if (field) return { error: `Invalid value for "${field}" in this backup.` };
    }
  }

  if (!Array.isArray(data.hotkeys) || data.hotkeys.length !== HOTKEY_SLOTS) return { error: "This backup has invalid hotkeys." };
  const seen = [];
  for (const raw of data.hotkeys) {
    const hk = fromStored(raw);
    if (!hk || checkHotkey(hk, seen)) return { error: "This backup has invalid hotkeys." };
    seen.push(hk);
  }
  return { settings: sanitizeSettings(data) };
}

// Strict check of a parsed Delta Quick Fill settings object (used by backup.js v3)
export function checkImportedDeltaSettings(data) {
  if (!data || typeof data !== "object") return { error: "This backup has invalid Delta Quick Fill settings." };
  const walletError = checkEvmWallet(data.wallet);
  if (walletError) return { error: walletError };

  for (const kind of DELTA_STRATEGY_KINDS) {
    const list = data[kind];
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_STRATEGIES[kind]) {
      return { error: "This backup has the wrong number of Delta strategies." };
    }
    for (const strategy of list) {
      const errors = validateStrategy(kind, pickStrategy(kind, strategy));
      const field = Object.keys(errors)[0];
      if (field) return { error: `Invalid value for "${field}" in this backup.` };
    }
  }

  return { settings: sanitizeDeltaSettings(data) };
}
