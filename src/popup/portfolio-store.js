import { KEYS } from "../shared/protocol.js";
import { isMeteoraPoolUrl, meteoraPoolUrl } from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { extStorage } from "../shared/store.js";
import { savedLogos } from "../shared/logos.js";

export const MAX_WALLETS = 10, NAME_MAX = 24, SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SNAPSHOT_MAX_POSITIONS = 50;

/** @typedef {{ address: string, name: string }} Wallet @typedef {"usd" | "sol"} Unit @typedef {{ at: number, positions: Array<Record<string, any>> }} Snapshot */

export const shortAddress = (a) => (typeof a === "string" && a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : String(a || ""));
export const walletLabel = (w) => (w?.name ? w.name : shortAddress(w?.address));

function chars(text) {
  return typeof Intl?.Segmenter === "function"
    ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((s) => s.segment)
    : [...text];
}

/** @param {{ name?: string, address?: string } | null | undefined} w */
export function walletMonogram(w) {
  const name = typeof w?.name === "string" ? w.name.trim() : "";
  if (!name) return String(w?.address || "").slice(0, 2).toUpperCase();
  const words = name.split(/\s+/);
  return (words.length > 1 ? [chars(words[0])[0], chars(words[1])[0]] : chars(name).slice(0, 2)).join("").toUpperCase();
}

const cleanName = (name) => (typeof name === "string" ? name.trim().slice(0, NAME_MAX) : "");

/** @returns {Wallet[]} */
export function sanitizeWallets(raw) {
  if (!Array.isArray(raw)) return [];
  /** @type {Wallet[]} */ const out = [];
  for (const w of raw) {
    const address = typeof w?.address === "string" ? w.address.trim() : "";
    if (!isPublicKey(address) || out.some((o) => o.address === address)) continue;
    if (out.length >= MAX_WALLETS) break;
    out.push({ address, name: cleanName(w.name) });
  }
  return out;
}

/** @param {Wallet[]} list @param {string} address @param {string} [name] @returns {{ ok: true, list: Wallet[], wallet: Wallet, error?: undefined } | { ok: false, error: string, list?: undefined, wallet?: undefined }} */
export function addWallet(list, address, name = "") {
  const a = typeof address === "string" ? address.trim() : "";
  if (!a) return { ok: false, error: "Enter a wallet address." };
  if (!isPublicKey(a)) return { ok: false, error: "That isn't a Solana wallet address." };
  if (list.some((w) => w.address === a)) return { ok: false, error: "This wallet is already in your list." };
  if (list.length >= MAX_WALLETS) return { ok: false, error: `You can add up to ${MAX_WALLETS} wallets. Remove one first.` };
  const wallet = { address: a, name: cleanName(name) };
  return { ok: true, list: [...list, wallet], wallet };
}

/** @param {Wallet[]} list @param {string} address @param {string} name @returns {{ ok: true, list: Wallet[], wallet: Wallet, error?: undefined } | { ok: false, error: string, list?: undefined, wallet?: undefined }} */
export function renameWallet(list, address, name) {
  if (!list.some((w) => w.address === address)) return { ok: false, error: "This wallet isn't in your list." };
  const wallet = { address, name: cleanName(name) };
  return { ok: true, list: list.map((w) => (w.address === address ? wallet : w)), wallet };
}

/** @param {Wallet[]} list @param {string} address */
export const removeWallet = (list, address) => list.filter((w) => w.address !== address);
export const selectedIn = (list, selected) => (typeof selected === "string" && list.some((w) => w.address === selected) ? selected : list[0]?.address || "");

/** @returns {Unit} */
const cleanUnit = (unit) => (unit === "sol" ? "sol" : "usd");
const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const inUnit = (p, field, unit) => p?.[`${field}${unit === "sol" ? "Sol" : "Usd"}`];

