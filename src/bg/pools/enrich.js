// Pool upstream fetches (CoinGecko/DexScreener/Meteora/RPC), Phase-2 enrichment & payload assembly
import { DLMM_API, DLMM_PRO_API, DAMM_API, POOL_TYPES } from "../../shared/protocol.js";
import { isMeteoraDex, isDammV1, isSupportedMeteoraPair, classifyPoolType, isShownPool } from "../../shared/pools.js";
import { isPublicKey, PROGRAMS } from "../../shared/solana.js";
import { parseMintAccountRpc, needsTransferFeeEpoch, NO_MINT_ACCOUNT } from "../../shared/rugcheck.js";
import { TIMEOUTS, fetchJson, rpc, rpcResult } from "../http.js";
import { tokenPools, poolByAddress, tokenMarket, tokenInfo, tokenTopHolders, isNonSellableHolder, tokenLaunch } from "../coingecko.js";
import { num, meteoraData, estimateMeteoraData, searchPairs, repairQuotePrices, benchmark } from "../parse.js";
import { mintSecurity, datapiPools, searchAnswers, refinedTop10, launchOrigins, clusterEpoch, notePoolTokens, nextSeq } from "./cache.js";

export const DEXSCREENER = "https://api.dexscreener.com/latest/dex";
const DATA_SOURCES = Object.freeze({ coingecko: "coingecko", dexscreener: "dexscreener" });
const DATAPI = { "DLMM": DLMM_API, "DLMM Pro": DLMM_PRO_API, "DAMM v2": DAMM_API };
const SEARCH_PAGE_SIZE = 100, DETAILED_POOLS = 6, UNLABELLED_POOL_LIMIT = 6, FALLBACK_MIN_MS = 2500, RPC_ACCOUNTS_BATCH = 10;
const FETCH_FAILED = new Error();
const fallbackTimeout = (budget, started) => Math.max(FALLBACK_MIN_MS, budget - (Date.now() - started));

/** @param {string} type @param {string} address @param {{ timeout?: number, retryMiss?: boolean }} [options] */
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

async function fetchCurrentEpoch() {
  try {
    const info = await clusterEpoch.load("mainnet", async () => {
      const res = await rpcResult("getEpochInfo", []), epoch = num(res?.epoch);
      if (epoch == null || !Number.isInteger(epoch) || epoch < 0) throw FETCH_FAILED;
      const slotsInEpoch = num(res?.slotsInEpoch), slotIndex = num(res?.slotIndex);
      return { epoch, slotsRemaining: slotsInEpoch != null && slotIndex != null ? Math.max(0, slotsInEpoch - slotIndex) : null };
    });
    return info.epoch;
  } catch { return null; }
}

export const fetchMintSecurity = (mint) => mintSecurity.load(mint, async () => {
  const answer = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  if (!answer) return { ...NO_MINT_ACCOUNT, rpcFailed: true };
  const currentEpoch = needsTransferFeeEpoch(answer.value) ? await fetchCurrentEpoch() : null;
  return { ...parseMintAccountRpc(answer.value, currentEpoch), rpcFailed: false };
});

