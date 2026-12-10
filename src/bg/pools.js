/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: finding a token's pools
   One scan (resolveAndFetchPools) per token address:
   1. resolve the address (token mint or pair) and ask CoinGecko
      (DexScreener when CoinGecko fails or knows no pool), the Meteora
      search and the Solana RPC at once (Round 1), with CoinGecko's
      token info for the rug check alongside the RPC;
   2. fetch exact details for pools that still lack them (Phase 2).
   The Meteora search answer is reused for 5s (SEARCH_REUSE_MS).
   A widget gets the final result only: its window fills in all at
   once behind the skeleton. Results are reused for 1.2s (live
   polls) and kept 60s for an instant answer when a token is
   opened again.
   Every fresh final result goes to onFreshPools listeners
   (src/bg/alerts.js checks it against the watchlist).
   ────────────────────────────────────────────────────────────── */

import { KEYS, MSG, DLMM_API, DAMM_API, POOL_TYPES } from "../shared/protocol.js";
import { isMeteoraDex, isDammV1, isDlmmPro, isSupportedMeteoraPair, classifyPoolType, isShownPool } from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { parseMintAccountRpc, needsTransferFeeEpoch, NO_MINT_ACCOUNT } from "../shared/rugcheck.js";
import { TIMEOUTS, fetchJson, rpc, rpcResult } from "./http.js";
import { createCache, sessionMirror } from "./cache.js";
import { tokenPools, poolByAddress, tokenMarket, tokenName, tokenInfo } from "./coingecko.js";
import { sendToTab } from "./tabs.js";
import {
  mintSide, meteoraData, estimateMeteoraData, searchPairs, rugSignals,
  tokenNames, targetMintOfPair, repairQuotePrices, benchmark,
} from "./parse.js";

const DEXSCREENER = "https://api.dexscreener.com/latest/dex";
// Where a payload's pool list came from (PoolsPayload.dataSource); null when only Meteora's own search found pools
const DATA_SOURCES = Object.freeze({ coingecko: "coingecko", dexscreener: "dexscreener" });
const DATAPI = { "DLMM": DLMM_API, "DAMM v2": DAMM_API };
// Pools per Meteora `pools?query=<mint>` search. The API sorts by TVL, and many $0 pools tie, so their
// order changes between requests: a page that cuts off inside that tail returns a different set each poll
// (an empty SOL pool appearing and disappearing made the "missing DAMM v2" bar flicker). Ask for all of them.
const SEARCH_PAGE_SIZE = 100;
// Pools per scan whose exact details are fetched (highest volume first); the rest are estimated
const DETAILED_POOLS = 6;
// Extra unlabelled Meteora pools beyond DETAILED_POOLS still checked against Data API so they aren't blindly dropped
const UNLABELLED_POOL_LIMIT = 6;
// How long a Meteora search answer is reused. The search is the slowest request of a scan
// (0.6–2.5s, ~180 KB per type) and live polls run every 1.5s, so most polls reuse it: Meteora's
// TVL, fees and new pools refresh every 5s, DexScreener's price, volume and 24h change every poll.
const SEARCH_REUSE_MS = 5000;
// Internal sentinel so a failed load rejects (never cached by createCache.load)
const FETCH_FAILED = new Error();

// ── Caches ──
// Every cache below that is listed in `warm` is kept across service worker restarts
const save = () => warm.save();

// Remembered between scans so polling skips the "is this a pair address?" request
const knownMints = createCache({ max: 500, onChange: save });   // mint -> true
const pairMints = createCache({ max: 500, onChange: save });    // pair address -> its token's mint
// On-chain mint data for the safety check. A failed RPC answer is kept 30s so polling doesn't hammer the RPCs.
const mintSecurity = createCache({ ttl: (d) => (d.rpcFailed ? 30e3 : 5 * 60e3), max: 200, onChange: save });
// Recent final results by address and by mint: shown at once when a token is opened again
// (stale-while-revalidate). Incomplete results are never kept: the next poll should retry.
// Mirrored under its own throttled key (recentMirror) so 1.5s polls don't re-serialize the warm cache.
const recentResults = createCache({ ttl: 60e3, max: 25 });
// A final result from the last 1.2s is reused as is (live polls ask every 1.5s, sometimes from several tabs)
const justSettled = createCache({ ttl: 1200, max: 50 });
// Raw Meteora Data API pool details, shared by scans, alerts and Quick Fill. Fresh for 4s (fees and
// TVL move). A pool the API doesn't know (not indexed yet, or not this type) is cached as null for 15s,
// so polling doesn't ask again every time. A failed request caches nothing.
const datapiPools = createCache({ ttl: (info) => (info ? 4e3 : 15e3), max: 200 });
// Meteora `pools?query=` answers by "<type>:<mint>". Scans only read them (searchPairs and
// rugSignals build new objects), so one answer can serve several scans. Only an answer is kept:
// a failed search is asked again by the next poll.
const searchAnswers = createCache({ ttl: (answer) => (answer ? SEARCH_REUSE_MS : 0), max: 50 });

