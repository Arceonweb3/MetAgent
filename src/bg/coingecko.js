// CoinGecko proxy client (circuit breaker, TTL cache, installs, DexScreener pair adapter)
import { KEYS, PROXY_URL, extApi, toFiniteNumber } from "../shared/protocol.js";
import { PROGRAMS, isOnCurveAddress } from "../shared/solana.js";
import { request, TIMEOUTS } from "./http.js";
import { createCache } from "./cache.js";
import { stripSolanaNetwork } from "./parse.js";
import { parseNewPools } from "./newpools.js";

const ANSWER_TTL_MS = 10_000, MISSING_TTL_MS = 30_000, BREAKER_MS = 60_000;
// A timeout alone is often a passing slow moment: CoinGecko is only skipped after this many in a row.
// An error answer (5xx, 401/403 from an expired key, 429) skips it at once.
const TIMEOUTS_TO_TRIP = 3;
// A retry is only worth it when at least this much of the timeout is left
const MIN_RETRY_MS = 800;
// The proxy's limit for one /v1/tokens?mints= call
const MULTI_MAX = 50;
// Watchlist name lookups arriving within this window share one batched call
const BATCH_WAIT_MS = 40;

const CG_FAILED = new Error("CoinGecko unavailable");

// ── Install ID ──
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** @type {Promise<string> | null} */
let installIdP = null;

/** This install's random ID, made once and kept in storage.local. Holds nothing about the user. */
export function installId() {
  if (!installIdP) {
    installIdP = (async () => {
      const store = extApi?.storage?.local;
      try {
        const saved = (await store?.get(KEYS.installId))?.[KEYS.installId];
        if (typeof saved === "string" && UUID.test(saved)) return saved;
      } catch { /* storage unavailable: use a fresh ID for this session */ }
      const id = crypto.randomUUID();
      try {
        await store?.set({ [KEYS.installId]: id });
      } catch { /* kept in memory only */ }
      return id;
    })();
  }
  return installIdP;
}

/** Replaces this install's ID with a fresh one (the account server already knows the old one). */
export async function newInstallId() {
  const id = crypto.randomUUID();
  installIdP = Promise.resolve(id);
  try {
    await extApi?.storage?.local?.set({ [KEYS.installId]: id });
  } catch { /* kept in memory only */ }
  return id;
}

// ── Requests ──
let downUntil = 0;
let timeoutsInRow = 0;
/** True while CoinGecko is being skipped after a failure. */
const coingeckoDown = () => Date.now() < downUntil;

const answers = createCache({ ttl: (v) => (v ? ANSWER_TTL_MS : MISSING_TTL_MS), max: 300 });

// One GET to the proxy. Resolves the JSON, or null for "not found" (404) and "bad address" (400).
// Rejects on any other failure.
async function getOnce(path, timeout) {
  const res = await request(PROXY_URL + path, {
    timeout,
    headers: { "X-MetAgent-Install": await installId() },
  });
  if (res.ok && res.json !== undefined) return res.json;
  if (res.status === 404 || res.status === 400) return null;
  const err = new Error(`proxy answered ${res.status}`);
  /** @type {any} */ (err).status = res.status;
  throw err;
}

/**
 * GETs a proxy route (path starts with /v1/). Resolves the JSON answer, or null when CoinGecko doesn't
 * know the address. Rejects when the request failed or CoinGecko is being skipped; the caller then
 * uses its fallback. Concurrent callers of one path share one request.
 * `trips: false` is for optional extras (token info): their failures never make CoinGecko skipped,
 * so a slow extra can't push the pool lookups onto the fallback.
 * @param {string} path
 * @param {{ timeout?: number, trips?: boolean }} [options]
 */
function cgGet(path, { timeout = TIMEOUTS.coingecko, trips = true } = {}) {
  const cached = answers.get(path);
  if (cached !== undefined) return Promise.resolve(cached);
  if (coingeckoDown()) return Promise.reject(CG_FAILED);
  return answers.load(path, async () => {
    const started = Date.now();
    const answered = (json) => {
      if (trips) timeoutsInRow = 0;
      return json;
    };
    let last;
    try {
      return answered(await getOnce(path, timeout));
    } catch (first) {
      last = first;
      // Retry once after a quick failure (network error, 5xx); a 429 or a timeout is not retried
      const left = timeout - (Date.now() - started);
      const status = /** @type {any} */ (first)?.status;
      const retryable = status == null ? first?.name !== "AbortError" : status >= 500;
      if (retryable && left >= MIN_RETRY_MS) {
        try {
          return answered(await getOnce(path, left));
        } catch (second) {
          last = second;
        }
      }
    }
    if (!trips) throw CG_FAILED;
    const timedOut = last?.name === "AbortError";
    timeoutsInRow = timedOut ? timeoutsInRow + 1 : 0;
    if (!timedOut || timeoutsInRow >= TIMEOUTS_TO_TRIP) {
      timeoutsInRow = 0;
      downUntil = Date.now() + BREAKER_MS;
      console.warn("[MetAgent Background] CoinGecko proxy unavailable, using the fallback for a minute");
    }
    throw CG_FAILED;
  });
}

