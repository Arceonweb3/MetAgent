/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: the popup's Discovery list
   The best Meteora pools to LP right now: the DLMM and DAMM v2 pools
   that earned the most fees per dollar of liquidity in the last 24 h
   (Fee/TVL), straight from Meteora's Data API pool lists (task DC6,
   12 Dec 2026). Tiny pools are left out: below a TVL floor the ratio
   is meaningless (a $0.00001 pool shows 10^12 %). The popup sorts
   the list itself.
   ────────────────────────────────────────────────────────────── */

import { meteoraPoolUrl, baseTokenOf, TRUSTED_QUOTE_MINTS_LOWER } from "../shared/pools.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";

// Floors for a pool worth LPing: less liquidity or trading than this gives a noisy, misleading Fee/TVL
const MIN_LP_TVL_USD = 10_000;
const MIN_LP_VOLUME_24H_USD = 10_000;
const MAX_DISCOVERY_POOLS = 20;

/**
 * Meteora's pool list query (the same for DLMM and DAMM v2): highest 24h Fee/TVL first, above the floors.
 * The answer is filtered again here, in case the API ignores `filter_by`.
 */
export const LP_POOLS_QUERY = `pools?page=1&page_size=${MAX_DISCOVERY_POOLS}&sort_by=fee_tvl_ratio_24h:desc&filter_by=${
  encodeURIComponent(`tvl>=${MIN_LP_TVL_USD} && volume_24h>=${MIN_LP_VOLUME_24H_USD}`)}`;

/**
 * @typedef {{
 *   address: string, type: "DLMM" | "DAMM v2",
 *   baseSymbol: string, quoteSymbol: string, baseMint: string, quoteMint: string,
 *   baseLogo: string | null, quoteLogo: string | null,
 *   volume24h: number, tvl: number | null, volTvl: number | null,
 *   fees24h: number | null, feeTvl24h: number | null,
 *   priceChange24h: number | null, createdAt: number | null, meteoraUrl: string,
 *   fdvUsd: number | null, tvlSource: "meteora" | "coingecko" | null,
 *   risk: "high" | "caution" | "low" | null, riskReasons: string[]
 * }} DiscoveryPool
 * `feeTvl24h` is a percentage: 31.8 = the pool earned 31.8 % of its TVL in fees in 24 h.
 */

/** A finite number, or null */
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** A value that already is a finite number (Meteora's list sends numbers; text is not trusted as one), or null */
const realNum = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The risk check on a pool's token, from Meteora's pool data (no extra requests) */
function riskOf(pool, info, now) {
  const reasons = [];
  let hard = info.is_blacklisted === true;
  if (hard) reasons.push("Blacklisted by Meteora");
  const x = info.token_x || {};
  const y = info.token_y || {};
  const isQuote = (t) => TRUSTED_QUOTE_MINTS_LOWER.has(String(t?.address || "").toLowerCase());
  let caution = false;
  if (!(isQuote(x) && isQuote(y))) {
    const side = baseTokenOf({ mint: x.address, t: x }, { mint: y.address, t: y }).t;
    // A token Meteora verified that still has a freeze authority is a regulated issuer (tokenized stocks
    // like xStocks, Backpack Securities): the key is for compliance. No warning at all (user, 11 Dec 2026),
    // unless Meteora blacklisted the pool
    if (side.is_verified === true && side.freeze_authority_disabled === false) {
      return hard ? { risk: "high", riskReasons: reasons } : { risk: "low", riskReasons: [] };
    }
    const created = num(info.created_at);
    const verdict = evaluateTokenRugRisk({
      mint: side.address,
      holders: num(side.holders),
      fdvUsd: pool.fdvUsd,
      createdAtMs: created !== null && created > 0 ? created : pool.createdAt,
      nowMs: now,
      freezeAuthorityDisabledHint: typeof side.freeze_authority_disabled === "boolean" ? side.freeze_authority_disabled : undefined,
    });
    for (const f of verdict.hardFlags) reasons.push(f.short);
    for (const f of verdict.cautionFlags) reasons.push(f.short);
    hard = hard || verdict.hardFlags.length > 0;
    caution = verdict.cautionFlags.length > 0;
  }
  return { risk: hard ? "high" : caution ? "caution" : "low", riskReasons: reasons };
}

/**
 * One Meteora list entry as a DiscoveryPool, or null when it is not worth showing (blacklisted, under the
 * floors, no Fee/TVL) or malformed.
 * @param {any} info
 * @param {"DLMM" | "DAMM v2"} type
 * @param {number} now
 * @returns {DiscoveryPool | null}
 */
function lpPoolOf(info, type, now) {
  const address = info?.address;
  if (typeof address !== "string" || !address || info.is_blacklisted === true) return null;
  const tvl = realNum(info.tvl);
  const volume24h = realNum(info.volume?.["24h"]);
  const feeTvl24h = realNum(info.fee_tvl_ratio?.["24h"]);
  if (tvl === null || tvl < MIN_LP_TVL_USD) return null;
  if (volume24h === null || volume24h < MIN_LP_VOLUME_24H_USD) return null;
  if (feeTvl24h === null || feeTvl24h < 0) return null;
  const x = info.token_x || {};
  const y = info.token_y || {};
  const base = baseTokenOf({ mint: x.address, t: x }, { mint: y.address, t: y }).t;
  const quote = base === x ? y : x;
  const sym = (t) => (typeof t.symbol === "string" && t.symbol.trim() ? t.symbol.trim().slice(0, 40) : "?");
  const mint = (t) => (typeof t.address === "string" ? t.address : "");
  const created = num(info.created_at);
  const fdv = num(base.market_cap);
  /** @type {DiscoveryPool} */
  const pool = {
    address,
    type,
    baseSymbol: sym(base),
    quoteSymbol: sym(quote),
    baseMint: mint(base),
    quoteMint: mint(quote),
    baseLogo: null,
    quoteLogo: null,
    volume24h,
    tvl,
    volTvl: volume24h / tvl,
    fees24h: realNum(info.fees?.["24h"]),
    feeTvl24h,
    priceChange24h: null,
    createdAt: created !== null && created > 0 ? created : null,
    meteoraUrl: meteoraPoolUrl(type, address),
    fdvUsd: fdv !== null && fdv > 0 ? fdv : null,
    tvlSource: "meteora",
    risk: null,
    riskReasons: [],
  };
  try {
    Object.assign(pool, riskOf(pool, info, now));
  } catch {
    // no verdict: no badge
  }
  return pool;
}

/**
 * Meteora's DLMM and DAMM v2 pool lists as one ranked Discovery list: highest 24h Fee/TVL first (equal
 * values keep DLMM first, then DAMM v2, each in the answer's order), at most 20. A side that failed is
 * null. Never throws: a malformed answer or pool is skipped.
 * @param {{ dlmm?: any, damm?: any }} answers
 * @param {{ now?: number }} [options]
 * @returns {DiscoveryPool[]}
 */
export function rankLpPools({ dlmm = null, damm = null } = {}, { now = Date.now() } = {}) {
  const seen = new Set();
  /** @type {DiscoveryPool[]} */
  const pools = [];
  for (const [answer, type] of /** @type {const} */ ([[dlmm, "DLMM"], [damm, "DAMM v2"]])) {
    if (!Array.isArray(answer?.data)) continue;
    for (const info of answer.data) {
      /** @type {DiscoveryPool | null} */
      let pool = null;
      try {
        pool = lpPoolOf(info, type, now);
      } catch {
        // one odd pool never breaks the list
      }
      if (!pool || seen.has(pool.address)) continue;
      seen.add(pool.address);
      pools.push(pool);
    }
  }
  return pools
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (b.p.feeTvl24h ?? 0) - (a.p.feeTvl24h ?? 0) || a.i - b.i)
    .slice(0, MAX_DISCOVERY_POOLS)
    .map(({ p }) => p);
}

