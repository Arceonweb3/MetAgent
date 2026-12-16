// Discovery list: top 20 DLMM, DLMM Pro & DAMM v2 pools by 24h Fee/TVL with TVL & vol floors + rug check
import { toFiniteNumber } from "../shared/protocol.js";
import { meteoraPoolUrl, baseTokenOf, TRUSTED_QUOTE_MINTS_LOWER } from "../shared/pools.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";

const MIN_LP_TVL_USD = 10_000, MIN_LP_VOLUME_24H_USD = 10_000, MAX_DISCOVERY_POOLS = 20;

export const LP_POOLS_QUERY = `pools?page=1&page_size=${MAX_DISCOVERY_POOLS}&sort_by=fee_tvl_ratio_24h:desc&filter_by=${
  encodeURIComponent(`tvl>=${MIN_LP_TVL_USD} && volume_24h>=${MIN_LP_VOLUME_24H_USD}`)}`;

/**
 * @typedef {{
 *   address: string, type: "DLMM" | "DLMM Pro" | "DAMM v2",
 *   baseSymbol: string, quoteSymbol: string, baseMint: string, quoteMint: string,
 *   baseLogo: string | null, quoteLogo: string | null,
 *   volume24h: number, tvl: number | null, volTvl: number | null,
 *   fees24h: number | null, feeTvl24h: number | null,
 *   priceChange24h: number | null, createdAt: number | null, meteoraUrl: string,
 *   fdvUsd: number | null, tvlSource: "meteora" | "coingecko" | null,
 *   risk: "high" | "caution" | "low" | null, riskReasons: string[]
 * }} DiscoveryPool
 */

const realNum = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function riskOf(pool, info, now) {
  const reasons = [];
  let hard = info.is_blacklisted === true;
  if (hard) reasons.push("Blacklisted by Meteora");
  const x = info.token_x || {}, y = info.token_y || {};
  const isQuote = (t) => TRUSTED_QUOTE_MINTS_LOWER.has(String(t?.address || "").toLowerCase());
  let caution = false;
  if (!(isQuote(x) && isQuote(y))) {
    const side = baseTokenOf({ mint: x.address, t: x }, { mint: y.address, t: y }).t;
    // Verified tokens with freeze authority are regulated issuers (e.g. tokenized stocks): skip freeze check, keep caution checks
    const regulatedIssuer = side.is_verified === true && side.freeze_authority_disabled === false;
    const created = toFiniteNumber(info.created_at);
    const verdict = evaluateTokenRugRisk({
      mint: side.address,
      holders: toFiniteNumber(side.holders),
      fdvUsd: pool.fdvUsd,
      createdAtMs: created !== null && created > 0 ? created : pool.createdAt,
      nowMs: now,
      freezeAuthorityDisabledHint: regulatedIssuer ? undefined
        : typeof side.freeze_authority_disabled === "boolean" ? side.freeze_authority_disabled : undefined,
    });
    for (const f of verdict.hardFlags) reasons.push(f.short);
    for (const f of verdict.cautionFlags) reasons.push(f.short);
    hard = hard || verdict.hardFlags.length > 0;
    caution = verdict.cautionFlags.length > 0;
  }
  return { risk: hard ? "high" : caution ? "caution" : "low", riskReasons: reasons };
}