// ── CoinGecko → MetAgent shapes ──

// CoinGecko dex IDs that need a different dexId or labels to match the DexScreener shape.
// `meteora` covers DLMM pools and may also cover DAMM v1, so it stays unlabelled: the Meteora search
// or the Data API check in src/bg/pools.js decides its type, and a pool neither API knows is hidden.
const DEX_MAP = Object.freeze({
  "meteora": { dexId: "meteora", labels: [] },
  "meteora-damm-v2": { dexId: "meteora", labels: ["DYN2"] },
  "meteora-dlmm-pro": { dexId: "meteora", labels: ["DLMM Pro"] },
  "pump-fun": { dexId: "pumpfun", labels: [] },
});

const num = (v) => toFiniteNumber(v);
const priceText = (v) => (num(v) != null ? String(v) : undefined);

function tokensById(included) {
  const map = new Map();
  for (const item of Array.isArray(included) ? included : []) {
    if (item?.type === "token" && item.id) map.set(item.id, item.attributes || {});
  }
  return map;
}

/** @param {any} pool @param {Map<string, any>} tokens */
export function poolToPair(pool, tokens) {
  const a = pool?.attributes;
  if (!a?.address) return null;
  const rel = pool.relationships || {};
  const side = (ref) => {
    const id = ref?.data?.id, t = tokens.get(id) || {};
    return { address: t.address || stripSolanaNetwork(id), name: t.name, symbol: t.symbol };
  };
  const dex = rel.dex?.data?.id || "";
  const mapped = DEX_MAP[dex] || { dexId: dex, labels: [] };
  const created = Date.parse(a.pool_created_at);
  return {
    chainId: "solana",
    dexId: mapped.dexId,
    pairAddress: a.address,
    labels: [...mapped.labels],
    baseToken: side(rel.base_token),
    quoteToken: side(rel.quote_token),
    // Like DexScreener: the base token's USD price, and quote tokens per base token
    priceUsd: priceText(a.base_token_price_usd),
    priceNative: priceText(a.base_token_price_quote_token),
    volume: { h24: num(a.volume_usd?.h24) ?? 0 },
    liquidity: { usd: num(a.reserve_in_usd) ?? 0 },
    priceChange: { h24: num(a.price_change_percentage?.h24) },
    // The base token's market cap and FDV, like DexScreener's
    marketCap: num(a.market_cap_usd) ?? undefined,
    fdv: num(a.fdv_usd) ?? undefined,
    pairCreatedAt: Number.isFinite(created) ? created : undefined,
  };
}

/**
 * #1 Every pool of a token (CoinGecko's top 20), as `{ pairs }` like DexScreener's /tokens answer.
 * Resolves null when CoinGecko knows no pool of it.
 * @param {string} mint
 */
export async function tokenPools(mint) {
  const answer = await cgGet(`/v1/token/${encodeURIComponent(mint)}/pools`);
  const tokens = tokensById(answer?.included);
  const pairs = (Array.isArray(answer?.data) ? answer.data : []).map((p) => poolToPair(p, tokens)).filter(Boolean);
  return pairs.length ? { pairs } : null;
}

/**
 * #2 One pool by its address, as `{ pair }` like DexScreener's /pairs answer, or null.
 * @param {string} address
 */
export async function poolByAddress(address) {
  const answer = await cgGet(`/v1/pool/${encodeURIComponent(address)}`);
  const pair = answer?.data ? poolToPair(answer.data, tokensById(answer.included)) : null;
  return pair ? { pair } : null;
}

/**
 * #3 A token's USD price, market cap and FDV, or null.
 * @param {string} mint
 * @returns {Promise<{ priceUsd: number | null, marketCap: number | null, fdv: number | null } | null>}
 */
export async function tokenMarket(mint) {
  const a = (await cgGet(`/v1/token/${encodeURIComponent(mint)}`))?.data?.attributes;
  if (!a) return null;
  const positive = (v) => {
    const n = num(v);
    return n != null && n > 0 ? n : null;
  };
  return { priceUsd: positive(a.price_usd), marketCap: positive(a.market_cap_usd), fdv: positive(a.fdv_usd) };
}

