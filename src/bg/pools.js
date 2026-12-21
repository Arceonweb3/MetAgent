// Pool scan orchestrator, stale-while-revalidate serving, watchlist scans & token metadata backfill
import { MSG, POOL_TYPES } from "../shared/protocol.js";
import { isSupportedMeteoraPair, classifyPoolType } from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { TIMEOUTS, fetchJson } from "./http.js";
import { tokenName } from "./coingecko.js";
import { sendToTab } from "./tabs.js";
import { mintSide, searchPairs, rugSignals, tokenNames, targetMintOfPair, repairQuotePrices } from "./parse.js";
import {
  knownMints, pairMints, recentResults, justSettled,
  cachesReady, whenCachesReady, maybeMirrorRecent, rememberMint, rememberPair, getCachedPoolTokens,
} from "./pools/cache.js";
import {
  DEXSCREENER, datapiPool, fetchMintSecurity, enrichMeteoraPools, searchMeteoraPools,
  fetchTokenPairs, fetchPairByAddress, rejectUnverifiedCoingeckoPools,
  fetchTokenMarket, fetchTokenInfo, fetchLaunchOrigin, mergeSearchPairs, needsEnrichment, finalizePayload,
} from "./pools/enrich.js";

export { getCachedPoolTokens, datapiPool };

async function finishScan({ tokenMint, allPairs, searches, dataSource, mintCheck, market, infoCheck, launchCheck, meta }) {
  mergeSearchPairs(allPairs, searches, tokenMint);
  rejectUnverifiedCoingeckoPools(allPairs, dataSource);
  repairQuotePrices(allPairs, tokenMint);
  const names = tokenNames(allPairs, tokenMint);
  const signals = rugSignals(tokenMint, searches[0]?.data, searches[2]?.data, allPairs, searches[1]?.data);
  let mintMeta = null;
  const needsEnrich = needsEnrichment(allPairs);
  const [, , marketData, info, launch] = await Promise.all([
    needsEnrich ? enrichMeteoraPools(allPairs, tokenMint, { meta }).catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message)) : null,
    mintCheck ? mintCheck.promise.then((d) => { mintMeta = d; }, () => {}) : null,
    market?.mint === tokenMint ? market.promise : null,
    infoCheck?.mint === tokenMint ? infoCheck.promise : null,
    launchCheck?.mint === tokenMint ? launchCheck.promise : null,
  ]);
  return finalizePayload({ tokenMint, allPairs, names, signals, dataSource, mintMeta, marketData, info, launch, needsEnrich, partial: meta.failed });
}