// High-water mark of emitted payload seq numbers, persisted so a clock step-back across SW restarts never moves seq backwards
const seqCache = createCache({ max: 1 });
let lastSeq = 0;

function syncLastSeq() {
  const savedSeq = seqCache.get("last");
  if (typeof savedSeq === "number" && Number.isFinite(savedSeq)) {
    lastSeq = Math.max(lastSeq, savedSeq);
  }
  for (const [, val] of recentResults.rows()) {
    if (typeof val?.seq === "number" && Number.isFinite(val.seq)) {
      lastSeq = Math.max(lastSeq, val.seq);
    }
  }
}

const warm = sessionMirror(KEYS.warmCache, {
  mints: { cache: knownMints },
  pairs: { cache: pairMints },
  mintSecurity: { cache: mintSecurity },
  seq: { cache: seqCache },
}, { onRestore: syncLastSeq });

const RECENT_MIRROR_INTERVAL_MS = 15_000;
let lastRecentMirrorAt = -Infinity;
const recentMirror = sessionMirror(KEYS.recentResults, {
  results: { cache: recentResults, rows: 10 }, // the large ones: only the newest
}, { onRestore: syncLastSeq });

function maybeMirrorRecent(isNew) {
  const now = Date.now();
  if (!isNew && now >= lastRecentMirrorAt && now - lastRecentMirrorAt < RECENT_MIRROR_INTERVAL_MS) return;
  lastRecentMirrorAt = now;
  recentMirror.save();
}

let cachesRestored = false;
const cachesReady = Promise.all([warm.ready, recentMirror.ready]).finally(() => { cachesRestored = true; });
const whenCachesReady = (fn) => {
  if (cachesRestored) fn();
  else cachesReady.then(fn);
};

const rememberMint = (addr) => {
  if (!knownMints.has(addr)) knownMints.set(addr, true);
};
const rememberPair = (pairAddr, mint) => {
  if (pairMints.get(pairAddr) !== mint) pairMints.set(pairAddr, mint);
};

// Immutable pool metadata (token mints, symbols, decimals, verified, binStep) shared with Quick Fill.
// Populated from Meteora search and pool detail responses so opening a pool from the scanner skips a round-trip.
const immutablePoolTokens = createCache({ ttl: 10 * 60e3, max: 300 });

function parsePoolTokens(info) {
  if (!info?.token_x?.address || !info?.token_y?.address) return null;
  if (info.token_x.decimals == null || info.token_y.decimals == null) return null;
  const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
  const binStep = Number(info.pool_config?.bin_step ?? info.bin_step);
  return { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null };
}

function notePoolTokens(type, address, info) {
  if (!address || !info) return;
  const parsed = parsePoolTokens(info);
  if (parsed) immutablePoolTokens.set(`${type}:${address}`, parsed);
}

/** @param {string} type @param {string} address */
export function getCachedPoolTokens(type, address) {
  return immutablePoolTokens.get(`${type}:${address}`) || null;
}

/**
 * One pool's Meteora Data API details, or null when the API doesn't know it. Rejects when the
 * request failed (timeout, 429, 5xx), so a caller can tell "unknown" from "not there".
 * `retryMiss` asks again even if the pool was missing a moment ago (Quick Fill: users open brand-new pools).
 * @param {string} type
 * @param {string} address
 * @param {{ timeout?: number, retryMiss?: boolean }} [options]
 */
export function datapiPool(type, address, { timeout = TIMEOUTS.poolDetail, retryMiss = false } = {}) {
  const key = `${type}:${address}`;
  if (retryMiss && datapiPools.get(key) === null) datapiPools.delete(key);
  return datapiPools.load(key, async () => {
    const meta = { failed: false };
    const info = await fetchJson(`${DATAPI[type]}/pools/${encodeURIComponent(address)}`, { timeout, meta });
    if (!info && meta.failed) throw FETCH_FAILED;
    if (info) notePoolTokens(type, address, info);
    return info;
  });
}

// Current Solana cluster epoch, only fetched when a Token-2022 mint has differing older/newer
// transfer fees. TTL tracks remaining slots until rollover (clamped 1–30 min) so verdicts clear promptly.
const clusterEpoch = createCache({
  ttl: (info) => {
    if (!info) return 0;
    if (Number.isFinite(info.slotsRemaining) && info.slotsRemaining > 0) {
      return Math.min(30 * 60e3, Math.max(60e3, Math.round(info.slotsRemaining * 350)));
    }
    return 10 * 60e3;
  },
  max: 1,
});