// Answers of /tokens/{mint}/info only change every few minutes (the proxy keeps them 10 min)
const INFO_TTL_MS = 5 * 60_000;
const infos = createCache({ ttl: (v) => (v ? INFO_TTL_MS : MISSING_TTL_MS), max: 100 });

const yesNo = (v) => (v === "yes" ? true : v === "no" ? false : null);
const percent = (v) => {
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
};

/**
 * The rug-check fields of a /tokens/{mint}/info answer's attributes, or null. Every field is null when
 * CoinGecko doesn't know it (brand-new tokens have no holder data or GT Score yet; `is_honeypot` is
 * mostly "unknown" on Solana). Authorities: true = still set, false = renounced.
 * @param {any} a
 * @returns {import("../shared/rugcheck.js").CoingeckoTokenInfo | null}
 */
export function parseTokenInfo(a) {
  if (!a || typeof a !== "object") return null;
  const count = num(a.holders?.count);
  const migrated = typeof a.launchpad_details?.migrated_destination_pool_address === "string"
    ? a.launchpad_details.migrated_destination_pool_address.trim() : "";
  return {
    holders: count != null && count >= 0 ? Math.round(count) : null,
    top10Pct: percent(a.holders?.distribution_percentage?.top_10),
    devHoldingPct: percent(a.developer_holding_percentage),
    honeypot: yesNo(a.is_honeypot),
    gtScore: percent(a.gt_score),
    mintAuthority: yesNo(a.mint_authority),
    freezeAuthority: yesNo(a.freeze_authority),
    migratedPool: migrated || null,
  };
}

/**
 * #4 A token's holder and safety data for the rug check, or null when CoinGecko doesn't know it or
 * failed. Never rejects: the rug check works without it. A failure is remembered for 30s.
 * @param {string} mint
 */
export function tokenInfo(mint) {
  return infos.load(mint, async () => {
    const answer = await cgGet(`/v1/token/${encodeURIComponent(mint)}/info`, { trips: false }).catch(() => null);
    return parseTokenInfo(answer?.data?.attributes);
  });
}

const topHoldersCache = createCache({ ttl: (v) => (v ? INFO_TTL_MS : MISSING_TTL_MS), max: 100 });

const BURN_ADDRESSES = new Set([
  PROGRAMS.SYSTEM,
  "1nc1nerator11111111111111111111111111111111",
  "deaddeaddeaddeaddeaddeaddeaddeaddeaddeaddea",
]);

const NON_SELLABLE_LABEL_RE = /\b(amm|lp|liquidity|pool|bonding\s*curve|lock(?:ed|er)?|vest(?:ing|ed)?|escrow|burn(?:ed|er)?|incinerator|dead\s*address|streamflow|raydium|meteora|orca|whirlpool|pumpswap|pump\.?fun|openbook|phoenix|lifinity|dlmm|damm|cpmm|clmm|dbc|launchlab|fluxbeam|saros|humidifi|zerofi|solfi|bonkswap|byreal|pancakeswap)\b/i;

/**
 * Parses `/tokens/{mint}/top_holders` attributes into sorted `{ address, pct, label }[]`, or null.
 * @param {any} a
 * @returns {{ address: string, pct: number, label: string | null }[] | null}
 */
// ── Launch origin (Helius via the proxy, see docs/proxima-detection.md) ──

const LAUNCH_TOOL_ID = /^[a-z0-9_-]{1,32}$/;
const LAUNCH_TIMEOUT_MS = 2500;

/**
 * Keeps only the fields the rug check uses from a /v1/token/:mint/launch answer.
 * @param {any} a
 * @returns {{ launchpad: "pump" | "other", matches: string[], createdAt: number | null } | null}
 */
export function parseLaunch(a) {
  if (!a || typeof a !== "object") return null;
  const launchpad = a.launchpad === "pump" ? "pump" : a.launchpad === "other" ? "other" : null;
  if (!launchpad) return null;
  const matches = Array.isArray(a.matches) ? [...new Set(a.matches.filter((m) => typeof m === "string" && LAUNCH_TOOL_ID.test(m)))] : [];
  const createdAt = num(a.createdAt);
  return { launchpad, matches, createdAt: createdAt != null && createdAt > 0 ? createdAt : null };
}

/**
 * The launch origin of a token, or null when the proxy could not tell (error, timeout, CoinGecko breaker).
 * Never rejects. One proxy GET; the caller caches the answer.
 * @param {string} mint
 */