function lpPoolOf(info, type, now) {
  const address = info?.address;
  if (typeof address !== "string" || !address || info.is_blacklisted === true) return null;
  const tvl = realNum(info.tvl), volume24h = realNum(info.volume?.["24h"]), feeTvl24h = realNum(info.fee_tvl_ratio?.["24h"]);
  if (tvl === null || tvl < MIN_LP_TVL_USD || volume24h === null || volume24h < MIN_LP_VOLUME_24H_USD || feeTvl24h === null || feeTvl24h < 0) return null;
  const x = info.token_x || {}, y = info.token_y || {};
  const base = baseTokenOf({ mint: x.address, t: x }, { mint: y.address, t: y }).t;
  const quote = base === x ? y : x;
  const sym = (t) => (typeof t.symbol === "string" && t.symbol.trim() ? t.symbol.trim().slice(0, 40) : "?");
  const created = toFiniteNumber(info.created_at), fdv = toFiniteNumber(base.market_cap);
  /** @type {DiscoveryPool} */
  const pool = {
    address, type,
    baseSymbol: sym(base), quoteSymbol: sym(quote),
    baseMint: typeof base.address === "string" ? base.address : "",
    quoteMint: typeof quote.address === "string" ? quote.address : "",
    baseLogo: null, quoteLogo: null,
    volume24h, tvl, volTvl: volume24h / tvl,
    fees24h: realNum(info.fees?.["24h"]), feeTvl24h, priceChange24h: null,
    createdAt: created !== null && created > 0 ? created : null,
    meteoraUrl: meteoraPoolUrl(type, address),
    fdvUsd: fdv !== null && fdv > 0 ? fdv : null,
    tvlSource: "meteora", risk: null, riskReasons: [],
  };
  try { Object.assign(pool, riskOf(pool, info, now)); } catch {}
  return pool;
}

/** @param {{ dlmm?: any, dlmmPro?: any, damm?: any }} [answers] @param {{ now?: number }} [options] @returns {DiscoveryPool[]} */
export function rankLpPools({ dlmm = null, dlmmPro = null, damm = null } = {}, { now = Date.now() } = {}) {
  const seen = new Set();
  /** @type {DiscoveryPool[]} */
  const pools = [];
  for (const [answer, type] of /** @type {const} */ ([[dlmm, "DLMM"], [dlmmPro, "DLMM Pro"], [damm, "DAMM v2"]])) {
    for (const info of Array.isArray(answer?.data) ? answer.data : []) {
      /** @type {DiscoveryPool | null} */
      let pool = null;
      try { pool = lpPoolOf(info, type, now); } catch {}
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
 * @param {{ listPools: (type: "DLMM" | "DLMM Pro" | "DAMM v2") => Promise<any>, fillLogos: (pools: DiscoveryPool[]) => Promise<DiscoveryPool[]>, reuseMs?: number, now?: () => number }} deps
 * @returns {() => Promise<{ success: true, pools: DiscoveryPool[], hiddenEmpty: number, fetchedAt: number } | { success: false, error: string }>}
 */
export function createDiscoveryLoader({ listPools, fillLogos, reuseMs = 15_000, now = Date.now }) {
  /** @typedef {{ success: true, pools: DiscoveryPool[], hiddenEmpty: number, fetchedAt: number }} Loaded */
  /** @type {Promise<Loaded | { success: false, error: string }> | null} */
  let running = null;
  /** @type {Loaded | null} */
  let last = null;
  const ask = (type) => Promise.resolve().then(() => listPools(type)).then((a) => ({ ok: true, a }), () => ({ ok: false, a: null }));
  /** @returns {Promise<{ answer: Loaded, complete: boolean }>} */
  const loadOnce = async () => {
    const [dlmm, dlmmPro, damm] = await Promise.all([ask("DLMM"), ask("DLMM Pro"), ask("DAMM v2")]);
    if (!dlmm.ok && !dlmmPro.ok && !damm.ok) throw new Error("Couldn't load pools");
    const ranked = rankLpPools({ dlmm: dlmm.a, dlmmPro: dlmmPro.a, damm: damm.a }, { now: now() });
    let pools = ranked;
    try {
      const filled = await fillLogos(ranked);
      const byAddress = new Map((Array.isArray(filled) ? filled : []).map((p) => [p?.address, p]));
      pools = ranked.map((p) => {
        const f = byAddress.get(p.address);
        return { ...p, baseLogo: f?.baseLogo || null, quoteLogo: f?.quoteLogo || null };
      });
    } catch {}
    return { answer: { success: /** @type {const} */ (true), pools, hiddenEmpty: 0, fetchedAt: now() }, complete: dlmm.ok && dlmmPro.ok && damm.ok };
  };
  return function load() {
    if (last && now() - last.fetchedAt < reuseMs) return Promise.resolve(last);
    running ??= loadOnce().then(
      ({ answer, complete }) => { if (complete) last = answer; return answer; },
      (err) => ({ success: /** @type {const} */ (false), error: err?.message || "Couldn't load pools" }),
    ).finally(() => { running = null; });
    return running;
  };
}