async function fetchCurrentEpoch() {
  try {
    const info = await clusterEpoch.load("mainnet", async () => {
      const res = await rpcResult("getEpochInfo", []);
      const epoch = Number(res?.epoch);
      if (!Number.isInteger(epoch) || epoch < 0) throw FETCH_FAILED;
      const slotsInEpoch = Number(res?.slotsInEpoch);
      const slotIndex = Number(res?.slotIndex);
      const slotsRemaining = Number.isFinite(slotsInEpoch) && Number.isFinite(slotIndex)
        ? Math.max(0, slotsInEpoch - slotIndex)
        : null;
      return { epoch, slotsRemaining };
    });
    return info.epoch;
  } catch {
    return null;
  }
}

// Freeze/mint authority and Token-2022 transfer fee of `mint`, read on-chain
function fetchMintSecurity(mint) {
  return mintSecurity.load(mint, async () => {
    const answer = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    if (!answer) return { ...NO_MINT_ACCOUNT, rpcFailed: true };
    const currentEpoch = needsTransferFeeEpoch(answer.value) ? await fetchCurrentEpoch() : null;
    return { ...parseMintAccountRpc(answer.value, currentEpoch), rpcFailed: false };
  });
}

/**
 * Phase 2: exact details for the Meteora pools that lack them, highest volume first. The rest
 * get an estimate; an unlabelled pool the Data API doesn't know as DLMM or DAMM v2 is rejected
 * (never shown). A pool whose request failed keeps its estimate and marks the result partial.
 */
async function enrichMeteoraPools(pairs, mint, { meta }) {
  const todo = pairs
    .filter((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected)
    .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
  const estimate = (p, type) => {
    p._meteoraData = type ? estimateMeteoraData(p, type) : { isRejected: true };
  };

  const primary = todo.slice(0, DETAILED_POOLS);
  const extraUnlabelled = [];
  for (const p of todo.slice(DETAILED_POOLS)) {
    const labelled = classifyPoolType(p);
    if (labelled) estimate(p, labelled);
    else if (extraUnlabelled.length < UNLABELLED_POOL_LIMIT) extraUnlabelled.push(p);
    else estimate(p, null);
  }

  await Promise.allSettled([...primary, ...extraUnlabelled].map(async (p) => {
    const labelled = classifyPoolType(p);
    if (!isPublicKey(p.pairAddress)) return estimate(p, labelled);
    // An unlabelled pool is asked as both types at once
    let failed = false;
    const answers = await Promise.all((labelled ? [labelled] : ["DAMM v2", "DLMM"]).map((type) =>
      datapiPool(type, p.pairAddress).then(
        (info) => (info ? { info, type } : null),
        () => { failed = true; return null; }
      )
    ));
    const found = answers.find(Boolean);
    if (found) {
      p._meteoraData = meteoraData(found.info, found.type, mint);
      if (p._meteoraData.tvl != null) p.liquidity = { ...(p.liquidity || {}), usd: p._meteoraData.tvl };
    } else {
      estimate(p, labelled);
      if (failed) meta.failed = true;
    }
  }));
}

// Payloads carry an increasing number so the content script can drop one that arrives after a newer
// one (a FETCH_POOLS reply and a POOLS_ENRICHED push travel on different channels). Seeded from
// Date.now() and persisted in session storage so it stays monotonic even if the clock steps back.
const nextSeq = () => {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  seqCache.set("last", lastSeq);
  return lastSeq;
};

// Slim copy of a pair keeping only fields MetAgent reads: avoids sharing objects across scans
// and trims unused DexScreener fields (txns, socials, websites, boosts) from IPC & session storage.
function copyPair(p) {
  const tok = (t) => (t ? { address: t.address, name: t.name, symbol: t.symbol } : undefined);
  /** @type {Record<string, any>} */
  const out = {
    chainId: p.chainId,
    dexId: p.dexId,
    pairAddress: p.pairAddress,
    labels: Array.isArray(p.labels) ? [...p.labels] : p.labels,
    baseToken: tok(p.baseToken),
    quoteToken: tok(p.quoteToken),
    priceUsd: p.priceUsd,
    priceNative: p.priceNative,
    volume: p.volume ? { h24: p.volume.h24 } : undefined,
    liquidity: p.liquidity ? { usd: p.liquidity.usd } : undefined,
    priceChange: p.priceChange ? { h24: p.priceChange.h24 } : undefined,
    marketCap: p.marketCap,
    fdv: p.fdv,
    pairCreatedAt: p.pairCreatedAt,
  };
  if (p._tokenMint !== undefined) out._tokenMint = p._tokenMint;
  if (p._fromMeteoraSearch) out._fromMeteoraSearch = true;
  if (p._priceRepaired) out._priceRepaired = true;
  if (p._meteoraData) out._meteoraData = { ...p._meteoraData };
  return out;
}

// The payload for the widget (PoolsPayload in src/shared/protocol.js). Only shown pools are sent.
/** @param {{ tokenMint: string, pairs: any[], names: any, prices: any, rugTelemetry: any, dataSource?: string | null, coingeckoData?: boolean, partial: boolean }} args */
function makePayload({ tokenMint, pairs, names, prices, rugTelemetry, dataSource = null, coingeckoData = false, partial }) {
  return {
    tokenMint,
    tokenSymbol: names.tokenSymbol,
    tokenName: names.tokenName,
    allPairs: pairs.filter(isShownPool).map(copyPair),
    benchmarkPrice: prices.benchmarkPrice,
    marketCap: prices.marketCap,
    solPrice: prices.solPrice ?? null,
    rugTelemetry,
    dataSource,
    // True when anything shown came from CoinGecko (pools or market data): the widget shows the credit
    coingeckoData,
    partial,
    seq: nextSeq(),
  };
}

// Shared Meteora DLMM + DAMM v2 search loader (reused for SEARCH_REUSE_MS; concurrent callers share one request).
// When `signal` is supplied (ambiguous pair-address probes), an aborted probe never poisons `searchAnswers`.
/**
 * @param {string} mint
 * @param {{ failed: boolean }} meta
 * @param {{ signal?: AbortSignal | null, types?: readonly string[] }} [options]
 */
function searchMeteoraPools(mint, meta, { signal = null, types = POOL_TYPES } = {}) {
  const fetchOne = async (type) => {
    const searchMeta = { failed: false };
    const url = `${DATAPI[type]}/pools?query=${encodeURIComponent(mint)}&page_size=${SEARCH_PAGE_SIZE}`;
    const answer = await fetchJson(url, { timeout: TIMEOUTS.meteoraSearch, meta: searchMeta, signal });
    if (signal?.aborted) throw FETCH_FAILED;
    if (searchMeta.failed) throw FETCH_FAILED;
    if (Array.isArray(answer?.data)) {
      for (const mPool of answer.data) notePoolTokens(type, mPool?.address, mPool);
    }
    return answer;
  };
  return Promise.all(POOL_TYPES.map((type) => {
    if (!types.includes(type)) return Promise.resolve(null);
    const key = `${type}:${mint}`;
    // Probes with an AbortSignal bypass shared cache.load() so aborting a pair probe never cancels another caller
    const load = signal
      ? (searchAnswers.get(key) !== undefined
          ? Promise.resolve(searchAnswers.get(key))
          : fetchOne(type).then((ans) => (ans ? searchAnswers.set(key, ans) : ans)))
      : searchAnswers.load(key, () => fetchOne(type));
    return load.catch(() => {
      if (!signal?.aborted) meta.failed = true;
      return null;
    });
  }));
}

// A lookup (CoinGecko, then DexScreener) keeps the DexScreener timeout as its whole budget, so the
// slowest scan stays as before: the fallback gets what CoinGecko left, but never less than this
const FALLBACK_MIN_MS = 2500;
const fallbackTimeout = (budget, started) => Math.max(FALLBACK_MIN_MS, budget - (Date.now() - started));

/**
 * #1 A token's pools from CoinGecko, or from DexScreener when CoinGecko fails or knows none.
 * Resolves { answer: { pairs } | null, source }. Only the DexScreener request sets `meta.failed`:
 * a CoinGecko failure is covered by the fallback.
 */
async function fetchTokenPairs(mint, meta) {
  const started = Date.now();
  try {
    const answer = await tokenPools(mint);
    if (answer) return { answer, source: DATA_SOURCES.coingecko };
  } catch { /* CoinGecko failed: fall back */ }
  const timeout = fallbackTimeout(TIMEOUTS.dexscreener, started);
  const answer = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout, meta });
  return { answer, source: answer?.pairs?.length ? DATA_SOURCES.dexscreener : null };
}