/**
 * The Discovery list as the popup gets it (MSG.DISCOVERY_POOLS), loaded as fast as the sources allow:
 * - the DLMM and DAMM v2 lists are asked at the same time; one failing still shows the other's pools,
 *   both failing is a failure;
 * - one load at a time: messages that arrive while it runs (the nav tab's hover prefetch, then the click)
 *   share it;
 * - a successful answer is reused for `reuseMs`; a failure is never reused;
 * - Meteora has no logos: Jupiter's are filled in afterwards (a failure keeps the monograms).
 * Never rejects: a failure answers { success: false, error }.
 * @param {{
 *   listPools: (type: "DLMM" | "DAMM v2") => Promise<any>,
 *   fillLogos: (pools: DiscoveryPool[]) => Promise<DiscoveryPool[]>,
 *   reuseMs?: number,
 *   now?: () => number,
 * }} deps
 * @returns {() => Promise<{ success: true, pools: DiscoveryPool[], hiddenEmpty: number, fetchedAt: number } | { success: false, error: string }>}
 */
export function createDiscoveryLoader({ listPools, fillLogos, reuseMs = 15_000, now = Date.now }) {
  /** @typedef {{ success: true, pools: DiscoveryPool[], hiddenEmpty: number, fetchedAt: number }} Loaded */
  /** @type {Promise<Loaded | { success: false, error: string }> | null} */
  let running = null;
  /** @type {Loaded | null} */
  let last = null;
  const ask = (type) => Promise.resolve().then(() => listPools(type)).then((a) => ({ ok: true, a }), () => ({ ok: false, a: null }));
  /** @returns {Promise<Loaded>} */
  const loadOnce = async () => {
    const [dlmm, damm] = await Promise.all([ask("DLMM"), ask("DAMM v2")]);
    if (!dlmm.ok && !damm.ok) throw new Error("Couldn't load pools");
    const ranked = rankLpPools({ dlmm: dlmm.a, damm: damm.a }, { now: now() });
    let pools = ranked;
    try {
      const filled = await fillLogos(ranked);
      const byAddress = new Map((Array.isArray(filled) ? filled : []).map((p) => [p?.address, p]));
      pools = ranked.map((p) => {
        const f = byAddress.get(p.address);
        return { ...p, baseLogo: f?.baseLogo || null, quoteLogo: f?.quoteLogo || null };
      });
    } catch {
      // no logos: monograms
    }
    return { success: /** @type {const} */ (true), pools, hiddenEmpty: 0, fetchedAt: now() };
  };
  return function load() {
    if (last && now() - last.fetchedAt < reuseMs) return Promise.resolve(last);
    running ??= loadOnce().then(
      (answer) => { last = answer; return answer; },
      (err) => ({ success: /** @type {const} */ (false), error: err?.message || "Couldn't load pools" }),
    ).finally(() => { running = null; });
    return running;
  };
}