export async function enrichMeteoraPools(pairs, mint, { meta }) {
  const todo = pairs
    .filter((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected)
    .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
  const estimate = (p, type) => { p._meteoraData = type ? estimateMeteoraData(p, type) : { isRejected: true }; };

  const primary = todo.slice(0, DETAILED_POOLS), extraUnlabelled = [];
  for (const p of todo.slice(DETAILED_POOLS)) {
    const labelled = classifyPoolType(p);
    if (labelled) estimate(p, labelled);
    else if (extraUnlabelled.length < UNLABELLED_POOL_LIMIT) extraUnlabelled.push(p);
    else estimate(p, null);
  }

  await Promise.allSettled([...primary, ...extraUnlabelled].map(async (p) => {
    const labelled = classifyPoolType(p);
    if (!isPublicKey(p.pairAddress)) return estimate(p, labelled);
    let failed = false;
    const answers = await Promise.all((labelled ? [labelled] : ["DAMM v2", "DLMM", "DLMM Pro"]).map((type) =>
      datapiPool(type, p.pairAddress).then((info) => (info ? { info, type } : null), () => { failed = true; return null; })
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

/** @param {string} mint @param {{ failed: boolean }} meta @param {{ signal?: AbortSignal | null, types?: readonly string[] }} [options] */
export function searchMeteoraPools(mint, meta, { signal = null, types = POOL_TYPES } = {}) {
  const fetchOne = async (type) => {
    const searchMeta = { failed: false };
    const answer = await fetchJson(`${DATAPI[type]}/pools?query=${encodeURIComponent(mint)}&page_size=${SEARCH_PAGE_SIZE}`,
      { timeout: TIMEOUTS.meteoraSearch, meta: searchMeta, signal });
    if (signal?.aborted || searchMeta.failed) throw FETCH_FAILED;
    if (Array.isArray(answer?.data)) for (const mPool of answer.data) notePoolTokens(type, mPool?.address, mPool);
    return answer;
  };
  return Promise.all(POOL_TYPES.map((type) => {
    if (!types.includes(type)) return Promise.resolve(null);
    const key = `${type}:${mint}`;
    const load = signal
      ? (searchAnswers.get(key) !== undefined
          ? Promise.resolve(searchAnswers.get(key))
          : fetchOne(type).then((ans) => (ans ? searchAnswers.set(key, ans) : ans)))
      : searchAnswers.load(key, () => fetchOne(type));
    return load.catch(() => { if (!signal?.aborted) meta.failed = true; return null; });
  }));
}

export async function fetchTokenPairs(mint, meta) {
  const started = Date.now();
  try {
    const answer = await tokenPools(mint);
    if (answer) return { answer, source: DATA_SOURCES.coingecko };
  } catch {}
  const answer = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: fallbackTimeout(TIMEOUTS.dexscreener, started), meta });
  return { answer, source: answer?.pairs?.length ? DATA_SOURCES.dexscreener : null };
}

/** @param {string} addr @param {{ failed: boolean }} meta @param {number} budget @param {{ signal?: AbortSignal | null }} [options] */
export async function fetchPairByAddress(addr, meta, budget, { signal = null } = {}) {
  const started = Date.now();
  if (signal?.aborted) return { answer: null, source: null };
  if (isPublicKey(addr)) {
    try {
      const answer = await poolByAddress(addr);
      if (signal?.aborted) return { answer: null, source: null };
      if (answer) return { answer, source: DATA_SOURCES.coingecko };
    } catch {}
  }
  if (signal?.aborted) return { answer: null, source: null };
  const answer = await fetchJson(`${DEXSCREENER}/pairs/solana/${addr}`, { timeout: fallbackTimeout(budget, started), meta, signal });
  return { answer, source: answer?.pair || answer?.pairs?.length ? DATA_SOURCES.dexscreener : null };
}

/** @param {any[]} pairs @param {string | null} source */
export function rejectUnverifiedCoingeckoPools(pairs, source) {
  if (source !== DATA_SOURCES.coingecko) return;
  for (const p of pairs) if (isSupportedMeteoraPair(p) && !p._meteoraData && classifyPoolType(p) === null) p._meteoraData = { isRejected: true };
}

/**
 * Refines `info.top10Pct` by excluding non-sellable holders (AMM pools, lockers, burns) via
 * CoinGecko `/top-holders` and batched RPC `getMultipleAccounts` owner checks whenever `top10Pct`
 * is positive. Falls back to `info` untouched on any miss or failure.
 * @param {string} mint
 * @param {import("../../shared/rugcheck.js").CoingeckoTokenInfo | null} info
 */
async function refineTop10Pct(mint, info) {
  if (!info || info.top10Pct == null || info.top10Pct <= 0) return info;
  const refined = await refinedTop10.load(mint, async () => {
    const holders = await tokenTopHolders(mint);
    if (!holders?.length) return null;
    const excluded = new Set();
    if (info.migratedPool) excluded.add(info.migratedPool);
    const candidates = holders.filter((h) => !isNonSellableHolder(h, excluded));
    /** @type {{ address: string, pct: number }[]} */
    const wallets = [];
    for (let i = 0; i < candidates.length && wallets.length < 10; i += RPC_ACCOUNTS_BATCH) {
      const batch = candidates.slice(i, i + RPC_ACCOUNTS_BATCH);
      const addrs = batch.map((h) => h.address);
      const answer = await rpc("getMultipleAccounts", [addrs, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]).catch(() => null);
      const accounts = Array.isArray(answer?.value) && answer.value.length === batch.length ? answer.value : null;
      for (let j = 0; j < batch.length && wallets.length < 10; j++) {
        const acc = accounts ? accounts[j] : null;
        if (acc && acc.owner && acc.owner !== PROGRAMS.SYSTEM) continue;
        wallets.push(batch[j]);
      }
    }
    if (wallets.length === 0 && (holders.length >= 10 || (info.holders != null && info.holders >= 10))) return null;
    const sum = wallets.reduce((total, h) => total + h.pct, 0);
    return Math.min(100, Math.round(sum * 10000) / 10000);
  });
  return refined != null ? { ...info, top10Pct: refined } : info;
}

export const fetchTokenMarket = (mint) => (isPublicKey(mint) ? tokenMarket(mint).catch(() => null) : Promise.resolve(null));
/** Launch origin (launchpad + matched launch tools) for the rug check; null when unknown. Never rejects. */
export const fetchLaunchOrigin = (mint) => (isPublicKey(mint) ? launchOrigins.load(mint, () => tokenLaunch(mint)) : Promise.resolve(null));

export const fetchTokenInfo = (mint) => (isPublicKey(mint) ? tokenInfo(mint).then((info) => refineTop10Pct(mint, info)) : Promise.resolve(null));

/** @param {any[]} allPairs @param {any[]} searches @param {string} mint @param {readonly string[]} [types] */
export function mergeSearchPairs(allPairs, searches, mint, types = POOL_TYPES) {
  const pairsByAddr = new Map();
  for (const p of allPairs) if (p?.pairAddress) pairsByAddr.set(p.pairAddress, p);
  POOL_TYPES.forEach((type, i) => {
    if (!types.includes(type)) return;
    for (const { pair, exact } of searchPairs(searches[i], type, mint)) {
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
}

export const needsEnrichment = (pairs) =>
  pairs.some((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected);

const countedPairs = (pairs) =>
  pairs.filter((p) => !(p.chainId === "solana" && isMeteoraDex(p.dexId) && (isDammV1(p) || p._meteoraData?.isRejected)));

function copyPair(p) {
  const tok = (t) => (t ? { address: t.address, name: t.name, symbol: t.symbol } : undefined);
  /** @type {Record<string, any>} */
  const out = {
    chainId: p.chainId, dexId: p.dexId, pairAddress: p.pairAddress,
    labels: Array.isArray(p.labels) ? [...p.labels] : p.labels,
    baseToken: tok(p.baseToken), quoteToken: tok(p.quoteToken),
    priceUsd: p.priceUsd, priceNative: p.priceNative,
    volume: p.volume ? { h24: p.volume.h24 } : undefined,
    liquidity: p.liquidity ? { usd: p.liquidity.usd } : undefined,
    priceChange: p.priceChange ? { h24: p.priceChange.h24 } : undefined,
    marketCap: p.marketCap, fdv: p.fdv, pairCreatedAt: p.pairCreatedAt,
  };
  if (p._tokenMint !== undefined) out._tokenMint = p._tokenMint;
  if (p._fromMeteoraSearch) out._fromMeteoraSearch = true;
  if (p._priceRepaired) out._priceRepaired = true;
  if (p._meteoraData) out._meteoraData = { ...p._meteoraData };
  return out;
}

/** @param {{ tokenMint: string, allPairs: any[], names: any, signals: any, dataSource: string | null, mintMeta: any, marketData: any, info: any, launch?: any, needsEnrich: boolean, partial: boolean }} args */
export function finalizePayload({ tokenMint, allPairs, names, signals, dataSource, mintMeta, marketData, info, launch = null, needsEnrich, partial }) {
  const counted = countedPairs(allPairs);
  if (needsEnrich) repairQuotePrices(counted, tokenMint);
  const rawPrices = benchmark(counted, tokenMint, { refPrice: marketData?.priceUsd });
  const cap = marketData?.marketCap ?? marketData?.fdv ?? null;
  const prices = cap ? { ...rawPrices, marketCap: cap } : rawPrices;
  const cgHolders = info?.holders ?? null;
  return {
    tokenMint,
    tokenSymbol: names.tokenSymbol,
    tokenName: names.tokenName,
    allPairs: allPairs.filter(isShownPool).map(copyPair),
    benchmarkPrice: prices.benchmarkPrice,
    marketCap: prices.marketCap,
    solPrice: prices.solPrice ?? null,
    rugTelemetry: {
      mintMeta,
      holders: cgHolders ?? signals.holders,
      holdersSource: cgHolders != null ? "coingecko" : signals.holders != null ? "meteora" : null,
      fdvUsd: signals.fdvUsd ?? prices.marketCap,
      createdAtMs: signals.createdAtMs,
      freezeAuthorityDisabledHint: signals.freezeAuthorityDisabledHint,
      coingeckoInfo: info || null,
      launch: launch || null,
    },
    dataSource,
    coingeckoData: dataSource === DATA_SOURCES.coingecko || !!marketData || !!info,
    partial,
    seq: nextSeq(),
  };
}