/**
 * #2 One pool by address from CoinGecko, or from DexScreener (which also takes the lowercased
 * addresses of its own URLs). Resolves { answer: { pair } | null, source }.
 */
async function fetchPairByAddress(addr, meta, budget) {
  const started = Date.now();
  if (isPublicKey(addr)) {
    try {
      const answer = await poolByAddress(addr);
      if (answer) return { answer, source: DATA_SOURCES.coingecko };
    } catch { /* CoinGecko failed: fall back */ }
  }
  const answer = await fetchJson(`${DEXSCREENER}/pairs/solana/${addr}`, { timeout: fallbackTimeout(budget, started), meta });
  return { answer, source: answer?.pair || answer?.pairs?.length ? DATA_SOURCES.dexscreener : null };
}

/**
 * CoinGecko's `meteora` dex ID covers DLMM and DAMM v1 pools alike, so those pools arrive unlabelled. The
 * Meteora search (merged just before) already gave every DLMM and DAMM v2 pool it knows exact data; an
 * unlabelled CoinGecko pool it didn't return is almost always DAMM v1, so it is hidden here instead of
 * being checked against the Data API one by one.
 * @param {any[]} pairs
 * @param {string | null} source
 */
function rejectUnverifiedCoingeckoPools(pairs, source) {
  if (source !== DATA_SOURCES.coingecko) return;
  for (const p of pairs) {
    if (isSupportedMeteoraPair(p) && !p._meteoraData && classifyPoolType(p) === null) p._meteoraData = { isRejected: true };
  }
}

