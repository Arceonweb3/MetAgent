/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup Portfolio: watched wallets and the totals
   Pure rules (no DOM): which wallets may be added, how a wallet is
   named on screen, and the totals over the open positions shown.
   One list, "Wallets": the tab shows one wallet at a time. (Lists
   stored when there were two groups, "mine" and "tracker", load as
   one list; the group is dropped. A stored "all" from when wallets
   could be summed opens the first wallet.) Amounts are in USD or SOL
   (the unit, KEYS.portfolioUnit).
   Wallets live in storage.local only (KEYS.portfolioWallets), never
   in sync storage: they are this browser's list, and so are the
   snapshots of their last open positions (KEYS.portfolioSnapshot,
   sanitizeSnapshots / saveSnapshots). The view is
   src/popup/portfolio-view.js.
   ────────────────────────────────────────────────────────────── */

import { KEYS } from "../shared/protocol.js";
import { isPublicKey } from "../shared/solana.js";
import { extStorage } from "../shared/store.js";
import { savedLogos } from "../shared/logos.js";

export const MAX_WALLETS = 10; // in total
export const NAME_MAX = 24;

/** @typedef {{ address: string, name: string }} Wallet */

/** "7xKX…9fQz": the first and last 4 characters */
export const shortAddress = (a) => (typeof a === "string" && a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : String(a || ""));

/** The name on screen: the one given, else the short address */
export const walletLabel = (w) => (w?.name ? w.name : shortAddress(w?.address));

/** Splits text into user-perceived characters, so an emoji or an accented letter counts as one */
function chars(text) {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  }
  return [...text];
}

/**
 * A wallet's two-letter monogram for the profile button: the first letters of the name's first two
 * words, or the first two letters of a one-word name; no name: the address's first two characters.
 * @param {{ name?: string, address?: string } | null | undefined} w
 */
export function walletMonogram(w) {
  const name = typeof w?.name === "string" ? w.name.trim() : "";
  if (!name) return String(w?.address || "").slice(0, 2).toUpperCase();
  const words = name.split(/\s+/);
  const picked = words.length > 1 ? [chars(words[0])[0], chars(words[1])[0]] : chars(name).slice(0, 2);
  return picked.join("").toUpperCase();
}

const cleanName = (name) => (typeof name === "string" ? name.trim().slice(0, NAME_MAX) : "");

/**
 * A stored list as it may be used: valid addresses only, no repeats, names cut to NAME_MAX, at most MAX_WALLETS.
 * @returns {Wallet[]}
 */
export function sanitizeWallets(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {Wallet[]} */
  const out = [];
  for (const w of raw) {
    const address = typeof w?.address === "string" ? w.address.trim() : "";
    if (!isPublicKey(address) || out.some((o) => o.address === address)) continue;
    if (out.length >= MAX_WALLETS) break;
    out.push({ address, name: cleanName(w.name) });
  }
  return out;
}

/**
 * Adds a wallet to `list` (not changed). { ok: true, list, wallet } or { ok: false, error }.
 * @param {Wallet[]} list @param {string} address @param {string} [name]
 * @returns {{ ok: true, list: Wallet[], wallet: Wallet, error?: undefined } | { ok: false, error: string, list?: undefined, wallet?: undefined }}
 */
export function addWallet(list, address, name = "") {
  const a = typeof address === "string" ? address.trim() : "";
  if (!a) return { ok: false, error: "Enter a wallet address." };
  if (!isPublicKey(a)) return { ok: false, error: "That isn't a Solana wallet address." };
  if (list.some((w) => w.address === a)) return { ok: false, error: "This wallet is already in your list." };
  if (list.length >= MAX_WALLETS) return { ok: false, error: `You can add up to ${MAX_WALLETS} wallets. Remove one first.` };
  /** @type {Wallet} */
  const wallet = { address: a, name: cleanName(name) };
  return { ok: true, list: [...list, wallet], wallet };
}

/**
 * Renames a wallet of `list` (not changed). An empty name is allowed: the short address is shown.
 * @param {Wallet[]} list @param {string} address @param {string} name
 * @returns {{ ok: true, list: Wallet[], wallet: Wallet, error?: undefined } | { ok: false, error: string, list?: undefined, wallet?: undefined }}
 */
export function renameWallet(list, address, name) {
  if (!list.some((w) => w.address === address)) return { ok: false, error: "This wallet isn't in your list." };
  /** @type {Wallet} */
  const wallet = { address, name: cleanName(name) };
  return { ok: true, list: list.map((w) => (w.address === address ? wallet : w)), wallet };
}

