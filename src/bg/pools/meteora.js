/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: finding a Solana token's Meteora pools
   One scan (resolveAndFetchPools) per token address:
   1. resolve the address (token mint or pair) and ask DexScreener,
      the Meteora search and the Solana RPC at once (Round 1);
   2. fetch exact details for pools that still lack them (Phase 2).
   The Meteora search answer is reused for 5s (SEARCH_REUSE_MS).
   Results are reused for 1.2s (live polls) and kept 60s for an
   instant stale-while-revalidate answer when reopened.
   ────────────────────────────────────────────────────────────── */

import { KEYS, MSG, DLMM_API, DAMM_API } from "../../shared/protocol.js";
import { isMeteoraDex, isDammV1, isSupportedMeteoraPair, classifyPoolType, isShownPool } from "../../shared/pools.js";
import { isPublicKey } from "../../shared/solana.js";
import { parseMintAccountRpc, needsTransferFeeEpoch, NO_MINT_ACCOUNT } from "../../shared/rugcheck.js";
import { TIMEOUTS, fetchJson, rpc, rpcResult } from "../http.js";
import { createCache, sessionMirror } from "../cache.js";
import { sendToTab } from "../tabs.js";
import {
  meteoraData, estimateMeteoraData, searchPairs, rugSignals,
  tokenNames, targetMintOfPair, repairQuotePrices, benchmark,
} from "../parse.js";

const DEXSCREENER = "https://api.dexscreener.com/latest/dex";
const DATAPI = { "DLMM": DLMM_API, "DAMM v2": DAMM_API };
const POOL_TYPES = ["DLMM", "DAMM v2"];
const SEARCH_PAGE_SIZE = 100;
const DETAILED_POOLS = 6;
const SEARCH_REUSE_MS = 5000;
const FETCH_FAILED = new Error();

const save = () => warm.save();

const knownMints = createCache({ max: 500, onChange: save });
const pairMints = createCache({ max: 500, onChange: save });
const mintSecurity = createCache({ ttl: (d) => (d.rpcFailed ? 30e3 : 5 * 60e3), max: 200, onChange: save });
const recentResults = createCache({ ttl: 60e3, max: 25, onChange: save });
const justSettled = createCache({ ttl: 1200, max: 50 });
const datapiPools = createCache({ ttl: (info) => (info ? 4e3 : 15e3), max: 200 });
const searchAnswers = createCache({ ttl: (answer) => (answer ? SEARCH_REUSE_MS : 0), max: 50 });

const warm = sessionMirror(KEYS.warmCache, {
  mints: { cache: knownMints },
  pairs: { cache: pairMints },
  mintSecurity: { cache: mintSecurity },
  results: { cache: recentResults, rows: 10 },
});

const rememberMint = (addr) => {
  if (!knownMints.has(addr)) knownMints.set(addr, true);
};
const rememberPair = (pairAddr, mint) => {
  if (pairMints.get(pairAddr) !== mint) pairMints.set(pairAddr, mint);
};

