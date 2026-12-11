/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: the popup's Discovery list
   The 20 Meteora DLMM and DAMM v2 pools with the most 24h volume,
   from the proxy's /v1/top-meteora-pools (one cached answer shared
   by every install). The popup sorts the list itself.
   ────────────────────────────────────────────────────────────── */

import { meteoraPoolUrl, baseTokenOf, TRUSTED_QUOTE_MINTS_LOWER } from "../shared/pools.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";

// A pool with less liquidity than this on Meteora is empty (often drained after a rug): not shown
const MIN_DISCOVERY_TVL_USD = 1000;

/**
 * @typedef {{
 *   address: string, type: "DLMM" | "DAMM v2",
 *   baseSymbol: string, quoteSymbol: string, baseMint: string, quoteMint: string,
 *   baseLogo: string | null, quoteLogo: string | null,
 *   volume24h: number, tvl: number | null, volTvl: number | null,
 *   priceChange24h: number | null, createdAt: number | null, meteoraUrl: string,
 *   fdvUsd: number | null, tvlSource: "meteora" | "coingecko" | null,
 *   risk: "high" | "caution" | "low" | null, riskReasons: string[]
 * }} DiscoveryPool
 */

// GeckoTerminal's dex ids. Its `meteora` id is DLMM (plus a few old DAMM v1 pools it can't tell apart)
const TYPE_OF_DEX = { meteora: "DLMM", "meteora-damm-v2": "DAMM v2" };

// Token logos are shown only from CoinGecko's own image hosts (https)
const LOGO_HOSTS = new Set(["coin-images.coingecko.com", "assets.geckoterminal.com"]);
// CoinGecko's "no image" placeholder: missing.png, missing_small.png, …
const PLACEHOLDER_LOGO = /^missing(_[a-z0-9]+)?\.png$/i;

/**
 * A token's `image_url` as a logo we can show, or null: https on a CoinGecko image host, not the
 * "no image" placeholder. coin-images sizes /large/ and /thumb/ become /small/ (about 4 KB, sharp at 22 px).
 * @param {unknown} raw
 * @returns {string | null}
 */
