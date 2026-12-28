// Pool upstream fetches (DexScreener/Meteora/RPC, token data via the proxy), Phase-2 enrichment & payload assembly
import { DLMM_API, DLMM_PRO_API, DAMM_API, POOL_TYPES } from "../../shared/protocol.js";
import { isMeteoraDex, isDammV1, isSupportedMeteoraPair, classifyPoolType, isShownPool } from "../../shared/pools.js";
import { isPublicKey } from "../../shared/solana.js";
import { parseMintAccountRpc, needsTransferFeeEpoch, NO_MINT_ACCOUNT } from "../../shared/rugcheck.js";
import { TIMEOUTS, fetchJson, rpc, rpcResult } from "../http.js";
import { tokenMarket, tokenInfo, tokenLaunch } from "../token-data.js";
import { num, meteoraData, estimateMeteoraData, searchPairs, repairQuotePrices, benchmark } from "../parse.js";
import { mintSecurity, datapiPools, searchAnswers, dexTokens, launchOrigins, clusterEpoch, notePoolTokens, nextSeq } from "./cache.js";

const DEXSCREENER = "https://api.dexscreener.com/latest/dex";
const DATAPI = { "DLMM": DLMM_API, "DLMM Pro": DLMM_PRO_API, "DAMM v2": DAMM_API };
const SEARCH_PAGE_SIZE = 100, DETAILED_POOLS = 6, UNLABELLED_POOL_LIMIT = 6;
const FETCH_FAILED = new Error();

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

/**
 * Every pool of a token on DexScreener, reused for a few seconds (open pages refresh faster than it
 * updates). Hands out a copy: the scan writes Meteora data into the pairs.
 * @param {string} mint @param {{ failed?: boolean }} meta
 */
export async function fetchTokenPairs(mint, meta) {
  /** @type {any} */
  let answer = null;
  try {
    answer = structuredClone(await dexTokens.load(mint, async () => {
      const own = { failed: false };
      const json = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: TIMEOUTS.dexscreener, meta: own });
      if (own.failed) throw FETCH_FAILED;
      return json;
    }));
  } catch { meta.failed = true; }
  return { answer, source: answer?.pairs?.length ? "dexscreener" : null };
}

/** @param {string} addr @param {{ failed: boolean }} meta @param {number} timeout @param {{ signal?: AbortSignal | null }} [options] */
export async function fetchPairByAddress(addr, meta, timeout, { signal = null } = {}) {
  if (signal?.aborted) return { answer: null, source: null };
  const answer = await fetchJson(`${DEXSCREENER}/pairs/solana/${addr}`, { timeout, meta, signal });
  return { answer, source: answer?.pair || answer?.pairs?.length ? "dexscreener" : null };
}

export const fetchTokenMarket = (mint) => (isPublicKey(mint) ? tokenMarket(mint) : Promise.resolve(null));
/** Launch origin (launchpad + matched launch tools) for the rug check; null when unknown. Never rejects. */
export const fetchLaunchOrigin = (mint) => (isPublicKey(mint) ? launchOrigins.load(mint, () => tokenLaunch(mint)) : Promise.resolve(null));

export const fetchTokenInfo = (mint) => (isPublicKey(mint) ? tokenInfo(mint) : Promise.resolve(null));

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
  const infoHolders = info?.holders ?? null;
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
      holders: infoHolders ?? signals.holders,
      holdersSource: infoHolders != null ? "jupiter" : signals.holders != null ? "meteora" : null,
      fdvUsd: signals.fdvUsd ?? prices.marketCap,
      createdAtMs: signals.createdAtMs,
      freezeAuthorityDisabledHint: signals.freezeAuthorityDisabledHint,
      tokenInfo: info || null,
      launch: launch || null,
    },
    dataSource,
    partial,
    seq: nextSeq(),
  };
}