/**
 * One pool's Meteora Data API details, or null when the API doesn't know it. Rejects when the
 * request failed (timeout, 429, 5xx), so a caller can tell "unknown" from "not there".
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
    return info;
  });
}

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

function fetchMintSecurity(mint) {
  return mintSecurity.load(mint, async () => {
    const answer = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    if (!answer) return { ...NO_MINT_ACCOUNT, rpcFailed: true };
    const currentEpoch = needsTransferFeeEpoch(answer.value) ? await fetchCurrentEpoch() : null;
    return { ...parseMintAccountRpc(answer.value, currentEpoch), rpcFailed: false };
  });
}

async function enrichMeteoraPools(pairs, mint, { meta }) {
  const todo = pairs
    .filter((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact)
    .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
  const estimate = (p, type) => {
    p._meteoraData = type ? estimateMeteoraData(p, type) : { isRejected: true };
  };

  for (const p of todo.slice(DETAILED_POOLS)) estimate(p, classifyPoolType(p));

  await Promise.allSettled(todo.slice(0, DETAILED_POOLS).map(async (p) => {
    const labelled = classifyPoolType(p);
    if (!isPublicKey(p.pairAddress)) return estimate(p, labelled);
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

const copyPair = (p) => (p._meteoraData ? { ...p, _meteoraData: { ...p._meteoraData } } : { ...p });

function makePayload({ tokenMint, pairs, names, prices, rugTelemetry, partial, seq }) {
  return {
    chain: "solana",
    tokenMint,
    tokenAddress: tokenMint,
    tokenSymbol: names.tokenSymbol,
    tokenName: names.tokenName,
    allPairs: pairs.filter((p) => isShownPool(p)).map(copyPair),
    benchmarkPrice: prices.benchmarkPrice,
    marketCap: prices.marketCap,
    rugTelemetry,
    partial,
    seq,
  };
}

async function resolveAndFetchPools(addr, { addressKind = "unknown", nextSeq }) {
  await warm.ready;
  const meta = { failed: false };
  let tokenMint = addr;
  let allPairs = [];
  /** @type {any[]} */
  let searches = [null, null];

  const pairsOf = (answer) => (Array.isArray(answer?.pairs) ? answer.pairs : []);
  const fetchDexTokens = (mint) => fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: TIMEOUTS.dexscreener, meta });
  const fetchDexPair = (timeout) => fetchJson(`${DEXSCREENER}/pairs/solana/${addr}`, { timeout, meta });
  const searchMeteora = (mint) =>
    Promise.all(POOL_TYPES.map((type) =>
      searchAnswers.load(`${type}:${mint}`, async () => {
        const searchMeta = { failed: false };
        const url = `${DATAPI[type]}/pools?query=${encodeURIComponent(mint)}&page_size=${SEARCH_PAGE_SIZE}`;
        const answer = await fetchJson(url, { timeout: TIMEOUTS.meteoraSearch, meta: searchMeta });
        if (searchMeta.failed) throw FETCH_FAILED;
        return answer;
      }).catch(() => {
        meta.failed = true;
        return null;
      })
    ));

  /** @type {{ current: { mint: string, promise: Promise<any> } | null }} */
  const mintCheck = { current: null };
  const startMintCheck = (mint) => {
    mintCheck.current = isPublicKey(mint) ? { mint, promise: fetchMintSecurity(mint) } : null;
  };
  const mintExists = async () => !!(await mintCheck.current?.promise)?.exists;
  const fetchByMint = async (mint, fallbackPair = null) => {
    startMintCheck(mint);
    const [tokens, answers] = await Promise.all([fetchDexTokens(mint), searchMeteora(mint)]);
    searches = answers;
    allPairs = pairsOf(tokens);
    if (allPairs.length === 0 && fallbackPair) allPairs = [fallbackPair];
  };
  const switchToMint = async (mint, pair) => {
    tokenMint = mint;
    rememberPair(addr, mint);
    await fetchByMint(mint, pair);
  };

  const knownMint = knownMints.has(addr);
  const knownPairMint = pairMints.get(addr);

  if (addressKind === "pair" && !knownPairMint && !knownMint) {
    const { pair, mint } = targetMintOfPair(await fetchDexPair(TIMEOUTS.dexscreener));
    if (mint) await switchToMint(mint, pair);
  } else if (knownMint || knownPairMint || addressKind === "mint") {
    tokenMint = knownPairMint || addr;
    await fetchByMint(tokenMint);
    const hasAnyPool = allPairs.length > 0 || searches.some((s) => s?.data?.length > 0);
    if (hasAnyPool || (await mintExists())) {
      if (!knownPairMint) rememberMint(addr);
    } else if (!knownMint && !knownPairMint) {
      const { pair, mint } = targetMintOfPair(await fetchDexPair(TIMEOUTS.pairRecheck));
      if (mint && mint !== tokenMint) await switchToMint(mint, pair);
    }
  } else {
    startMintCheck(addr);
    const [tokens, pairAnswer, answers] = await Promise.all([fetchDexTokens(addr), fetchDexPair(TIMEOUTS.dexscreener), searchMeteora(addr)]);
    searches = answers;
    allPairs = pairsOf(tokens);
    const hasAnyPool = allPairs.length > 0 || searches.some((s) => s?.data?.length > 0);
    if (hasAnyPool || (await mintExists())) {
      rememberMint(addr);
    } else if (pairAnswer) {
      const { pair, mint } = targetMintOfPair(pairAnswer);
      if (mint && mint !== addr) {
        await switchToMint(mint, pair);
      } else if (mint) {
        rememberMint(addr);
        allPairs = [pair];
      }
    }
  }

  POOL_TYPES.forEach((type, i) => {
    for (const { pair, exact } of searchPairs(searches[i], type, tokenMint)) {
      const existing = allPairs.find((p) => p.pairAddress === pair.pairAddress);
      if (!existing) {
        allPairs.push(pair);
      } else if (isMeteoraDex(existing.dexId) && !isDammV1(existing)) {
        existing._meteoraData = exact;
        if (exact.tvl != null) existing.liquidity = { ...(existing.liquidity || {}), usd: exact.tvl };
      }
    }
  });

  repairQuotePrices(allPairs, tokenMint, "solana");
  const names = tokenNames(allPairs, tokenMint);
  const signals = rugSignals(tokenMint, searches[0]?.data, searches[1]?.data, allPairs);

  let mintMeta = null;
  const mintMetaReady = mintCheck.current
    ? mintCheck.current.promise.then((data) => { mintMeta = data; }, () => {})
    : Promise.resolve();

  const needsEnrich = allPairs.some((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact);

  await Promise.all([
    needsEnrich
      ? enrichMeteoraPools(allPairs, tokenMint, { meta })
          .catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message))
      : null,
    mintMetaReady,
  ]);

  const counted = allPairs.filter((p) => !(p.chainId === "solana" && isMeteoraDex(p.dexId) &&
    (isDammV1(p) || p._meteoraData?.isRejected)));
  if (needsEnrich) repairQuotePrices(counted, tokenMint, "solana");
  const prices = benchmark(counted, tokenMint, "solana");
  return makePayload({
    tokenMint,
    pairs: allPairs,
    names,
    prices,
    rugTelemetry: {
      mintMeta,
      holders: signals.holders,
      fdvUsd: signals.fdvUsd ?? prices.marketCap,
      createdAtMs: signals.createdAtMs,
      freezeAuthorityDisabledHint: signals.freezeAuthorityDisabledHint,
      isBlacklistedPool: signals.isBlacklistedPool,
    },
    partial: meta.failed,
    seq: nextSeq(),
  });
}