/** @param {Array<Record<string, any>>} positions @param {Unit} [unit] */
export function portfolioTotals(positions, unit = "usd") {
  let value = 0, pnl = 0, fees = 0, weighted = 0, weight = 0, feeWeighted = 0, feeWeight = 0;
  for (const p of positions) {
    const worth = n(inUnit(p, "value", unit));
    if (worth > 0 && typeof p.fee24hPct === "number" && Number.isFinite(p.fee24hPct)) { feeWeighted += p.fee24hPct * worth; feeWeight += worth; }
    value += worth;
    pnl += n(inUnit(p, "pnl", unit));
    fees += n(inUnit(p, "unclaimed", unit));
    const pct = unit === "sol" ? p.pnlSolPct : p.pnlPct;
    const size = n(inUnit(p, "deposit", unit)) > 0 ? n(inUnit(p, "deposit", unit)) : worth;
    if (size > 0 && typeof pct === "number" && Number.isFinite(pct)) { weighted += pct * size; weight += size; }
  }
  return { value, pnl, fees, pct: weight > 0 ? weighted / weight : null, fee24hPct: feeWeight > 0 ? feeWeighted / feeWeight : null, mood: pnl < 0 ? "down" : "up" };
}

const GROUP_TYPES = /** @type {const} */ (["DLMM", "DLMM Pro", "DAMM v2", "Limit Orders"]);

/** @param {Array<Record<string, any>>} positions @param {Unit} [unit] */
export function groupByType(positions, unit = "usd") {
  const byValue = (a, b) => n(inUnit(b, "value", unit)) - n(inUnit(a, "value", unit));
  return GROUP_TYPES.map((type) => {
    const list = positions.filter((p) => p?.type === type).sort(byValue);
    return { type, positions: list, totals: portfolioTotals(list, unit) };
  }).filter((g) => g.positions.length);
}

/** @param {Array<Record<string, any>>} positions @param {Unit} [unit] */
export function groupByPool(positions, unit = "usd") {
  /** @type {Map<string, Array<Record<string, any>>>} */
  const pools = new Map();
  for (const p of positions) {
    const key = p.pool || p.address || "";
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key)?.push(p);
  }
  return [...pools.entries()].map(([pool, list]) => {
    const sorted = [...list].sort((a, b) => n(inUnit(b, "value", unit)) - n(inUnit(a, "value", unit))), first = sorted[0];
    return {
      pool, type: first.type, protocol: first.protocol ?? first.type, name: first.name, binStep: first.binStep ?? null, baseFeePct: first.baseFeePct ?? null,
      activePrice: sorted.find((p) => p.activePrice != null)?.activePrice ?? null, positions: sorted, totals: portfolioTotals(sorted, unit),
    };
  }).sort((a, b) => n(b.totals.value) - n(a.totals.value));
}

/** @param {Array<Record<string, any>>} positions @param {Unit} [unit] */
export function limitOrderPoolStats(positions, unit = "usd") {
  let buys = 0, sells = 0, fullyFilled = 0, filledVal = 0, unfilledVal = 0, pctSum = 0, pctWeight = 0, simpleSum = 0, simpleCount = 0;
  for (const p of positions) {
    if (p?.isAsk === false) buys++;
    else if (p?.isAsk === true) sells++;
    if (p?.fillStatus === "filled") fullyFilled++;
    filledVal += n(inUnit(p, "filled", unit));
    unfilledVal += n(inUnit(p, "unfilled", unit));
    if (typeof p?.filledPct === "number" && Number.isFinite(p.filledPct)) {
      const w = n(inUnit(p, "deposit", unit));
      if (w > 0) { pctSum += p.filledPct * w; pctWeight += w; }
      simpleSum += p.filledPct;
      simpleCount++;
    }
  }
  const totalVal = filledVal + unfilledVal;
  const rawPct = totalVal > 0 ? (filledVal / totalVal) * 100 : pctWeight > 0 ? pctSum / pctWeight : simpleCount > 0 ? simpleSum / simpleCount : null;
  const filledPct = rawPct == null ? null : Math.min(100, Math.max(0, rawPct));
  return { buys, sells, fullyFilled, filledPct };
}

const STRING_FIELDS = new Set(["address", "pool", "type", "protocol", "name", "status", "inputSymbol", "outputSymbol", "fillStatus"]);
const MINT_FIELDS = new Set(["mintX", "mintY"]);
const isPlain = (v) => !!v && typeof v === "object" && !Array.isArray(v);