async function resolveAndFetchPools(addr, { addressKind = "unknown" } = {}) {
  await cachesReady;
  const meta = { failed: false };
  let tokenMint = addr, allPairs = [], dataSource = /** @type {string | null} */ (null);
  let searches = /** @type {any[]} */ (POOL_TYPES.map(() => null));
  let market = /** @type {any} */ (null);
  let mintCheck = /** @type {{ mint: string, promise: Promise<any> } | null} */ (null);
  let infoCheck = /** @type {{ mint: string, promise: Promise<any> } | null} */ (null);
  let launchCheck = /** @type {{ mint: string, promise: Promise<any> } | null} */ (null);

  const fetchTokens = async (mint, targetMeta = meta) => {
    const { answer, source } = await fetchTokenPairs(mint, targetMeta);
    return { pairs: Array.isArray(answer?.pairs) ? answer.pairs : [], source };
  };
  /** @param {number} timeout @param {{ targetMeta?: { failed: boolean }, signal?: AbortSignal | null }} [opts] */
  const fetchPair = async (timeout, { targetMeta = meta, signal = null } = {}) => {
    const { answer, source } = await fetchPairByAddress(addr, targetMeta, timeout, { signal });
    return { ...targetMintOfPair(answer), source };
  };
  const startChecks = (mint) => {
    mintCheck = isPublicKey(mint) ? { mint, promise: fetchMintSecurity(mint) } : null;
    if (infoCheck?.mint !== mint) infoCheck = { mint, promise: fetchTokenInfo(mint) };
    if (launchCheck?.mint !== mint) launchCheck = { mint, promise: fetchLaunchOrigin(mint) };
    if (market?.mint !== mint) market = { mint, promise: fetchTokenMarket(mint) };
  };
  const mintExists = async () => !!(await mintCheck?.promise)?.exists;
  const hasSearchPool = (mint) => searches.some((s) => Array.isArray(s?.data) && s.data.some((p) => mintSide(p, mint) != null));
  /** @param {string} mint @param {any} [fallbackPair] */
  const fetchByMint = async (mint, fallbackPair = null) => {
    startChecks(mint);
    const [tokens, answers] = await Promise.all([fetchTokens(mint), searchMeteoraPools(mint, meta)]);
    searches = answers;
    allPairs = tokens.pairs;
    dataSource = tokens.source;
    if (!allPairs.length && fallbackPair) { allPairs = [fallbackPair.pair]; dataSource = fallbackPair.source; }
  };
  const switchToMint = async (resolved) => {
    meta.failed = false;
    tokenMint = resolved.mint;
    rememberPair(addr, resolved.mint);
    await fetchByMint(resolved.mint, resolved);
  };

  const knownMint = knownMints.has(addr), knownPairMint = pairMints.get(addr);
  if (addressKind === "pair" && !knownPairMint && !knownMint) {
    const resolved = await fetchPair(TIMEOUTS.dexscreener);
    if (resolved.mint) await switchToMint(resolved);
  } else if (knownMint || knownPairMint || addressKind === "mint") {
    tokenMint = knownPairMint || addr;
    await fetchByMint(tokenMint);
    if (allPairs.length > 0 || hasSearchPool(tokenMint) || (await mintExists())) {
      if (!knownPairMint) rememberMint(addr);
    } else if (!knownMint && !knownPairMint) {
      const resolved = await fetchPair(TIMEOUTS.pairRecheck);
      if (resolved.mint && resolved.mint !== tokenMint) await switchToMint(resolved);
    }
  } else {
    const probeAc = new AbortController(), pairAc = new AbortController();
    startChecks(addr);
    const searchMeta = { failed: false }, pairMeta = { failed: false }, tokenMeta = { failed: false };
    const searchP = searchMeteoraPools(addr, searchMeta, { signal: probeAc.signal });
    const pairP = fetchPair(TIMEOUTS.dexscreener, { targetMeta: pairMeta, signal: pairAc.signal });
    pairP.catch(() => {});
    const tokens = await fetchTokens(addr, tokenMeta);
    allPairs = tokens.pairs;
    dataSource = tokens.source;
    if (allPairs.length > 0) pairAc.abort();
    const pairAnswer = allPairs.length === 0 ? await pairP : null;
    const resolvedPair = pairAnswer?.pair ? pairAnswer : null;
    if (resolvedPair?.mint && resolvedPair.mint !== addr) {
      probeAc.abort();
      await switchToMint(resolvedPair);
    } else {
      if (tokenMeta.failed || (allPairs.length === 0 && pairMeta.failed)) meta.failed = true;
      searches = await searchP;
      if (searchMeta.failed) meta.failed = true;
      if (allPairs.length > 0 || hasSearchPool(addr) || (await mintExists())) rememberMint(addr);
      else if (resolvedPair?.mint) {
        rememberMint(addr);
        allPairs = [resolvedPair.pair];
        dataSource = resolvedPair.source;
      }
    }
  }

  return finishScan({ tokenMint, allPairs, searches, dataSource, mintCheck, market, infoCheck, launchCheck, meta });
}

const scans = new Map(), freshListeners = [];
export const onFreshPools = (fn) => { freshListeners.push(fn); };

function notifyFreshListeners(data) {
  for (const fn of freshListeners) {
    Promise.resolve().then(() => fn(data)).catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e.message));
  }
}

export function getPools(addr, { addressKind = "unknown" } = {}) {
  const canonical = pairMints.get(addr);
  const settled = justSettled.get(addr) || (canonical ? justSettled.get(canonical) : undefined);
  if (settled) return Promise.resolve(settled);
  const running = scans.get(addr) || (canonical ? scans.get(canonical) : undefined);
  if (running) return running;

  /** @type {Promise<any> | null} */
  let scan = null;
  const end = () => { if (scans.get(addr) === scan) scans.delete(addr); };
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
      notifyFreshListeners(data);
      return data;
    },
    (err) => { end(); throw err; }
  );
  scans.set(addr, scan);
  return scan;
}

