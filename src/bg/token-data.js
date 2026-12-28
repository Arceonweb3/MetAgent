// Token data from MetAgent's proxy: Jupiter (price, holders, names), CoinGecko (GT Score), Helius
// (launch origin) and the Meteora new-pool feed. Everything here is an extra on top of the pool lists,
// which the browser loads itself from Meteora and DexScreener (src/bg/pools/enrich.js).
import { KEYS, PROXY_URL, extApi, toFiniteNumber } from "../shared/protocol.js";
import { request, TIMEOUTS } from "./http.js";
import { createCache } from "./cache.js";
import { parseNewPools } from "./newpools.js";

const TOKEN_TTL_MS = 30_000, FAILED_TTL_MS = 30_000;
const SCORE_TTL_MS = 60 * 60_000, SCORE_FAILED_TTL_MS = 10 * 60_000, SCORE_TIMEOUT_MS = 2500;
// A retry is only worth it when at least this much of the timeout is left
const MIN_RETRY_MS = 800;
// The proxy's limit for one /v1/tokens?mints= call
const MULTI_MAX = 50;
// Watchlist name lookups arriving within this window share one batched call
const BATCH_WAIT_MS = 40;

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

// One GET to the proxy. Resolves the JSON, or null for "not found" (404) and "bad address" (400).
// Rejects on any other failure. A 429 pauses nothing: it may concern one source only, and the
// callers remember a failure themselves.
async function getOnce(path, timeout) {
  const res = await request(PROXY_URL + path, {
    timeout,
    headers: { "X-MetAgent-Install": await installId() },
    pauseOn429: false,
  });
  if (res.ok && res.json !== undefined) return res.json;
  if (res.status === 404 || res.status === 400) return null;
  const err = new Error(`proxy answered ${res.status}`);
  /** @type {any} */ (err).status = res.status;
  throw err;
}

/**
 * GETs a proxy route (path starts with /v1/). Resolves the JSON answer, or null when the source doesn't
 * know the address. Retries once after a quick failure (network error, 5xx), never after a 429 or a timeout.
 * @param {string} path @param {number} [timeout]
 */
async function proxyGet(path, timeout = TIMEOUTS.tokenData) {
  const started = Date.now();
  try {
    return await getOnce(path, timeout);
  } catch (err) {
    const left = timeout - (Date.now() - started), status = /** @type {any} */ (err)?.status;
    const retryable = status == null ? err?.name !== "AbortError" : status >= 500;
    if (!retryable || left < MIN_RETRY_MS) throw err;
    return getOnce(path, left);
  }
}

// ── Token price, holders and safety data ──

const num = (v) => toFiniteNumber(v);
const yesNo = (v) => (v === "yes" ? true : v === "no" ? false : null);
const percent = (v) => {
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
};

/** Attributes of /v1/token/:mint/info (null: unknown or failed). Price and holders share this one answer. */
const tokens = createCache({ ttl: (v) => (v ? TOKEN_TTL_MS : FAILED_TTL_MS), max: 100 });
const tokenAttributes = (mint) => tokens.load(mint, () =>
  proxyGet(`/v1/token/${encodeURIComponent(mint)}/info`).then((a) => a?.data?.attributes ?? null, () => null));

/**
 * A token's USD price, market cap and FDV, or null when unknown. Never rejects.
 * @param {string} mint
 * @returns {Promise<{ priceUsd: number | null, marketCap: number | null, fdv: number | null } | null>}
 */
export async function tokenMarket(mint) {
  const a = await tokenAttributes(mint);
  if (!a) return null;
  const positive = (v) => {
    const n = num(v);
    return n != null && n > 0 ? n : null;
  };
  return { priceUsd: positive(a.price_usd), marketCap: positive(a.market_cap_usd), fdv: positive(a.fdv_usd) };
}

/** @param {any} a @returns {{ gtScore: number | null, honeypot: boolean | null }} */
function parseScore(a) {
  return { gtScore: percent(a?.gtScore), honeypot: typeof a?.honeypot === "boolean" ? a.honeypot : null };
}

const scores = createCache({ ttl: (v) => (v ? SCORE_TTL_MS : SCORE_FAILED_TTL_MS), max: 200 });
const tokenScore = (mint) => scores.load(mint, () =>
  proxyGet(`/v1/token/${encodeURIComponent(mint)}/score`, SCORE_TIMEOUT_MS).then((a) => (a ? parseScore(a) : null), () => null));

/**
 * The rug-check fields of a token's attributes, or null. Every field is null when the source doesn't know
 * it. Authorities: true = still set, false = renounced. The top 10 leave out pools and lockers.
 * @param {any} a @param {{ gtScore: number | null, honeypot: boolean | null } | null} [score]
 * @returns {import("../shared/rugcheck.js").TokenInfo | null}
 */
export function parseTokenInfo(a, score = null) {
  const known = !!a && typeof a === "object";
  if (!known && score?.gtScore == null && score?.honeypot == null) return null;
  const count = known ? num(a.holders?.count) : null;
  return {
    holders: count != null && count >= 0 ? Math.round(count) : null,
    top10Pct: known ? percent(a.holders?.distribution_percentage?.top_10) : null,
    devHoldingPct: known ? percent(a.developer_holding_percentage) : null,
    mintAuthority: known ? yesNo(a.mint_authority) : null,
    freezeAuthority: known ? yesNo(a.freeze_authority) : null,
    honeypot: score?.honeypot ?? null,
    gtScore: score?.gtScore ?? null,
  };
}

/**
 * A token's holder and safety data for the rug check, or null when nothing is known. Never rejects:
 * the rug check works without it.
 * @param {string} mint
 */
export async function tokenInfo(mint) {
  const [attributes, score] = await Promise.all([tokenAttributes(mint), tokenScore(mint)]);
  return parseTokenInfo(attributes, score);
}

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
 * The launch origin of a token, or null when the proxy could not tell (error, timeout).
 * Never rejects. One proxy GET; the caller caches the answer.
 * @param {string} mint
 */
export function tokenLaunch(mint) {
  return proxyGet(`/v1/token/${encodeURIComponent(mint)}/launch`, LAUNCH_TIMEOUT_MS).then(parseLaunch, () => null);
}

// ── Names ──

/**
 * Symbols and names of up to MULTI_MAX tokens in one call: Map mint -> { symbol, name }.
 * @param {string[]} mints
 */
async function tokenNamesMulti(mints) {
  const list = [...new Set(mints)].sort();
  const answer = await proxyGet(`/v1/tokens?mints=${list.map(encodeURIComponent).join(",")}`);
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
 * One token's { symbol, name } (or null when Jupiter doesn't know it). Lookups made within
 * BATCH_WAIT_MS of each other go out as one /v1/tokens?mints= call. Rejects when the call failed.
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
 * The newest Meteora DLMM, DLMM Pro and DAMM v2 pools, newest first, as `{ pools }` (see parseNewPools),
 * or null when the answer is not a list. Rejects when the request failed. One answer shared by every
 * install (the proxy caches it 30s); the watchlist check reads it once a minute.
 */
export async function newMeteoraPools() {
  return parseNewPools(await proxyGet("/v1/new-meteora-pools"));
}