const scans = new Map();

export function getMeteoraPools(addr, { addressKind = "unknown", nextSeq, emitFresh }) {
  const settled = justSettled.get(addr);
  if (settled) return Promise.resolve(settled);

  const running = scans.get(addr);
  if (running) return running;

  /** @type {Promise<any> | null} */
  let scan = null;
  const end = () => {
    if (scans.get(addr) === scan) scans.delete(addr);
  };
  scan = resolveAndFetchPools(addr, { addressKind, nextSeq }).then(
    (data) => {
      end();
      if (!data.partial) {
        justSettled.set(addr, data);
        recentResults.set(addr, data);
        if (data.tokenMint && data.tokenMint !== addr) recentResults.set(data.tokenMint, data);
      }
      emitFresh?.(data);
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
 * @param {string} addr
 * @param {{ addressKind?: string, fast?: boolean, tabId?: number | null, nextSeq: () => number, emitFresh?: (data: any) => void }} opts
 */
export function serveMeteoraPools(addr, { addressKind = "unknown", fast = true, tabId = null, nextSeq, emitFresh }) {
  const ok = (data) => ({ success: true, data });
  const fail = (err) => {
    console.error("[MetAgent Background] Error resolving Solana pools:", err);
    return { success: false, error: err?.message || "Failed to fetch pools" };
  };
  const push = (data) => {
    if (data) sendToTab(tabId, { type: MSG.POOLS_ENRICHED, requestedAddr: addr, chain: "solana", data });
  };

  if (!fast) return getMeteoraPools(addr, { addressKind, nextSeq, emitFresh }).then(ok, fail);

  return new Promise((reply) => {
    warm.whenReady(() => {
      const settled = justSettled.get(addr);
      if (settled) return reply(ok(settled));

      const recent = recentResults.get(addr) ?? (pairMints.has(addr) ? recentResults.get(pairMints.get(addr)) : undefined);
      if (recent) {
        reply(ok({ ...recent, stale: true }));
        getMeteoraPools(addr, { addressKind, nextSeq, emitFresh }).then(push, () => {});
        return;
      }

      getMeteoraPools(addr, { addressKind, nextSeq, emitFresh }).then((data) => reply(ok(data)), (err) => reply(fail(err)));
    });
  });
}