/** @param {Wallet[]} list @param {string} address */
export const removeWallet = (list, address) => list.filter((w) => w.address !== address);

/** The address shown: `selected` while it is in `list`, else the first wallet's, else "" (no wallet) */
export const selectedIn = (list, selected) =>
  (typeof selected === "string" && list.some((w) => w.address === selected) ? selected : list[0]?.address || "");

/** @typedef {"usd" | "sol"} Unit */
/** @returns {Unit} */
const cleanUnit = (unit) => (unit === "sol" ? "sol" : "usd");

const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// A position's field in `unit`: ("value", "sol") → p.valueSol
const inUnit = (p, field, unit) => p?.[`${field}${unit === "sol" ? "Sol" : "Usd"}`];

/**
 * Totals over open positions, in `unit`. pct: Meteora's per-position PnL % (pnlPct, or pnlSolPct in
 * SOL) averaged by size (deposit, else current value); positions without a % or a size are left out;
 * null when none is left. fees: the unclaimed fees. fee24hPct: Meteora's Fee/24h (fees over the
 * last 24h per deposited value, in %) averaged by current value; null when no position has one.
 * mood: "down" only when the PnL is below 0.
 * @param {Array<Record<string, any>>} positions @param {Unit} [unit]
 */
export function portfolioTotals(positions, unit = "usd") {
  let value = 0, pnl = 0, fees = 0, weighted = 0, weight = 0, feeWeighted = 0, feeWeight = 0;
  for (const p of positions) {
    const worth = n(inUnit(p, "value", unit));
    if (worth > 0 && typeof p.fee24hPct === "number" && Number.isFinite(p.fee24hPct)) {
      feeWeighted += p.fee24hPct * worth;
      feeWeight += worth;
    }
    value += worth;
    pnl += n(inUnit(p, "pnl", unit));
    fees += n(inUnit(p, "unclaimed", unit));
    const pct = unit === "sol" ? p.pnlSolPct : p.pnlPct;
    const size = n(inUnit(p, "deposit", unit)) > 0 ? n(inUnit(p, "deposit", unit)) : n(inUnit(p, "value", unit));
    if (size > 0 && typeof pct === "number" && Number.isFinite(pct)) {
      weighted += pct * size;
      weight += size;
    }
  }
  return {
    value, pnl, fees,
    pct: weight > 0 ? weighted / weight : null,
    fee24hPct: feeWeight > 0 ? feeWeighted / feeWeight : null,
    mood: pnl < 0 ? "down" : "up",
  };
}

/** The two groups of the list, in this order */
const GROUP_TYPES = /** @type {const} */ (["DLMM", "DAMM v2"]);

/**
 * Open positions in two groups, DLMM first, then DAMM v2; a type with no position has no group.
 * Inside a group the biggest position (value in `unit`) comes first.
 * @param {Array<Record<string, any>>} positions @param {Unit} [unit]
 */
export function groupByType(positions, unit = "usd") {
  const byValue = (a, b) => n(inUnit(b, "value", unit)) - n(inUnit(a, "value", unit));
  return GROUP_TYPES.map((type) => {
    const list = positions.filter((p) => p?.type === type).sort(byValue);
    return { type, positions: list, totals: portfolioTotals(list, unit) };
  }).filter((g) => g.positions.length);
}

/**
 * Open positions grouped by pool, as Meteora's portfolio lists them: biggest pool first (value in
 * `unit`), and inside a pool the biggest position first.
 * @param {Array<Record<string, any>>} positions @param {Unit} [unit]
 */
export function groupByPool(positions, unit = "usd") {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const pools = new Map();
  for (const p of positions) {
    const key = p.pool || p.address || "";
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key)?.push(p);
  }
  const byValue = (a, b) => n(b) - n(a);
  return [...pools.entries()].map(([pool, list]) => {
    const sorted = [...list].sort((a, b) => byValue(inUnit(a, "value", unit), inUnit(b, "value", unit)));
    const first = sorted[0];
    return {
      pool,
      type: first.type,
      name: first.name,
      binStep: first.binStep ?? null,
      baseFeePct: first.baseFeePct ?? null,
      activePrice: sorted.find((p) => p.activePrice != null)?.activePrice ?? null,
      positions: sorted,
      totals: portfolioTotals(sorted, unit),
    };
  }).sort((a, b) => byValue(a.totals.value, b.totals.value));
}

// ── Snapshots: the last open positions of each wallet, shown at once while they reload ──