// #3 CoinGecko's price, market cap and FDV of a mint, or null (never rejects: it only refines the result)
const fetchTokenMarket = (mint) => (isPublicKey(mint) ? tokenMarket(mint).catch(() => null) : Promise.resolve(null));
// #4 CoinGecko's holder and safety data of a mint for the rug check, or null (never rejects)
const fetchTokenInfo = (mint) => (isPublicKey(mint) ? tokenInfo(mint) : Promise.resolve(null));

/**
 * The rug check's input (evaluateTokenRugRisk in src/shared/rugcheck.js). CoinGecko's holder count is
 * preferred over the Meteora search's; its other fields go in as `coingeckoInfo`.
 */
function rugTelemetryOf({ signals, mintMeta, info, prices }) {
  const cgHolders = info?.holders ?? null;
  return {
    mintMeta,
    holders: cgHolders ?? signals.holders,
    holdersSource: cgHolders != null ? "coingecko" : signals.holders != null ? "meteora" : null,
    fdvUsd: signals.fdvUsd ?? prices.marketCap,
    createdAtMs: signals.createdAtMs,
    freezeAuthorityDisabledHint: signals.freezeAuthorityDisabledHint,
    coingeckoInfo: info || null,
  };
}

/**
 * One scan of `addr` (a token mint or a pair address): Round 1, then Phase 2 and the RPC safety
 * check together. Resolves the final payload.
 */