export function tokenLaunch(mint) {
  return cgGet(`/v1/token/${encodeURIComponent(mint)}/launch`, { timeout: LAUNCH_TIMEOUT_MS, trips: false })
    .then(parseLaunch, () => null);
}

export function parseTopHolders(a) {
  if (!a || !Array.isArray(a.holders)) return null;
  const list = [];
  for (const h of a.holders) {
    const address = typeof h?.address === "string" ? h.address.trim() : "";
    const pct = percent(h?.percentage);
    const label = typeof h?.label === "string" && h.label.trim() ? h.label.trim() : null;
    if (address && pct != null) list.push({ address, pct, label });
  }
  if (!list.length) return null;
  list.sort((x, y) => y.pct - x.pct);
  return list;
}

/**
 * Fetches top token holders for `mint` via `/v1/token/:mint/top-holders`, or null on failure/miss.
 * Never trips the CoinGecko circuit breaker.
 * @param {string} mint
 */
export function tokenTopHolders(mint) {
  return topHoldersCache.load(mint, async () => {
    const answer = await cgGet(`/v1/token/${encodeURIComponent(mint)}/top-holders`, { timeout: Math.max(TIMEOUTS.coingecko, 4000), trips: false }).catch(() => null);
    return parseTopHolders(answer?.data?.attributes);
  });
}

/**
 * True when a top holder is known non-sellable (burn, excluded pool, AMM/locker label, or off-curve PDA).
 * @param {{ address?: string, label?: string | null } | null | undefined} holder
 * @param {Set<string> | null} [excludedAddrs]
 */
export function isNonSellableHolder(holder, excludedAddrs = null) {
  const addr = holder?.address;
  if (!addr) return true;
  if (BURN_ADDRESSES.has(addr) || excludedAddrs?.has(addr)) return true;
  if (holder.label && NON_SELLABLE_LABEL_RE.test(holder.label)) return true;
  return !isOnCurveAddress(addr);
}

/**
 * #6 Symbols and names of up to MULTI_MAX tokens in one call: Map mint -> { symbol, name }.
 * @param {string[]} mints
 */
async function tokenNamesMulti(mints) {
  const list = [...new Set(mints)].sort();
  const answer = await cgGet(`/v1/tokens?mints=${list.map(encodeURIComponent).join(",")}`);
  const out = new Map();
  for (const item of Array.isArray(answer?.data) ? answer.data : []) {
    const a = item?.attributes;
    if (a?.address) out.set(a.address, { symbol: a.symbol || "", name: a.name || "" });
  }
  return out;
}

// ── Batched name lookups ──
/** @type {Map<string, { resolve: (v: any) => void, reject: (e: any) => void }[]>} */
let pending = new Map();
/** @type {ReturnType<typeof setTimeout> | null} */
let batchTimer = null;

function flushNames() {
  const batch = pending;
  pending = new Map();
  batchTimer = null;
  const mints = [...batch.keys()];
  for (let i = 0; i < mints.length; i += MULTI_MAX) {
    const chunk = mints.slice(i, i + MULTI_MAX);
    tokenNamesMulti(chunk).then(
      (found) => chunk.forEach((m) => batch.get(m)?.forEach((w) => w.resolve(found.get(m) || null))),
      (err) => chunk.forEach((m) => batch.get(m)?.forEach((w) => w.reject(err)))
    );
  }
}

/**
 * One token's { symbol, name } (or null when CoinGecko doesn't know it). Lookups made within
 * BATCH_WAIT_MS of each other go out as one /v1/tokens?mints= call. Rejects when CoinGecko failed.
 * @param {string} mint
 */
export function tokenName(mint) {
  return new Promise((resolve, reject) => {
    const waiting = pending.get(mint) || [];
    waiting.push({ resolve, reject });
    pending.set(mint, waiting);
    if (pending.size >= MULTI_MAX) {
      if (batchTimer) clearTimeout(batchTimer);
      flushNames();
    } else if (!batchTimer) {
      batchTimer = setTimeout(flushNames, BATCH_WAIT_MS);
    }
  });
}

/**
 * #9 The 20 newest Meteora DLMM and DAMM v2 pools on Solana, newest first, as `{ pools }` (see
 * parseNewPools), or null when the answer is not a list. Rejects when the request failed. One answer
 * shared by every install (the proxy caches it 30s); the watchlist check reads it once a minute.
 * An optional extra: its failure never makes CoinGecko skipped for the pool lookups.
 */
export async function newMeteoraPools() {
  return parseNewPools(await cgGet("/v1/new-meteora-pools", { trips: false }));
}