export const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SNAPSHOT_MAX_POSITIONS = 50; // what the tab reads at most

/** @typedef {{ at: number, positions: Array<Record<string, any>> }} Snapshot */

const STRING_FIELDS = new Set(["address", "pool", "type", "name", "status"]);
// Token mints (for the cards' logos): kept only when they are real Solana addresses
const MINT_FIELDS = new Set(["mintX", "mintY"]);
const isPlain = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// One stored position as it may be shown, or null. Only the shapes the background's mappers make:
// a top-level field is a number, a boolean, null or an object, except the few text fields.
function cleanPosition(p) {
  if (!isPlain(p) || !isPublicKey(p.address) || p.status !== "open" || (p.type !== "DLMM" && p.type !== "DAMM v2")) return null;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(p)) {
    if (STRING_FIELDS.has(k)) {
      if (typeof v === "string") out[k] = v;
    } else if (MINT_FIELDS.has(k)) {
      if (isPublicKey(v)) out[k] = v;
    } else if (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || isPlain(v) || Array.isArray(v)) {
      out[k] = v;
    }
  }
  return out;
}

/**
 * The stored snapshots as they may be shown: only wallets in `wallets`, not older than
 * SNAPSHOT_MAX_AGE_MS (`now`), at most SNAPSHOT_MAX_POSITIONS valid open positions each.
 * @param {any} raw @param {Wallet[]} wallets @param {number} [now]
 * @returns {Map<string, Snapshot>}
 */
export function sanitizeSnapshots(raw, wallets, now = Date.now()) {
  /** @type {Map<string, Snapshot>} */
  const out = new Map();
  if (!isPlain(raw)) return out;
  for (const w of wallets) {
    const s = raw[w.address];
    if (!isPlain(s) || typeof s.at !== "number" || !Number.isFinite(s.at) || s.at > now + 60_000 || now - s.at > SNAPSHOT_MAX_AGE_MS) continue;
    if (!Array.isArray(s.positions)) continue;
    const positions = s.positions.map(cleanPosition).filter(Boolean).slice(0, SNAPSHOT_MAX_POSITIONS);
    out.set(w.address, { at: s.at, positions: /** @type {Array<Record<string, any>>} */ (positions) });
  }
  return out;
}

/**
 * Saves `snapshots` (only the wallets in `wallets`; others are dropped from storage).
 * @param {Map<string, Snapshot>} snapshots @param {Wallet[]} wallets
 */
export const saveSnapshots = (snapshots, wallets) => {
  /** @type {Record<string, Snapshot>} */
  const value = {};
  for (const w of wallets) {
    const s = snapshots.get(w.address);
    if (s) value[w.address] = { at: s.at, positions: s.positions.slice(0, SNAPSHOT_MAX_POSITIONS) };
  }
  return extStorage.set({ [KEYS.portfolioSnapshot]: value }).catch(() => {});
};

// ── Storage ──

/** @returns {Promise<{ wallets: Wallet[], selected: string, unit: Unit, snapshots: Map<string, Snapshot>, logos: Map<string, { logo: string | null, expires: number }> }>} */
export async function loadPortfolio() {
  try {
    const got = await extStorage.get([KEYS.portfolioWallets, KEYS.portfolioSelected, KEYS.portfolioUnit, KEYS.portfolioSnapshot, KEYS.tokenLogos]);
    const wallets = sanitizeWallets(got?.[KEYS.portfolioWallets]);
    return {
      wallets,
      selected: selectedIn(wallets, got?.[KEYS.portfolioSelected]),
      unit: cleanUnit(got?.[KEYS.portfolioUnit]),
      snapshots: sanitizeSnapshots(got?.[KEYS.portfolioSnapshot], wallets),
      // The background's saved Jupiter logos (src/bg/logos.js), still valid: painted at once, not asked again
      logos: savedLogos(got?.[KEYS.tokenLogos], Date.now()),
    };
  } catch {
    return { wallets: [], selected: "", unit: "usd", snapshots: new Map(), logos: new Map() };
  }
}

/** @param {Unit} unit */
export const saveUnit = (unit) => extStorage.set({ [KEYS.portfolioUnit]: cleanUnit(unit) }).catch(() => {});

/** @param {Wallet[]} wallets */
export const saveWallets = (wallets) => extStorage.set({ [KEYS.portfolioWallets]: wallets });

/** @param {string} selected */
export const saveSelected = (selected) => extStorage.set({ [KEYS.portfolioSelected]: selected }).catch(() => {});