async function resolveAndFetchPools(addr, { addressKind = "unknown" } = {}) {
  await cachesReady;
  const meta = { failed: false };
  let tokenMint = addr;
  let allPairs = [];
  /** @type {any[]} */
  let searches = [null, null]; // Meteora search answers, in POOL_TYPES order
  /** @type {string | null} */
  let dataSource = null; // where allPairs came from (DATA_SOURCES)

  // ── Round 1 requests ──
  const pairsOf = (answer) => (Array.isArray(answer?.pairs) ? answer.pairs : []);
  const fetchTokens = async (mint) => {
    const { answer, source } = await fetchTokenPairs(mint, meta);
    return { pairs: pairsOf(answer), source };
  };
  // Resolves { pair, mint, source } for `addr` as a pool address
  const fetchPair = async (timeout) => {
    const { answer, source } = await fetchPairByAddress(addr, meta, timeout);
    return { ...targetMintOfPair(answer), source };
  };
  const searchMeteora = (mint) => searchMeteoraPools(mint, meta);

  // CoinGecko's market data for the mint, started with the pool lookups (#3)
  /** @type {any} */
  let market = null;
  const startMarket = (mint) => {
    if (market?.mint !== mint) market = { mint, promise: fetchTokenMarket(mint) };
  };

  // Started in Round 1 so it overlaps DexScreener/Meteora, then awaited alongside Phase 2 before returning the payload
  /** @type {{ current: { mint: string, promise: Promise<any> } | null }} */
  const mintCheck = { current: null };
  // CoinGecko's token info (#4) starts with the mint check and is awaited with it
  /** @type {{ current: { mint: string, promise: Promise<any> } | null }} */
  const infoCheck = { current: null };
  const startMintCheck = (mint) => {
    mintCheck.current = isPublicKey(mint) ? { mint, promise: fetchMintSecurity(mint) } : null;
    if (infoCheck.current?.mint !== mint) infoCheck.current = { mint, promise: fetchTokenInfo(mint) };
  };
  const mintExists = async () => !!(await mintCheck.current?.promise)?.exists;
  /** @param {string} mint @param {{ pair: any, source: string | null } | null} [fallbackPair] */
  const fetchByMint = async (mint, fallbackPair = null) => {
    startMintCheck(mint);
    startMarket(mint);
    const [tokens, answers] = await Promise.all([fetchTokens(mint), searchMeteora(mint)]);
    searches = answers;
    allPairs = tokens.pairs;
    dataSource = tokens.source;
    if (allPairs.length === 0 && fallbackPair) {
      allPairs = [fallbackPair.pair];
      dataSource = fallbackPair.source;
    }
  };
  const switchToMint = async (resolved) => {
    tokenMint = resolved.mint;
    rememberPair(addr, resolved.mint);
    await fetchByMint(resolved.mint, resolved);
  };

  const hasSearchPoolForMint = (mint) =>
    searches.some((s) => Array.isArray(s?.data) && s.data.some((p) => mintSide(p, mint) != null));

  // ── Which token is `addr`? ──
  const knownMint = knownMints.has(addr);
  const knownPairMint = pairMints.get(addr);

  if (addressKind === "pair" && !knownPairMint && !knownMint) {
    // Lowercased DexScreener pair URL: resolve pair → mint first, then ask everything about the mint
    const resolved = await fetchPair(TIMEOUTS.dexscreener);
    if (resolved.mint) await switchToMint(resolved);
  } else if (knownMint || knownPairMint || addressKind === "mint") {
    // Known mint, or a URL that only holds mints: the pool lookup, the Meteora search and the RPC all start at once
    tokenMint = knownPairMint || addr;
    await fetchByMint(tokenMint);
    const hasAnyPool = allPairs.length > 0 || hasSearchPoolForMint(tokenMint);
    // Only a token without any pool waits for the RPC here (an existing mint account proves a mint)
    if (hasAnyPool || (await mintExists())) {
      if (!knownPairMint) rememberMint(addr);
    } else if (!knownMint && !knownPairMint) {
      // Safety net: a pair address in a /token/-style URL
      const resolved = await fetchPair(TIMEOUTS.pairRecheck);
      if (resolved.mint && resolved.mint !== tokenMint) await switchToMint(resolved);
    }
  } else {
    // Ambiguous address: start the token + pair lookups, Meteora search and RPC at once, but react as soon
    // as the lookups settle so a mixed-case pair URL aborts the wasted Meteora pair search immediately.
    const probeAc = new AbortController();
    startMintCheck(addr);
    startMarket(addr);
    const searchMeta = { failed: false };
    const searchP = searchMeteoraPools(addr, searchMeta, { signal: probeAc.signal });
    // The pair lookup only matters when the address isn't a token with pools: the scan doesn't wait for it otherwise
    const pairP = fetchPair(TIMEOUTS.dexscreener);
    pairP.catch(() => {});
    const tokens = await fetchTokens(addr);
    allPairs = tokens.pairs;
    dataSource = tokens.source;
    const pairAnswer = allPairs.length === 0 ? await pairP : null;
    const resolvedPair = pairAnswer?.pair ? pairAnswer : null;
    if (resolvedPair?.mint && resolvedPair.mint !== addr) {
      probeAc.abort();
      await switchToMint(resolvedPair);
    } else {
      searches = await searchP;
      if (searchMeta.failed) meta.failed = true;
      const hasAnyPool = allPairs.length > 0 || hasSearchPoolForMint(addr);
      // An existing mint account or Meteora pool also proves a mint: skips pair lookup on later polls
      if (hasAnyPool || (await mintExists())) {
        rememberMint(addr);
      } else if (resolvedPair?.mint) {
        rememberMint(addr);
        allPairs = [resolvedPair.pair];
        dataSource = resolvedPair.source;
      }
    }
  }

  // ── Merge the Meteora search: new pools are added, pools DexScreener listed get the exact data ──
  const pairsByAddr = new Map();
  for (const p of allPairs) if (p?.pairAddress) pairsByAddr.set(p.pairAddress, p);
  POOL_TYPES.forEach((type, i) => {
    for (const { pair, exact } of searchPairs(searches[i], type, tokenMint)) {
      const existing = pairsByAddr.get(pair.pairAddress);
      if (!existing) {
        allPairs.push(pair);
        if (pair.pairAddress) pairsByAddr.set(pair.pairAddress, pair);
      } else if (isMeteoraDex(existing.dexId) && !isDammV1(existing)) {
        existing._meteoraData = exact;
        if (exact.tvl != null) existing.liquidity = { ...(existing.liquidity || {}), usd: exact.tvl };
      }
    }
  });

  rejectUnverifiedCoingeckoPools(allPairs, dataSource);
  repairQuotePrices(allPairs, tokenMint);
  const names = tokenNames(allPairs, tokenMint);
  const signals = rugSignals(tokenMint, searches[0]?.data, searches[1]?.data, allPairs);

  // Only a resolved mint gets a safety check: an unresolved pair address has no mint account to read
  let mintMeta = null;
  const mintMetaReady = mintCheck.current
    ? mintCheck.current.promise.then((data) => { mintMeta = data; }, () => {})
    : Promise.resolve();

  // Phase 2 is only needed when some Meteora pools still lack exact details
  const needsEnrich = allPairs.some((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected);

  // ── Phase 2, while the RPC and CoinGecko's market data finish ──
  const [, , marketData, info] = await Promise.all([
    needsEnrich
      ? enrichMeteoraPools(allPairs, tokenMint, { meta })
          .catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message))
      : null,
    mintMetaReady,
    market?.mint === tokenMint ? market.promise : null,
    infoCheck.current && infoCheck.current.mint === tokenMint ? infoCheck.current.promise : null,
  ]);

  // DAMM v1 and rejected pools never count toward the benchmark, enriched or not
  const counted = allPairs.filter((p) => !(p.chainId === "solana" && isMeteoraDex(p.dexId) &&
    (isDammV1(p) || isDlmmPro(p) || p._meteoraData?.isRejected)));
  if (needsEnrich) repairQuotePrices(counted, tokenMint); // enriched pools may know more quote prices now
  const prices = withMarket(benchmark(counted, tokenMint, { refPrice: marketData?.priceUsd }), marketData);
  return makePayload({
    tokenMint,
    pairs: allPairs,
    names,
    prices,
    rugTelemetry: rugTelemetryOf({ signals, mintMeta, info, prices }),
    dataSource,
    coingeckoData: dataSource === DATA_SOURCES.coingecko || !!marketData || !!info,
    partial: meta.failed,
  });
}