export function logoUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !LOGO_HOSTS.has(u.hostname)) return null;
  const last = u.pathname.split("/").pop() || "";
  if (PLACEHOLDER_LOGO.test(decodeURIComponentSafe(last))) return null;
  if (u.hostname === "coin-images.coingecko.com") u.pathname = u.pathname.replace(/\/(large|thumb)\//, "/small/");
  return u.href;
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const stripNetwork = (id) => (typeof id === "string" ? id.replace(/^solana_/, "") : "");

/** A finite number from a CoinGecko string/number, or null */
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * The proxy's megafilter answer as a list of pools, in the answer's order. Never throws:
 * a malformed answer gives an empty list.
 * @param {any} answer
 * @returns {DiscoveryPool[]}
 */
export function parseTopPools(answer) {
  if (!Array.isArray(answer?.data)) return [];
  // Token address → symbol and logo, from `included`
  const symbols = new Map();
  const logos = new Map();
  if (Array.isArray(answer.included)) {
    for (const t of answer.included) {
      try {
        const a = t?.attributes;
        if (!a || typeof a.address !== "string") continue;
        if (typeof a.symbol === "string" && a.symbol) symbols.set(a.address, a.symbol);
        const logo = logoUrl(a.image_url);
        if (logo) logos.set(a.address, logo);
      } catch {
        // one odd token never breaks the list
      }
    }
  }
  const seen = new Set();
  /** @type {DiscoveryPool[]} */
  const pools = [];
  for (const p of answer.data) {
    try {
      const a = p?.attributes;
      const address = a?.address;
      if (typeof address !== "string" || !address || seen.has(address)) continue;
      const rel = p.relationships || {};
      const type = TYPE_OF_DEX[rel.dex?.data?.id];
      if (!type) continue;
      const baseMint = stripNetwork(rel.base_token?.data?.id);
      const quoteMint = stripNetwork(rel.quote_token?.data?.id);
      const [nameBase = "", nameQuote = ""] = typeof a.name === "string" ? a.name.split(" / ") : [];
      const tvlRaw = num(a.reserve_in_usd);
      const tvl = tvlRaw !== null && tvlRaw > 0 ? tvlRaw : null; // GeckoTerminal answers 0 for DAMM v2 pools
      const volume24h = num(a.volume_usd?.h24) ?? 0;
      const fdv = num(a.fdv_usd);
      const created = typeof a.pool_created_at === "string" ? Date.parse(a.pool_created_at) : NaN;
      seen.add(address);
      pools.push({
        address,
        type,
        baseSymbol: symbols.get(baseMint) || nameBase.trim() || "?",
        quoteSymbol: symbols.get(quoteMint) || nameQuote.trim() || "?",
        baseMint,
        quoteMint,
        baseLogo: logos.get(baseMint) ?? null,
        quoteLogo: logos.get(quoteMint) ?? null,
        volume24h,
        tvl,
        volTvl: tvl === null ? null : volume24h / tvl,
        priceChange24h: num(a.price_change_percentage?.h24),
        createdAt: Number.isFinite(created) ? created : null,
        meteoraUrl: meteoraPoolUrl(type, address),
        fdvUsd: fdv !== null && fdv > 0 ? fdv : null,
        tvlSource: tvl === null ? null : "coingecko",
        risk: null,
        riskReasons: [],
      });
    } catch {
      // one odd pool never breaks the list
    }
  }
  return pools;
}

/** The risk check on a pool's token, from Meteora's pool details (no extra requests) */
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
 * Checks each pool against Meteora's own data: its real TVL (GeckoTerminal gives 0 for DAMM v2), whether a
 * `meteora` pool really is DLMM (DAMM v1 / DLMM Pro are left out), empty pools left out (counted), and a
 * risk check of the pool's token. Never rejects; a failed lookup keeps the pool with its CoinGecko values.
 * @param {DiscoveryPool[]} pools
 * @param {{ fetchPool: (type: string, address: string) => Promise<any>, now?: number }} deps
 * @returns {Promise<{ pools: DiscoveryPool[], hiddenEmpty: number }>}
 */
export async function enrichDiscoveryPools(pools, { fetchPool, now = Date.now() }) {
  const list = Array.isArray(pools) ? pools : [];
  const checked = await Promise.all(list.map(async (pool) => {
    let info;
    try {
      info = await fetchPool(pool.type, pool.address);
    } catch {
      return { pool, state: "failed" };
    }
    if (info === null || info === undefined) return { pool, state: "missing" };
    const tvl = num(info?.tvl);
    if (tvl === null || tvl < 0) return { pool, state: "failed" };
    if (tvl < MIN_DISCOVERY_TVL_USD) return { pool, state: "empty" };
    try {
      return { pool: { ...pool, tvl, tvlSource: "meteora", volTvl: tvl > 0 ? pool.volume24h / tvl : null, ...riskOf(pool, info, now) }, state: "ok" };
    } catch {
      return { pool: { ...pool, tvl, tvlSource: "meteora", volTvl: tvl > 0 ? pool.volume24h / tvl : null }, state: "ok" };
    }
  }));
  const out = [];
  let hiddenEmpty = 0;
  for (const { pool, state } of checked) {
    if (state === "empty") hiddenEmpty++;
    else if (state === "missing" && pool.type === "DLMM") continue; // DAMM v1 or DLMM Pro, not a DLMM pool
    else out.push(state === "ok" ? pool : { ...pool, tvlSource: pool.tvl === null ? null : "coingecko", risk: null, riskReasons: [] });
  }
  return { pools: out, hiddenEmpty };
}

/**
 * The Discovery list as the popup gets it (MSG.DISCOVERY_POOLS), loaded as fast as the sources allow:
 * - one load at a time: messages that arrive while it runs (the nav tab's hover prefetch, then the click)
 *   share it;
 * - a successful answer is reused for `reuseMs` (the proxy caches the list 30 s, Meteora its pool details
 *   10 s, so a new load within that time would bring the same data); a failure is never reused;
 * - Meteora's pool details and Jupiter's logos (for sides CoinGecko has no logo for) are asked at the
 *   same time: both only need the CoinGecko list, so the wait is the slower of the two, not their sum.
 * Never rejects: a failure answers { success: false, error }.
 * @param {{
 *   topPools: () => Promise<DiscoveryPool[]>,
 *   fetchPool: (type: string, address: string) => Promise<any>,
 *   fillLogos: (pools: DiscoveryPool[]) => Promise<DiscoveryPool[]>,
 *   reuseMs?: number,
 *   now?: () => number,
 * }} deps
 * @returns {() => Promise<{ success: true, pools: DiscoveryPool[], hiddenEmpty: number, fetchedAt: number } | { success: false, error: string }>}
 */
export function createDiscoveryLoader({ topPools, fetchPool, fillLogos, reuseMs = 15_000, now = Date.now }) {
  /** @typedef {{ success: true, pools: DiscoveryPool[], hiddenEmpty: number, fetchedAt: number }} Loaded */
  /** @type {Promise<Loaded | { success: false, error: string }> | null} */
  let running = null;
  /** @type {Loaded | null} */
  let last = null;
  /** @returns {Promise<Loaded>} */
  const loadOnce = async () => {
    const raw = await topPools();
    const [{ pools, hiddenEmpty }, filled] = await Promise.all([
      enrichDiscoveryPools(raw, { fetchPool, now: now() }),
      fillLogos(raw).catch(() => raw),
    ]);
    const logosOf = new Map((Array.isArray(filled) ? filled : []).map((p) => [p.address, p]));
    const withLogos = pools.map((p) => {
      const f = logosOf.get(p.address);
      return { ...p, baseLogo: p.baseLogo || f?.baseLogo || null, quoteLogo: p.quoteLogo || f?.quoteLogo || null };
    });
    return { success: /** @type {const} */ (true), pools: withLogos, hiddenEmpty, fetchedAt: now() };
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