/** @param {string} mint @param {"all" | "dlmm" | "damm"} [target] */
export async function scanForWatchlist(mint, target = "all") {
  if (target === "all") return getPools(mint, { addressKind: "mint" });
  const existing = justSettled.get(mint) || scans.get(mint);
  if (existing) return existing;

  await cachesReady;
  const wantType = target === "dlmm" ? "DLMM" : "DAMM v2", meta = { failed: false };
  const [tokens, searches] = await Promise.all([
    fetchTokenPairs(mint, meta),
    searchMeteoraPools(mint, meta, { types: [wantType] }),
  ]);
  const allPairs = Array.isArray(tokens.answer?.pairs) ? tokens.answer.pairs : [];
  mergeSearchPairs(allPairs, searches, mint, [wantType]);
  rejectUnverifiedCoingeckoPools(allPairs, tokens.source);

  const hasCandidate = allPairs.some((p) => {
    if (!isSupportedMeteoraPair(p) || p._meteoraData?.isRejected) return false;
    const type = classifyPoolType(p);
    return type === wantType || type === null;
  });
  if (!hasCandidate) {
    if (meta.failed) throw new Error("watchlist scan incomplete: a pool source failed");
    return null;
  }

  const mintCheck = isPublicKey(mint) ? { mint, promise: fetchMintSecurity(mint).catch(() => null) } : null;
  const data = await finishScan({
    tokenMint: mint, allPairs, searches, dataSource: tokens.source, mintCheck,
    market: { mint, promise: fetchTokenMarket(mint) },
    infoCheck: { mint, promise: fetchTokenInfo(mint) },
    launchCheck: { mint, promise: fetchLaunchOrigin(mint) },
    meta,
  });
  notifyFreshListeners(data);
  return data;
}

export function servePools(addr, { addressKind = "unknown", fast = true, tabId = null } = {}) {
  const ok = (data) => ({ success: true, data });
  const fail = (err) => {
    console.error("[MetAgent Background] Error resolving pools:", err);
    return { success: false, error: err?.message || "Failed to fetch pools" };
  };
  const push = (data) => { if (data && tabId != null) sendToTab(tabId, { type: MSG.POOLS_ENRICHED, requestedAddr: addr, data }); };
  if (!fast) return getPools(addr, { addressKind }).then(ok, fail);

  return new Promise((reply) => {
    whenCachesReady(() => {
      const canonical = pairMints.get(addr);
      const settled = justSettled.get(addr) || (canonical ? justSettled.get(canonical) : undefined);
      if (settled) return reply(ok(settled));
      const recent = recentResults.get(addr) ?? (canonical ? recentResults.get(canonical) : undefined);
      if (recent) {
        reply(ok({ ...recent, stale: true }));
        getPools(addr, { addressKind }).then(push, () => {});
        return;
      }
      getPools(addr, { addressKind }).then((data) => reply(ok(data)), (err) => reply(fail(err)));
    });
  });
}

export async function fetchTokenMeta(mint) {
  await cachesReady;
  const cached = recentResults.get(mint);
  if (cached && (cached.tokenSymbol || cached.tokenName)) {
    return { tokenSymbol: cached.tokenSymbol || "", tokenName: cached.tokenName || "", failed: false };
  }
  const fromCg = await tokenName(mint).catch(() => null);
  if (fromCg && (fromCg.symbol || fromCg.name)) return { tokenSymbol: fromCg.symbol, tokenName: fromCg.name, failed: false };
  const meta = { failed: false };
  const tokens = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: TIMEOUTS.dexscreener, meta });
  let names = tokenNames(Array.isArray(tokens?.pairs) ? tokens.pairs : [], mint);
  if (!names.tokenSymbol && !names.tokenName) {
    const searchPairsAll = [], answers = await searchMeteoraPools(mint, meta);
    POOL_TYPES.forEach((type, i) => { for (const { pair } of searchPairs(answers[i], type, mint)) searchPairsAll.push(pair); });
    names = tokenNames(searchPairsAll, mint);
  }
  return {
    tokenSymbol: names.tokenSymbol || "",
    tokenName: names.tokenName || "",
    failed: meta.failed && !names.tokenSymbol && !names.tokenName,
  };
}