// CoinGecko's market cap (else its FDV) replaces the one read off the top pair, when it has one
function withMarket(prices, marketData) {
  const cap = marketData?.marketCap ?? marketData?.fdv ?? null;
  return cap ? { ...prices, marketCap: cap } : prices;
}

// ── Serving results ──
const scans = new Map(); // addr -> promise of the scan running for it
const freshListeners = [];

// fn(payload) runs for every fresh final result (not for results reused from a cache)
export function onFreshPools(fn) {
  freshListeners.push(fn);
}

// The final payload for `addr`: one that settled within 1.2s, the scan already running for it, or a new scan
export function getPools(addr, { addressKind = "unknown" } = {}) {
  const canonical = pairMints.get(addr);
  const settled = justSettled.get(addr) || (canonical ? justSettled.get(canonical) : undefined);
  if (settled) return Promise.resolve(settled);

  const running = scans.get(addr) || (canonical ? scans.get(canonical) : undefined);
  if (running) return running;

  /** @type {Promise<any> | null} */
  let scan = null;
  const end = () => {
    if (scans.get(addr) === scan) scans.delete(addr);
  };
  scan = resolveAndFetchPools(addr, { addressKind }).then(
    (data) => {
      end();
      if (!data.partial) {
        const isNew = !recentResults.has(addr) || (!!data.tokenMint && data.tokenMint !== addr && !recentResults.has(data.tokenMint));
        justSettled.set(addr, data);
        recentResults.set(addr, data);
        if (data.tokenMint && data.tokenMint !== addr) {
          justSettled.set(data.tokenMint, data);
          recentResults.set(data.tokenMint, data);
        }
        maybeMirrorRecent(isNew);
      }
      for (const fn of freshListeners) {
        Promise.resolve().then(() => fn(data)).catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e.message));
      }
      return data;
    },
    (err) => {
      end();
      throw err;
    }
  );
  scans.set(addr, scan);
  return scan;
}

/**
 * Lightweight scan for background watchlist checks (1-min alarm):
 * - For "all", runs the normal getPools() path (reusing any active/settled scan).
 * - For a single target ("dlmm" or "damm"), searches only that Meteora API + the pool lookup, and
 *   defers RPC mint security & Phase 2 enrichment until at least one candidate pool appears.
 * Resolves null for "no pool of that type yet", or the result (`partial` when a source failed).
 * Rejects when it found nothing and a source failed, so the watchlist doesn't count it as checked.
 * @param {string} mint
 * @param {"all" | "dlmm" | "damm"} [target]
 */
export async function scanForWatchlist(mint, target = "all") {
  if (target === "all") return getPools(mint, { addressKind: "mint" });
  const existing = justSettled.get(mint) || scans.get(mint);
  if (existing) return existing;

  await cachesReady;
  const wantType = target === "dlmm" ? "DLMM" : "DAMM v2";
  const meta = { failed: false };
  const [tokens, searches] = await Promise.all([
    fetchTokenPairs(mint, meta),
    searchMeteoraPools(mint, meta, { types: [wantType] }),
  ]);
  const allPairs = Array.isArray(tokens.answer?.pairs) ? tokens.answer.pairs : [];
  const pairsByAddr = new Map();
  for (const p of allPairs) if (p?.pairAddress) pairsByAddr.set(p.pairAddress, p);
  POOL_TYPES.forEach((type, i) => {
    if (type !== wantType) return;
    for (const { pair, exact } of searchPairs(searches[i], type, mint)) {
      const hit = pairsByAddr.get(pair.pairAddress);
      if (!hit) {
        allPairs.push(pair);
        if (pair.pairAddress) pairsByAddr.set(pair.pairAddress, pair);
      } else if (isMeteoraDex(hit.dexId) && !isDammV1(hit)) {
        hit._meteoraData = exact;
        if (exact.tvl != null) hit.liquidity = { ...(hit.liquidity || {}), usd: exact.tvl };
      }
    }
  });

  rejectUnverifiedCoingeckoPools(allPairs, tokens.source);
  // Check if any pool of the watched type (or an unlabelled Meteora pool that might be it) exists
  const hasCandidate = allPairs.some((p) => {
    if (!isSupportedMeteoraPair(p) || p._meteoraData?.isRejected) return false;
    const type = classifyPoolType(p);
    return type === wantType || type === null;
  });
  if (!hasCandidate) {
    // "No pool yet" only counts when every source answered: the watchlist then trusts the shared
    // new-pool feed for this token until its next full scan (src/bg/newpools.js)
    if (meta.failed) throw new Error("watchlist scan incomplete: a pool source failed");
    return null;
  }

  // A candidate pool appeared: run RPC safety check + Phase 2 enrichment, then notify freshListeners
  const mintMetaP = isPublicKey(mint) ? fetchMintSecurity(mint).catch(() => null) : Promise.resolve(null);
  const needsEnrich = allPairs.some((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected);
  const [mintMeta, , marketData, info] = await Promise.all([
    mintMetaP,
    needsEnrich ? enrichMeteoraPools(allPairs, mint, { meta }).catch(() => {}) : null,
    fetchTokenMarket(mint),
    fetchTokenInfo(mint),
  ]);
  repairQuotePrices(allPairs, mint);
  const names = tokenNames(allPairs, mint);
  const signals = rugSignals(mint, searches[0]?.data, searches[1]?.data, allPairs);
  const counted = allPairs.filter((p) => !(p.chainId === "solana" && isMeteoraDex(p.dexId) &&
    (isDammV1(p) || isDlmmPro(p) || p._meteoraData?.isRejected)));
  const prices = withMarket(benchmark(counted, mint, { refPrice: marketData?.priceUsd }), marketData);
  const data = makePayload({
    tokenMint: mint,
    pairs: allPairs,
    names,
    prices,
    rugTelemetry: rugTelemetryOf({ signals, mintMeta, info, prices }),
    dataSource: tokens.source,
    coingeckoData: tokens.source === DATA_SOURCES.coingecko || !!marketData || !!info,
    partial: meta.failed,
  });
  for (const fn of freshListeners) {
    Promise.resolve().then(() => fn(data)).catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e.message));
  }
  return data;
}