function cleanPosition(p) {
  const validType = p?.type === "DLMM" || p?.type === "DLMM Pro" || p?.type === "DAMM v2" || (p?.type === "Limit Orders" && (p?.protocol === "DLMM" || p?.protocol === "DLMM Pro"));
  if (!isPlain(p) || !isPublicKey(p.address) || p.status !== "open" || !validType) return null;
  /** @type {Record<string, any>} */ const out = {};
  for (const [k, v] of Object.entries(p)) {
    if (STRING_FIELDS.has(k)) { if (typeof v === "string") out[k] = v; }
    else if (MINT_FIELDS.has(k)) { if (isPublicKey(v)) out[k] = v; }
    else if (k === "meteoraUrl") { if (isMeteoraPoolUrl(v)) out[k] = v; }
    else if (v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || isPlain(v) || Array.isArray(v)) out[k] = v;
  }
  if (!out.meteoraUrl && isPublicKey(out.pool)) out.meteoraUrl = meteoraPoolUrl(out.type === "Limit Orders" ? out.protocol : out.type, out.pool);
  return out;
}

/** @param {any} raw @param {Wallet[]} wallets @param {number} [now] @returns {Map<string, Snapshot>} */
export function sanitizeSnapshots(raw, wallets, now = Date.now()) {
  /** @type {Map<string, Snapshot>} */ const out = new Map();
  if (!isPlain(raw)) return out;
  for (const w of wallets) {
    const s = raw[w.address];
    if (!isPlain(s) || typeof s.at !== "number" || !Number.isFinite(s.at) || s.at > now + 60_000 || now - s.at > SNAPSHOT_MAX_AGE_MS || !Array.isArray(s.positions)) continue;
    out.set(w.address, { at: s.at, positions: /** @type {Array<Record<string, any>>} */ (s.positions.map(cleanPosition).filter(Boolean).slice(0, SNAPSHOT_MAX_POSITIONS)) });
  }
  return out;
}

/** @param {Map<string, Snapshot>} snapshots @param {Wallet[]} wallets */
export const saveSnapshots = (snapshots, wallets) => {
  /** @type {Record<string, Snapshot>} */ const value = {};
  for (const w of wallets) {
    const s = snapshots.get(w.address);
    if (s) value[w.address] = { at: s.at, positions: s.positions.slice(0, SNAPSHOT_MAX_POSITIONS) };
  }
  return extStorage.set({ [KEYS.portfolioSnapshot]: value }).catch(() => {});
};

/** @returns {Promise<{ wallets: Wallet[], selected: string, unit: Unit, snapshots: Map<string, Snapshot>, logos: Map<string, { logo: string | null, expires: number }> }>} */
export async function loadPortfolio() {
  try {
    const got = await extStorage.get([KEYS.portfolioWallets, KEYS.portfolioSelected, KEYS.portfolioUnit, KEYS.portfolioSnapshot, KEYS.tokenLogos]);
    const wallets = sanitizeWallets(got?.[KEYS.portfolioWallets]);
    return {
      wallets, selected: selectedIn(wallets, got?.[KEYS.portfolioSelected]), unit: cleanUnit(got?.[KEYS.portfolioUnit]),
      snapshots: sanitizeSnapshots(got?.[KEYS.portfolioSnapshot], wallets), logos: savedLogos(got?.[KEYS.tokenLogos], Date.now()),
    };
  } catch { return { wallets: [], selected: "", unit: "usd", snapshots: new Map(), logos: new Map() }; }
}

/** @param {Unit} unit */
export const saveUnit = (unit) => extStorage.set({ [KEYS.portfolioUnit]: cleanUnit(unit) }).catch(() => {});
/** @param {Wallet[]} wallets */
export const saveWallets = (wallets) => extStorage.set({ [KEYS.portfolioWallets]: wallets });
/** @param {string} selected */
export const saveSelected = (selected) => extStorage.set({ [KEYS.portfolioSelected]: selected }).catch(() => {});