/**
 * Answers a widget's FETCH_POOLS request. Resolves the reply ({ success, data } or { success: false, error }).
 *   fast false (the silent 1.5s polls): only the final result.
 *   fast true: a result that just settled (within 1.2s); else a recent one marked `stale`, refreshed and
 *   pushed to the tab; else the final result, so the window fills in all at once behind its skeleton.
 */
export function servePools(addr, { addressKind = "unknown", fast = true, tabId = null } = {}) {
  const ok = (data) => ({ success: true, data });
  const fail = (err) => {
    console.error("[MetAgent Background] Error resolving pools:", err);
    return { success: false, error: err?.message || "Failed to fetch pools" };
  };
  const push = (data) => {
    if (data && tabId != null) sendToTab(tabId, { type: MSG.POOLS_ENRICHED, requestedAddr: addr, data });
  };

  if (!fast) return getPools(addr, { addressKind }).then(ok, fail);

  return new Promise((reply) => {
    // After a service worker restart the saved caches are restored first (a few ms)
    whenCachesReady(() => {
      const settled = justSettled.get(addr);
      if (settled) return reply(ok(settled));

      const recent = recentResults.get(addr) ?? (pairMints.has(addr) ? recentResults.get(pairMints.get(addr)) : undefined);
      if (recent) {
        reply(ok({ ...recent, stale: true }));
        getPools(addr, { addressKind }).then(push, () => {});
        return;
      }

      getPools(addr, { addressKind }).then((data) => reply(ok(data)), (err) => reply(fail(err)));
    });
  });
}

/**
 * Lightweight token metadata lookup for watchlist backfill: reads symbol/name from recentResults, then
 * CoinGecko (lookups batched into one call, #6), then DexScreener and the Meteora search. Runs no RPC
 * safety check, no Phase 2 enrichment and triggers no alert.
 */
export async function fetchTokenMeta(mint) {
  await cachesReady;
  const cached = recentResults.get(mint);
  if (cached && (cached.tokenSymbol || cached.tokenName)) {
    return { tokenSymbol: cached.tokenSymbol || "", tokenName: cached.tokenName || "", failed: false };
  }
  const fromCg = await tokenName(mint).catch(() => null);
  if (fromCg && (fromCg.symbol || fromCg.name)) {
    return { tokenSymbol: fromCg.symbol, tokenName: fromCg.name, failed: false };
  }
  const meta = { failed: false };
  const tokens = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: TIMEOUTS.dexscreener, meta });
  const pairs = Array.isArray(tokens?.pairs) ? tokens.pairs : [];
  let names = tokenNames(pairs, mint);
  if (!names.tokenSymbol && !names.tokenName) {
    const searchPairsAll = [];
    const answers = await searchMeteoraPools(mint, meta);
    POOL_TYPES.forEach((type, i) => {
      for (const { pair } of searchPairs(answers[i], type, mint)) searchPairsAll.push(pair);
    });
    names = tokenNames(searchPairsAll, mint);
  }
  return {
    tokenSymbol: names.tokenSymbol || "",
    tokenName: names.tokenName || "",
    failed: meta.failed && !names.tokenSymbol && !names.tokenName,
  };
}
