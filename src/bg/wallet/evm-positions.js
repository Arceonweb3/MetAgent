/* ──────────────────────────────────────────────────────────────
   MetAgent — Background wallet adapter: EVM (Delta / Uniswap LP)
   100% ToS-compliant: uses ONLY public EVM RPC + Multicall3 +
   DexScreener public USD pricing. Zero calls to Delta's /ix/* or
   /api/* endpoints.

   Discovers open and recently closed LP positions across enabled
   Delta EVM chains (Robinhood, Base, BNB Chain, Arc, Elysium)
   from 3 on-chain sources:
     1. Direct Uniswap V3 NFTs (ERC-721 Enumerable — all-time)
     2. Delta LadderManager V3 & V4 Ladders (filtered logs + live
        ownerOfV3 / ownerOfV4 verification + recent close/fee logs)
     3. Direct Uniswap V4 NFTs (filtered PosM Transfer logs + live
        ownerOf / getPoolAndPositionInfo / getPositionLiquidity)
   Maps output onto the shared WalletView model (wallet-model.js).
   ────────────────────────────────────────────────────────────── */

import {
  ZERO_ADDRESS, isEvmAddress, isV4PoolId, SELECTORS, TOPICS,
  padTopicAddress, encodeBalanceOf, encodeTokenOfOwnerByIndex,
  encodeUint256Arg, encodeGetPool, encodeV3Ticks,
  encodeV4GetSlot0, encodeV4GetFeeGrowthInside, encodeV4GetPositionInfo,
  decodeUint256, decodeTwoUint256, decodeAddress, decodeErc20String,
  decodeV3Position, decodeV3TickFeeGrowth, decodeV3Slot0, decodeV4Slot0,
  decodeV4PoolAndPositionInfo, decodeV4StatePositionInfo,
  decodePositionClosedData, decodeFeesCollectedData, decodeLogUint256Array,
  amountsForLiquidity, computeV3FeeGrowthInside, unclaimedFeesFromGrowth, priceFromSqrtPriceX96,
} from "../../shared/evm.js";
import {
  getChain, normalizeChainSlug, EVM_CHAIN_SLUGS, isEvmChain, isChainEnabled,
  isTrustedQuoteAddress, isStableUsdAddress, deltaPoolUrl,
} from "../../shared/chains.js";
import {
  CHAIN_LOG_WINDOW_LABELS, buildWalletView, normalizeEvmPosition, evmCoverageNote,
} from "../../shared/wallet-model.js";
import { TIMEOUTS, fetchJson, evmRpc, evmMulticall } from "../http.js";
import { fetchLogsWindowed, blockTimestamps } from "../evm/logs.js";
import { v4PoolKeys } from "../evm/poolkeys.js";
import { createCache } from "../cache.js";

export { CHAIN_LOG_WINDOW_LABELS };

const DEXSCREENER_TOKENS = "https://api.dexscreener.com/latest/dex/tokens";
const MC_CHUNK = 75;
const MAX_DIRECT_V3 = 120;
const MAX_SMALL_LM_ENUM = 80;
const MAX_CANDIDATE_RUNGS = 180;
const MAX_CLOSED_LOGS = 240;
const MAX_CHART_BARS = 36;
const SHAPE_RATIO = 1.25;

// Caches: open wallet scan (45s), immutable ERC-20 meta (30m), immutable V3 pool addresses (30m), native USD (2m)
const walletCache = createCache({ ttl: 45e3, max: 30 });
const tokenMetaCache = createCache({ ttl: 30 * 60e3, max: 400 });
const v3PoolAddrCache = createCache({ ttl: 30 * 60e3, max: 400 });
const nativePriceCache = createCache({ ttl: 2 * 60e3, max: 10 });

async function multicallChunked(chainSlug, calls) {
  if (!calls.length) return [];
  const out = [];
  for (let i = 0; i < calls.length; i += MC_CHUNK) {
    const slice = calls.slice(i, i + MC_CHUNK);
    const res = await evmMulticall(chainSlug, slice);
    if (!res) {
      for (let j = 0; j < slice.length; j++) out.push({ success: false, returnData: "0x" });
    } else {
      for (let j = 0; j < slice.length; j++) out.push(res[j] || { success: false, returnData: "0x" });
    }
  }
  return out;
}

// 1. Direct Uniswap V3 positions owned by `wallet` via ERC-721 Enumerable (all-time)
async function scanDirectV3(chain, wallet) {
  const npm = chain.contracts?.v3Positions;
  if (!npm) return [];

  const balHex = await evmRpc(chain.slug, "eth_call", [{ to: npm, data: encodeBalanceOf(wallet) }, "latest"]);
  const totalBig = decodeUint256(balHex);
  const total = totalBig != null ? Number(totalBig) : 0;
  if (!Number.isFinite(total) || total <= 0) return [];

  const start = Math.max(0, total - MAX_DIRECT_V3);
  const idxCalls = [];
  for (let i = start; i < total; i++) {
    idxCalls.push({ target: npm, allowFailure: true, callData: encodeTokenOfOwnerByIndex(wallet, i) });
  }
  const idxRes = await multicallChunked(chain.slug, idxCalls);
  const tokenIds = [];
  for (const r of idxRes) {
    if (!r.success) continue;
    const id = decodeUint256(r.returnData);
    if (id != null && id > 0n) tokenIds.push(id.toString());
  }
  if (!tokenIds.length) return [];

  const posCalls = tokenIds.map((id) => ({
    target: npm,
    allowFailure: true,
    callData: encodeUint256Arg(SELECTORS.V3_POSITIONS, id),
  }));
  const posRes = await multicallChunked(chain.slug, posCalls);

  const open = [];
  for (let i = 0; i < tokenIds.length; i++) {
    if (!posRes[i]?.success) continue;
    const p = decodeV3Position(posRes[i].returnData);
    if (!p || p.tickLower == null || p.tickUpper == null) continue;
    if (p.liquidity === 0n && p.tokensOwed0 === 0n && p.tokensOwed1 === 0n) continue;
    open.push({
      id: tokenIds[i],
      version: "v3",
      source: "direct",
      manager: null,
      poolId: null,
      token0: p.token0,
      token1: p.token1,
      fee: p.fee,
      tickLower: p.tickLower,
      tickUpper: p.tickUpper,
      liquidity: p.liquidity,
      feeGrowthInside0LastX128: p.feeGrowthInside0LastX128,
      feeGrowthInside1LastX128: p.feeGrowthInside1LastX128,
      tokensOwed0: p.tokensOwed0,
      tokensOwed1: p.tokensOwed1,
    });
  }
  return open;
}

// 2. Delta LadderManager managed V3 & V4 rungs + Direct V4 PosM NFTs + Recent Closed / Collected Fees logs
async function scanManagedAndV4(chain, wallet) {
  const walletLow = wallet.toLowerCase();
  const walletTopic = padTopicAddress(wallet);
  const lms = chain.contracts?.ladderManagers || [];
  const npm = chain.contracts?.v3Positions;
  const v4Posm = chain.contracts?.v4Posm;

  /** @type {Map<string, { id: string, version: "v3"|"v4", manager: string }>} */
  const managedCandidates = new Map();
  /** @type {Set<string>} */
  const directV4Ids = new Set();
  /** @type {Map<string, string>} token id -> V4 pool id, from the manager's own open events */
  const v4PoolIdByTokenId = new Map();
  /** @type {Map<string, number>} "<version>:<token id>" -> earliest block it was opened at */
  const openBlockByTokenId = new Map();
  const noteOpenBlock = (version, id, block) => {
    if (!block || !Number.isFinite(block)) return;
    const key = `${version}:${id}`;
    const prev = openBlockByTokenId.get(key);
    if (prev == null || block < prev) openBlockByTokenId.set(key, block);
  };
  /** @type {Set<string>} */
  const seenEventKeys = new Set();
  /** @type {Array<{ kind: "closed"|"decreased"|"fees", version: "v3"|"v4", tokenId: string, amount0: bigint, amount1: bigint, fee0: bigint, fee1: bigint, txHash: string, blockNumber: number }>} */
  const closedEvents = [];

  let partialLogs = false;
  /** @type {{ from: number, to: number, reachedStart: boolean } | null} */
  let logWindow = null;
  // Every windowed query here shares one config, so the first answer describes the span for all.
  const noteWindow = (r) => {
    if (r.partial) partialLogs = true;
    if (!logWindow && r.scannedFrom != null && r.scannedTo != null) {
      logWindow = { from: r.scannedFrom, to: r.scannedTo, reachedStart: !!r.reachedStart };
    }
  };

  const jobs = [];
  // Query each LadderManager individually with topics: [null, walletTopic] (1 value per topic slot — required by Arbitrum/Nitro RPCs like Robinhood!)
  for (const lm of lms) {
    jobs.push(
      fetchLogsWindowed(
        chain.slug,
        { address: lm, topics: [null, walletTopic] },
        chain.logsConfig
      ).then((res) => {
        noteWindow(res);
        for (const log of res.logs) {
          const t0 = String(log?.topics?.[0] || "").toLowerCase();
          const manager = String(log?.address || lm).toLowerCase();
          if (!isEvmAddress(manager)) continue;
          const txHash = String(log?.transactionHash || "").toLowerCase();
          const logIdx = log?.logIndex != null ? String(log.logIndex) : "";
          const blockNumber = typeof log?.blockNumber === "string" ? parseInt(log.blockNumber, 16) : 0;

          if (t0 === TOPICS.MANAGED_OPEN_V3) {
            for (const id of decodeLogUint256Array(log.data, 0)) {
              managedCandidates.set(`v3:${manager}:${id}`, { id, version: "v3", manager });
              noteOpenBlock("v3", id, blockNumber);
            }
          } else if (t0 === TOPICS.MANAGED_OPEN_V4 || t0 === TOPICS.MANAGED_TOPPED_UP_V4) {
            // ManagedOpened*V4 indexes the V4 pool id in topic 2. Keeping it is what lets a
            // position that has since been burned still name its pool: PosM forgets a burned
            // token id, so this log is the only link left from the token id to its pool.
            const loggedPoolId = String(log?.topics?.[2] || "").toLowerCase();
            const poolId = isV4PoolId(loggedPoolId) ? loggedPoolId : null;
            for (const id of decodeLogUint256Array(log.data, 0)) {
              managedCandidates.set(`v4:${manager}:${id}`, { id, version: "v4", manager });
              if (poolId && !v4PoolIdByTokenId.has(id)) v4PoolIdByTokenId.set(id, poolId);
              noteOpenBlock("v4", id, blockNumber);
            }
          } else if (t0 === TOPICS.POSITION_CLOSED || t0 === TOPICS.POSITION_DECREASED) {
            const dec = decodePositionClosedData(log.data);
            if (dec) {
              managedCandidates.set(`${dec.version}:${manager}:${dec.tokenId}`, { id: dec.tokenId, version: dec.version, manager });
              const evKey = txHash ? `${t0}:${txHash}:${logIdx || dec.tokenId}` : "";
              if (!evKey || !seenEventKeys.has(evKey)) {
                if (evKey) seenEventKeys.add(evKey);
                closedEvents.push({
                  kind: t0 === TOPICS.POSITION_CLOSED ? "closed" : "decreased",
                  version: dec.version,
                  tokenId: dec.tokenId,
                  amount0: dec.amount0,
                  amount1: dec.amount1,
                  fee0: 0n,
                  fee1: 0n,
                  txHash,
                  blockNumber: Number.isFinite(blockNumber) ? blockNumber : 0,
                });
              }
            }
          } else if (t0 === TOPICS.FEES_COLLECTED) {
            const dec = decodeFeesCollectedData(log.data);
            if (dec) {
              managedCandidates.set(`${dec.version}:${manager}:${dec.tokenId}`, { id: dec.tokenId, version: dec.version, manager });
              const evKey = txHash ? `${t0}:${txHash}:${logIdx || dec.tokenId}` : "";
              if ((dec.userAmt0 > 0n || dec.userAmt1 > 0n) && (!evKey || !seenEventKeys.has(evKey))) {
                if (evKey) seenEventKeys.add(evKey);
                closedEvents.push({
                  kind: "fees",
                  version: dec.version,
                  tokenId: dec.tokenId,
                  amount0: 0n,
                  amount1: 0n,
                  fee0: dec.userAmt0,
                  fee1: dec.userAmt1,
                  txHash,
                  blockNumber: Number.isFinite(blockNumber) ? blockNumber : 0,
                });
              }
            }
          } else if (t0 === TOPICS.MANAGED_DEPOSIT) {
            const raw = String(log.data || "").replace(/^0x/, "");
            if (raw.length >= 128) {
              const ver = Number(BigInt("0x" + raw.slice(0, 64)));
              const id = BigInt("0x" + raw.slice(64, 128)).toString();
              if (id !== "0") {
                const version = ver === 2 || ver === 4 ? "v4" : "v3";
                managedCandidates.set(`${version}:${manager}:${id}`, { id, version, manager });
              }
            }
          }
        }
      })
    );
  }

  if (v4Posm) {
    jobs.push(
      fetchLogsWindowed(
        chain.slug,
        // Any PosM transfer INTO the wallet, not just a mint from the zero address: a V4 position
        // NFT that was bought or moved between a user's own wallets is theirs just the same.
        // Live `ownerOf` verification below still decides what counts as held right now.
        { address: v4Posm, topics: [TOPICS.TRANSFER, null, walletTopic] },
        chain.logsConfig
      ).then((res) => {
        noteWindow(res);
        for (const log of res.logs) {
          const idHex = log?.topics?.[3];
          if (idHex) {
            try {
              const id = BigInt(idHex).toString();
              if (id !== "0") {
                directV4Ids.add(id);
                const block = typeof log?.blockNumber === "string" ? parseInt(log.blockNumber, 16) : 0;
                noteOpenBlock("v4", id, block);
              }
            } catch {}
          }
        }
      })
    );
  }

  // On chains with small V3 LadderManager vaults (<= 80 NFTs, e.g. BNB & Arc), enumerate all managed V3 NFTs directly (all-time!)
  if (npm && lms.length) {
    jobs.push(
      (async () => {
        const primaryLm = lms[0];
        const balHex = await evmRpc(chain.slug, "eth_call", [{ to: npm, data: encodeBalanceOf(primaryLm) }, "latest"]);
        const countBig = decodeUint256(balHex);
        const count = countBig != null ? Number(countBig) : 0;
        if (!count || count > MAX_SMALL_LM_ENUM) return;
        const idxCalls = [];
        for (let i = 0; i < count; i++) {
          idxCalls.push({ target: npm, allowFailure: true, callData: encodeTokenOfOwnerByIndex(primaryLm, i) });
        }
        const idxRes = await multicallChunked(chain.slug, idxCalls);
        const ids = idxRes
          .map((r) => (r.success ? decodeUint256(r.returnData)?.toString() ?? null : null))
          .filter((id) => typeof id === "string" && id.length > 0);
        if (!ids.length) return;
        const ownerCalls = ids.map((id) => ({
          target: primaryLm,
          allowFailure: true,
          callData: encodeUint256Arg(SELECTORS.LM_OWNER_OF_V3, id),
        }));
        const ownerRes = await multicallChunked(chain.slug, ownerCalls);
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const owner = ownerRes[i]?.success ? decodeAddress(ownerRes[i].returnData) : null;
          if (id && owner === walletLow) {
            managedCandidates.set(`v3:${primaryLm.toLowerCase()}:${id}`, {
              id,
              version: "v3",
              manager: primaryLm.toLowerCase(),
            });
          }
        }
      })()
    );
  }

  await Promise.all(jobs);

  const v3ManagedList = [...managedCandidates.values()].filter((c) => c.version === "v3").slice(-MAX_CANDIDATE_RUNGS);
  const v4ManagedList = [...managedCandidates.values()].filter((c) => c.version === "v4").slice(-MAX_CANDIDATE_RUNGS);
  const v4DirectList = [...directV4Ids].slice(-MAX_CANDIDATE_RUNGS);

  const open = [];

  // Verify live ownership & state of managed V3 rungs
  if (v3ManagedList.length && npm) {
    const calls = [];
    for (const c of v3ManagedList) {
      calls.push({ target: c.manager, allowFailure: true, callData: encodeUint256Arg(SELECTORS.LM_OWNER_OF_V3, c.id) });
      calls.push({ target: npm, allowFailure: true, callData: encodeUint256Arg(SELECTORS.V3_POSITIONS, c.id) });
    }
    const res = await multicallChunked(chain.slug, calls);
    for (let i = 0; i < v3ManagedList.length; i++) {
      const ownerRes = res[i * 2];
      const posRes = res[i * 2 + 1];
      const owner = ownerRes?.success ? decodeAddress(ownerRes.returnData) : null;
      if (owner !== walletLow || !posRes?.success) continue;
      const p = decodeV3Position(posRes.returnData);
      if (!p || p.tickLower == null || p.tickUpper == null) continue;
      if (p.liquidity === 0n && p.tokensOwed0 === 0n && p.tokensOwed1 === 0n) continue;
      open.push({
        id: v3ManagedList[i].id,
        version: "v3",
        source: "ladder",
        manager: v3ManagedList[i].manager,
        poolId: null,
        token0: p.token0,
        token1: p.token1,
        fee: p.fee,
        tickLower: p.tickLower,
        tickUpper: p.tickUpper,
        liquidity: p.liquidity,
        feeGrowthInside0LastX128: p.feeGrowthInside0LastX128,
        feeGrowthInside1LastX128: p.feeGrowthInside1LastX128,
        tokensOwed0: p.tokensOwed0,
        tokensOwed1: p.tokensOwed1,
      });
    }
  }

  // Verify live ownership & state of managed + direct V4 rungs
  const allV4 = [
    ...v4ManagedList.map((c) => ({ id: c.id, source: "ladder", manager: c.manager })),
    ...v4DirectList.map((id) => ({ id, source: "direct", manager: null })),
  ];
  if (allV4.length && v4Posm) {
    const calls = [];
    for (const item of allV4) {
      calls.push(
        item.manager
          ? { target: item.manager, allowFailure: true, callData: encodeUint256Arg(SELECTORS.LM_OWNER_OF_V4, item.id) }
          : { target: v4Posm, allowFailure: true, callData: encodeUint256Arg(SELECTORS.ERC721_OWNER_OF, item.id) }
      );
      calls.push({ target: v4Posm, allowFailure: true, callData: encodeUint256Arg(SELECTORS.V4_GET_POOL_AND_POS_INFO, item.id) });
      calls.push({ target: v4Posm, allowFailure: true, callData: encodeUint256Arg(SELECTORS.V4_GET_POS_LIQUIDITY, item.id) });
    }
    const res = await multicallChunked(chain.slug, calls);
    const seenV4 = new Set();
    for (let i = 0; i < allV4.length; i++) {
      const ownerRes = res[i * 3];
      const infoRes = res[i * 3 + 1];
      const liqRes = res[i * 3 + 2];
      const owner = ownerRes?.success ? decodeAddress(ownerRes.returnData) : null;
      if (owner !== walletLow || !infoRes?.success || !liqRes?.success) continue;
      const liq = decodeUint256(liqRes.returnData);
      if (liq == null || liq <= 0n) continue;
      const info = decodeV4PoolAndPositionInfo(infoRes.returnData);
      if (!info) continue;
      const dedupKey = `${allV4[i].source}:${allV4[i].id}`;
      if (seenV4.has(dedupKey)) continue;
      seenV4.add(dedupKey);
      open.push({
        id: allV4[i].id,
        version: "v4",
        source: allV4[i].source,
        manager: allV4[i].manager,
        poolId: info.poolId,
        token0: info.currency0,
        token1: info.currency1,
        fee: info.fee,
        tickSpacing: info.tickSpacing,
        hooks: info.hooks,
        tickLower: info.tickLower,
        tickUpper: info.tickUpper,
        liquidity: liq,
        tokensOwed0: 0n,
        tokensOwed1: 0n,
      });
    }
  }

  return {
    rungs: open,
    closedEvents: closedEvents.slice(-MAX_CLOSED_LOGS),
    partialLogs,
    logWindow,
    v4PoolIdByTokenId,
    openBlockByTokenId,
  };
}

// Resolves token metadata (symbol + decimals) with caching and chain-native ZERO_ADDRESS support
async function resolveTokenMeta(chain, addresses) {
  /** @type {Map<string, { symbol: string, decimals: number }>} */
  const meta = new Map();
  const missing = [];

  for (const raw of addresses) {
    const addr = String(raw || "").toLowerCase();
    if (!addr || meta.has(addr)) continue;
    if (addr === ZERO_ADDRESS) {
      meta.set(addr, { symbol: chain.nativeSymbol, decimals: chain.nativeDecimals });
      continue;
    }
    const quote = chain.trustedQuotes.find((q) => q.address.toLowerCase() === addr);
    if (quote) {
      meta.set(addr, { symbol: quote.symbol, decimals: quote.decimals });
      continue;
    }
    const cached = tokenMetaCache.get(`${chain.slug}:${addr}`);
    if (cached) {
      meta.set(addr, cached);
      continue;
    }
    missing.push(addr);
  }

  if (missing.length) {
    const calls = [];
    for (const addr of missing) {
      calls.push({ target: addr, allowFailure: true, callData: SELECTORS.ERC20_SYMBOL });
      calls.push({ target: addr, allowFailure: true, callData: SELECTORS.ERC20_DECIMALS });
    }
    const res = await multicallChunked(chain.slug, calls);
    for (let i = 0; i < missing.length; i++) {
      const sym = res[i * 2]?.success ? decodeErc20String(res[i * 2].returnData) : null;
      const decBig = res[i * 2 + 1]?.success ? decodeUint256(res[i * 2 + 1].returnData) : null;
      const entry = {
        symbol: sym || `${missing[i].slice(0, 6)}…`,
        decimals: decBig != null && decBig <= 36n ? Number(decBig) : 18,
      };
      meta.set(missing[i], entry);
      if (sym) tokenMetaCache.set(`${chain.slug}:${missing[i]}`, entry);
    }
  }
  return meta;
}

// Fetches USD prices for tokens on a chain via DexScreener public endpoint.
async function resolveTokenUsdPrices(chain, addresses) {
  /** @type {Map<string, number>} */
  const prices = new Map();
  const lookupSet = new Set();
  const wrappedLow = chain.wrappedNative ? chain.wrappedNative.toLowerCase() : null;
  let needNative = false;

  for (const raw of addresses) {
    const addr = String(raw || "").toLowerCase();
    if (!addr) continue;
    if (isStableUsdAddress(chain.slug, addr)) {
      prices.set(addr, 1.0);
      continue;
    }
    if (addr === ZERO_ADDRESS || (wrappedLow && addr === wrappedLow)) {
      needNative = true;
      continue;
    }
    if (isEvmAddress(addr)) lookupSet.add(addr);
  }

  const recordPairs = (pairs) => {
    /** @type {Map<string, { price: number, liq: number }>} */
    const best = new Map();
    for (const p of pairs) {
      if (normalizeChainSlug(p?.chainId) !== chain.slug) continue;
      const liq = Number(p?.liquidity?.usd) || 0;
      const baseAddr = String(p?.baseToken?.address || "").toLowerCase();
      const quoteAddr = String(p?.quoteToken?.address || "").toLowerCase();
      const priceUsd = Number(p?.priceUsd);
      const priceNative = Number(p?.priceNative);
      if (baseAddr && Number.isFinite(priceUsd) && priceUsd > 0) {
        const prev = best.get(baseAddr);
        if (!prev || liq > prev.liq) best.set(baseAddr, { price: priceUsd, liq });
      }
      if (quoteAddr && Number.isFinite(priceUsd) && priceUsd > 0 && Number.isFinite(priceNative) && priceNative > 0) {
        const qPrice = priceUsd / priceNative;
        const prev = best.get(quoteAddr);
        if (!prev || liq > prev.liq) best.set(quoteAddr, { price: qPrice, liq });
      }
    }
    for (const [addr, info] of best) {
      if (!prices.has(addr)) prices.set(addr, info.price);
    }
  };

  const chunks = [];
  const lookupList = [...lookupSet];
  for (let i = 0; i < lookupList.length; i += 8) {
    chunks.push(lookupList.slice(i, i + 8));
  }

  const jobs = chunks.map(async (chunk) => {
    const data = await fetchJson(`${DEXSCREENER_TOKENS}/${chunk.join(",")}`, { timeout: TIMEOUTS.dexscreener });
    recordPairs(Array.isArray(data?.pairs) ? data.pairs : []);
  });

  if (needNative && wrappedLow) {
    const cachedNat = nativePriceCache.get(chain.slug);
    if (cachedNat != null) {
      prices.set(wrappedLow, cachedNat);
      prices.set(ZERO_ADDRESS, cachedNat);
    } else {
      jobs.push((async () => {
        const data = await fetchJson(`${DEXSCREENER_TOKENS}/${wrappedLow}`, { timeout: TIMEOUTS.dexscreener });
        const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
        /** @type {number | null} */
        let bestPrice = null;
        let bestLiq = -1;
        for (const p of pairs) {
          if (normalizeChainSlug(p?.chainId) !== chain.slug) continue;
          const liq = Number(p?.liquidity?.usd) || 0;
          const base = String(p?.baseToken?.address || "").toLowerCase();
          const quote = String(p?.quoteToken?.address || "").toLowerCase();
          const usd = Number(p?.priceUsd);
          const nat = Number(p?.priceNative);
          if (base === wrappedLow && Number.isFinite(usd) && usd > 0 && liq > bestLiq) {
            bestPrice = usd;
            bestLiq = liq;
          } else if (quote === wrappedLow && Number.isFinite(usd) && usd > 0 && Number.isFinite(nat) && nat > 0 && liq > bestLiq) {
            bestPrice = usd / nat;
            bestLiq = liq;
          }
        }
        if (bestPrice != null) {
          nativePriceCache.set(chain.slug, bestPrice);
          prices.set(wrappedLow, bestPrice);
          prices.set(ZERO_ADDRESS, bestPrice);
        }
      })());
    }
  }

  await Promise.all(jobs);

  if (wrappedLow && !prices.has(ZERO_ADDRESS)) {
    const wPrice = prices.get(wrappedLow);
    if (wPrice != null) prices.set(ZERO_ADDRESS, wPrice);
  }
  return prices;
}

function orderBaseQuote(chainSlug, addr0, addr1) {
  const rank = (addr) => {
    if (isStableUsdAddress(chainSlug, addr)) return 2;
    if (isTrustedQuoteAddress(chainSlug, addr)) return 1;
    return 0;
  };
  if (rank(addr0) > rank(addr1)) {
    return { baseIs0: false, baseAddr: addr1, quoteAddr: addr0 };
  }
  return { baseIs0: true, baseAddr: addr0, quoteAddr: addr1 };
}

function buildChartBars(rungs, currentTick, baseIs0) {
  if (!rungs.length) return [];
  const sorted = [...rungs].sort((a, b) => (
    baseIs0
      ? (a.tickLower - b.tickLower || a.tickUpper - b.tickUpper)
      : (b.tickUpper - a.tickUpper || b.tickLower - a.tickLower)
  ));
  const rawBars = sorted.map((r) => {
    const baseUsd = baseIs0 ? r.usd0 : r.usd1;
    const quoteUsd = baseIs0 ? r.usd1 : r.usd0;
    const total = baseUsd + quoteUsd;
    const weight = total > 0 ? total : Number(r.liquidity);
    let side = "mixed";
    let quoteShare = 50;
    if (currentTick != null) {
      const below = r.tickUpper <= currentTick;
      const above = r.tickLower >= currentTick;
      if (below) {
        side = baseIs0 ? "quote" : "base";
        quoteShare = baseIs0 ? 100 : 0;
      } else if (above) {
        side = baseIs0 ? "base" : "quote";
        quoteShare = baseIs0 ? 0 : 100;
      } else if (total > 0) {
        quoteShare = Math.round((quoteUsd / total) * 100);
      }
    }
    return { weight: Number.isFinite(weight) && weight > 0 ? weight : 1, side, quoteShare };
  });

  let buckets = rawBars;
  if (rawBars.length > MAX_CHART_BARS) {
    buckets = [];
    const step = rawBars.length / MAX_CHART_BARS;
    for (let i = 0; i < MAX_CHART_BARS; i++) {
      const slice = rawBars.slice(Math.floor(i * step), Math.max(Math.floor((i + 1) * step), Math.floor(i * step) + 1));
      const w = slice.reduce((s, b) => s + b.weight, 0);
      const qNum = slice.reduce((s, b) => s + b.weight * (b.quoteShare / 100), 0);
      const quoteShare = w > 0 ? Math.round((qNum / w) * 100) : 50;
      const side = quoteShare >= 95 ? "quote" : quoteShare <= 5 ? "base" : "mixed";
      buckets.push({ weight: w, side, quoteShare });
    }
  }

  const peak = Math.max(...buckets.map((b) => b.weight), 1e-12);
  return buckets.map((b) => ({
    h: Math.max(12, Math.round((b.weight / peak) * 100)),
    side: b.side,
    quoteShare: b.quoteShare,
  }));
}

/**
 * Classifies an open multi-rung Delta Ladder's live liquidity distribution as
 * "Spot", "Curve", or "Bid-Ask" (null for 1-2 rungs) directly from on-chain rung weights.
 * @param {Array<{ tickLower: number, tickUpper: number, liquidity?: bigint, usd0?: number, usd1?: number }>} rungs
 * @param {number | null} currentTick
 * @returns {"Spot" | "Curve" | "Bid-Ask" | null}
 */
export function classifyLadderShape(rungs, currentTick) {
  if (!Array.isArray(rungs) || rungs.length < 3) return null;
  const sorted = [...rungs].sort((a, b) => a.tickLower - b.tickLower || a.tickUpper - b.tickUpper);
  const minTick = sorted[0].tickLower;
  const maxTick = sorted[sorted.length - 1].tickUpper;
  const anchor = currentTick != null && Number.isFinite(currentTick)
    ? currentTick
    : (minTick + maxTick) / 2;

  const pts = sorted.map((r) => {
    const mid = (r.tickLower + r.tickUpper) / 2;
    const usd = (r.usd0 || 0) + (r.usd1 || 0);
    const w = usd > 0 ? usd : Number(r.liquidity || 0n);
    return { d: Math.abs(mid - anchor), v: Number.isFinite(w) && w > 0 ? w : 0 };
  }).filter((p) => p.v > 0);

  if (pts.length < 3) return null;
  pts.sort((a, b) => a.d - b.d);
  const k = Math.max(1, Math.floor(pts.length / 3));
  const avg = (list) => list.reduce((s, p) => s + p.v, 0) / list.length;
  const near = avg(pts.slice(0, k));
  const far = avg(pts.slice(-k));
  if (near <= 0 && far <= 0) return null;
  if (near <= 0) return "Bid-Ask";
  if (far <= 0) return "Curve";
  const ratio = far / near;
  if (ratio >= SHAPE_RATIO) return "Bid-Ask";
  if (ratio <= 1 / SHAPE_RATIO) return "Curve";
  return "Spot";
}

function safeTokenDecimals(rawBig, decimals) {
  const n = Number(rawBig || 0n) / Math.pow(10, decimals);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function scanChainPositions(chain, wallet) {
  const [directV3, managedAndV4] = await Promise.all([
    scanDirectV3(chain, wallet),
    scanManagedAndV4(chain, wallet),
  ]);

  const allRungs = [...directV3, ...managedAndV4.rungs];
  const closedEvents = managedAndV4.closedEvents || [];
  const v4PoolIdByTokenId = managedAndV4.v4PoolIdByTokenId || new Map();
  const openBlockByTokenId = managedAndV4.openBlockByTokenId || new Map();

  if (!allRungs.length && !closedEvents.length) {
    return { positions: [], recentClosed: [], nativeUsd: null, partialLogs: managedAndV4.partialLogs, logWindow: managedAndV4.logWindow };
  }

  /** @type {Map<string, { version: "v3"|"v4", token0: string, token1: string, fee: number, poolId: string | null }>} */
  const knownTokenIdMeta = new Map();
  for (const r of allRungs) {
    knownTokenIdMeta.set(`${r.version}:${r.id}`, {
      version: r.version === "v4" ? "v4" : "v3",
      token0: r.token0,
      token1: r.token1,
      fee: r.fee,
      poolId: r.poolId || null,
    });
  }

  const missingClosedV3 = [];
  const missingClosedV4 = [];
  const seenMissing = new Set();
  for (const ev of closedEvents) {
    const k = `${ev.version}:${ev.tokenId}`;
    if (knownTokenIdMeta.has(k) || seenMissing.has(k)) continue;
    seenMissing.add(k);
    if (ev.version === "v3") missingClosedV3.push(ev.tokenId);
    else missingClosedV4.push(ev.tokenId);
  }

  const closedLookupCalls = [];
  const closedLookupKeys = [];
  if (chain.contracts?.v3Positions) {
    for (const id of missingClosedV3) {
      closedLookupKeys.push({ version: "v3", id });
      closedLookupCalls.push({
        target: chain.contracts.v3Positions,
        allowFailure: true,
        callData: encodeUint256Arg(SELECTORS.V3_POSITIONS, id),
      });
    }
  }
  if (chain.contracts?.v4Posm) {
    for (const id of missingClosedV4) {
      closedLookupKeys.push({ version: "v4", id });
      closedLookupCalls.push({
        target: chain.contracts.v4Posm,
        allowFailure: true,
        callData: encodeUint256Arg(SELECTORS.V4_GET_POOL_AND_POS_INFO, id),
      });
    }
  }
  if (closedLookupCalls.length) {
    const res = await multicallChunked(chain.slug, closedLookupCalls);
    for (let i = 0; i < closedLookupKeys.length; i++) {
      if (!res[i]?.success) continue;
      const item = closedLookupKeys[i];
      if (item.version === "v3") {
        const p = decodeV3Position(res[i].returnData);
        if (p && p.token0 !== ZERO_ADDRESS) {
          knownTokenIdMeta.set(`v3:${item.id}`, { version: "v3", token0: p.token0, token1: p.token1, fee: p.fee, poolId: null });
        }
      } else {
        const info = decodeV4PoolAndPositionInfo(res[i].returnData);
        if (info && info.currency1 !== ZERO_ADDRESS) {
          knownTokenIdMeta.set(`v4:${item.id}`, { version: "v4", token0: info.currency0, token1: info.currency1, fee: info.fee, poolId: info.poolId });
        }
      }
    }
  }

  // A burned V4 position is gone from PosM, so the lookup above returns zeros and the close used to
  // be dropped entirely — losing every closed ladder on wallets that fully exited. The pool id the
  // LadderManager logged at open time still identifies the pool, and its Initialize log still holds
  // the PoolKey, so resolve the pair from there instead.
  const stillMissingV4 = missingClosedV4.filter((id) => !knownTokenIdMeta.has(`v4:${id}`));
  if (stillMissingV4.length) {
    /** @type {Map<string, string[]>} */
    const tokenIdsByPool = new Map();
    for (const id of stillMissingV4) {
      const poolId = v4PoolIdByTokenId.get(id);
      if (!poolId) continue;
      const list = tokenIdsByPool.get(poolId);
      if (list) list.push(id);
      else tokenIdsByPool.set(poolId, [id]);
    }
    if (tokenIdsByPool.size) {
      const keys = await v4PoolKeys(chain.slug, tokenIdsByPool.keys());
      for (const [poolId, ids] of tokenIdsByPool) {
        const key = keys.get(poolId);
        if (!key) continue;
        for (const id of ids) {
          knownTokenIdMeta.set(`v4:${id}`, {
            version: "v4",
            token0: key.currency0,
            token1: key.currency1,
            // A dynamic-fee pool has no fixed LP fee; leave it unknown rather than showing 0%.
            fee: key.dynamicFee ? NaN : key.fee,
            poolId: key.poolId,
          });
        }
      }
    }
  }

  /** @type {Map<string, { token0: string, token1: string, fee: number, addr?: string }>} */
  const v3Pools = new Map();
  /** @type {Set<string>} */
  const v4PoolIds = new Set();
  /** @type {Set<string>} */
  const tokenAddrs = new Set();
  if (chain.hasNativeQuote && chain.wrappedNative) {
    tokenAddrs.add(chain.wrappedNative.toLowerCase());
  }

  const registerPoolTokens = (meta) => {
    tokenAddrs.add(meta.token0);
    tokenAddrs.add(meta.token1);
    if (meta.version === "v3") {
      const k = `${meta.token0}:${meta.token1}:${meta.fee}`;
      if (!v3Pools.has(k)) {
        const cached = v3PoolAddrCache.get(`${chain.slug}:${k}`);
        v3Pools.set(k, { token0: meta.token0, token1: meta.token1, fee: meta.fee, addr: cached || undefined });
      }
    } else if (meta.poolId) {
      v4PoolIds.add(meta.poolId.toLowerCase());
    }
  };

  for (const r of allRungs) registerPoolTokens(r);
  for (const meta of knownTokenIdMeta.values()) registerPoolTokens(meta);

  const missingV3Pools = [...v3Pools.entries()].filter(([, v]) => !v.addr);
  if (missingV3Pools.length && chain.contracts?.v3Factory) {
    const calls = missingV3Pools.map(([, v]) => ({
      target: chain.contracts.v3Factory,
      allowFailure: true,
      callData: encodeGetPool(v.token0, v.token1, v.fee),
    }));
    const res = await multicallChunked(chain.slug, calls);
    for (let i = 0; i < missingV3Pools.length; i++) {
      const addr = res[i]?.success ? decodeAddress(res[i].returnData) : null;
      if (addr && addr !== ZERO_ADDRESS) {
        missingV3Pools[i][1].addr = addr;
        v3PoolAddrCache.set(`${chain.slug}:${missingV3Pools[i][0]}`, addr);
      }
    }
  }

  const slotCalls = [];
  const slotKeys = [];
  for (const [k, v] of v3Pools) {
    if (!v.addr) continue;
    slotKeys.push({ kind: "v3", key: k, poolAddr: v.addr, idx: slotCalls.length });
    slotCalls.push({ target: v.addr, allowFailure: true, callData: SELECTORS.V3_SLOT0 });
    slotCalls.push({ target: v.addr, allowFailure: true, callData: SELECTORS.V3_FEE_GROWTH_GLOBAL_0 });
    slotCalls.push({ target: v.addr, allowFailure: true, callData: SELECTORS.V3_FEE_GROWTH_GLOBAL_1 });
  }
  for (const pid of v4PoolIds) {
    if (!chain.contracts?.v4StateView) continue;
    slotKeys.push({ kind: "v4", key: pid, poolAddr: pid, idx: slotCalls.length });
    slotCalls.push({ target: chain.contracts.v4StateView, allowFailure: true, callData: encodeV4GetSlot0(pid) });
  }

  const feeCalls = [];
  /** @type {Map<string, number>} */
  const v3TickIdx = new Map();
  /** @type {Map<string, number>} */
  const v4FgIdx = new Map();
  /** @type {Map<string, number>} */
  const v4PosInfoIdx = new Map();

  for (const r of allRungs) {
    if (r.liquidity <= 0n) continue;
    if (r.version === "v3") {
      const poolAddr = v3Pools.get(`${r.token0}:${r.token1}:${r.fee}`)?.addr;
      if (!poolAddr) continue;
      for (const tick of [r.tickLower, r.tickUpper]) {
        const tk = `${poolAddr}:${tick}`;
        if (!v3TickIdx.has(tk)) {
          v3TickIdx.set(tk, feeCalls.length);
          feeCalls.push({ target: poolAddr, allowFailure: true, callData: encodeV3Ticks(tick) });
        }
      }
    } else if (r.poolId && chain.contracts?.v4StateView && chain.contracts?.v4Posm) {
      const pid = r.poolId.toLowerCase();
      const fgKey = `${pid}:${r.tickLower}:${r.tickUpper}`;
      if (!v4FgIdx.has(fgKey)) {
        v4FgIdx.set(fgKey, feeCalls.length);
        feeCalls.push({
          target: chain.contracts.v4StateView,
          allowFailure: true,
          callData: encodeV4GetFeeGrowthInside(pid, r.tickLower, r.tickUpper),
        });
      }
      const piKey = `${r.id}`;
      if (!v4PosInfoIdx.has(piKey)) {
        v4PosInfoIdx.set(piKey, feeCalls.length);
        feeCalls.push({
          target: chain.contracts.v4StateView,
          allowFailure: true,
          callData: encodeV4GetPositionInfo(pid, chain.contracts.v4Posm, r.tickLower, r.tickUpper, r.id),
        });
      }
    }
  }

  const [slotRes, feeRes, tokenMeta, tokenPrices] = await Promise.all([
    multicallChunked(chain.slug, slotCalls),
    multicallChunked(chain.slug, feeCalls),
    resolveTokenMeta(chain, tokenAddrs),
    resolveTokenUsdPrices(chain, tokenAddrs),
  ]);

  /** @type {Map<string, { sqrtPriceX96: string, tick: number, lpFeePpm?: number | null, fgGlobal0?: bigint | null, fgGlobal1?: bigint | null }>} */
  const poolStates = new Map();
  for (const sk of slotKeys) {
    const r0 = slotRes[sk.idx];
    if (!r0?.success) continue;
    if (sk.kind === "v3") {
      const s0 = decodeV3Slot0(r0.returnData);
      const fg0 = slotRes[sk.idx + 1]?.success ? decodeUint256(slotRes[sk.idx + 1].returnData) : null;
      const fg1 = slotRes[sk.idx + 2]?.success ? decodeUint256(slotRes[sk.idx + 2].returnData) : null;
      if (s0) poolStates.set(`v3:${sk.key}`, { ...s0, fgGlobal0: fg0, fgGlobal1: fg1 });
    } else {
      const s0 = decodeV4Slot0(r0.returnData);
      if (s0 && s0.tick != null) poolStates.set(`v4:${sk.key}`, { sqrtPriceX96: s0.sqrtPriceX96, tick: s0.tick, lpFeePpm: s0.lpFeePpm });
    }
  }

  // DexScreener is the only USD source, and it does not price every token a position holds — which
  // left whole positions reporting no value at all. The pool's own sqrtPriceX96 is already in hand,
  // so when one side of a pool has a price, the other side's price follows from the pool itself.
  const priceFromPools = () => {
    /** @type {Array<{ t0: string, t1: string, stateKey: string }>} */
    const pools = [];
    const seen = new Set();
    const addPool = (meta) => {
      const isV3 = meta.version !== "v4";
      const stateKey = isV3
        ? `v3:${meta.token0}:${meta.token1}:${meta.fee}`
        : `v4:${String(meta.poolId || "").toLowerCase()}`;
      if (seen.has(stateKey)) return;
      seen.add(stateKey);
      pools.push({ t0: meta.token0, t1: meta.token1, stateKey });
    };
    for (const r of allRungs) addPool(r);
    for (const meta of knownTokenIdMeta.values()) addPool(meta);

    // Two passes, so a token priced via one pool can price a third token through another.
    for (let pass = 0; pass < 2; pass++) {
      for (const { t0, t1, stateKey } of pools) {
        const st = poolStates.get(stateKey);
        if (!st?.sqrtPriceX96) continue;
        const has0 = tokenPrices.has(t0);
        const has1 = tokenPrices.has(t1);
        if (has0 === has1) continue;
        const d0 = (tokenMeta.get(t0) || {}).decimals ?? 18;
        const d1 = (tokenMeta.get(t1) || {}).decimals ?? 18;
        const price0In1 = priceFromSqrtPriceX96(st.sqrtPriceX96, d0, d1);
        if (price0In1 == null || !Number.isFinite(price0In1) || price0In1 <= 0) continue;
        if (has1) {
          const derived = price0In1 * (tokenPrices.get(t1) || 0);
          if (Number.isFinite(derived) && derived > 0) tokenPrices.set(t0, derived);
        } else {
          const derived = (tokenPrices.get(t0) || 0) / price0In1;
          if (Number.isFinite(derived) && derived > 0) tokenPrices.set(t1, derived);
        }
      }
    }
  };
  priceFromPools();

  const nativeUsd = chain.hasNativeQuote
    ? (tokenPrices.get(ZERO_ADDRESS) ?? (chain.wrappedNative ? tokenPrices.get(chain.wrappedNative.toLowerCase()) ?? null : null))
    : 1.0;

  /** @type {Map<string, any>} */
  const groups = new Map();

  for (const r of allRungs) {
    const v3Key = `${r.token0}:${r.token1}:${r.fee}`;
    const poolAddr = r.version === "v3" ? (v3Pools.get(v3Key)?.addr || "") : (r.poolId || "");
    const stateKey = r.version === "v3" ? `v3:${v3Key}` : `v4:${String(r.poolId || "").toLowerCase()}`;
    const st = poolStates.get(stateKey) || null;
    const m0 = tokenMeta.get(r.token0) || { symbol: "TOKEN0", decimals: 18 };
    const m1 = tokenMeta.get(r.token1) || { symbol: "TOKEN1", decimals: 18 };
    const p0 = tokenPrices.get(r.token0) ?? null;
    const p1 = tokenPrices.get(r.token1) ?? null;

    let amount0 = 0;
    let amount1 = 0;
    if (st && r.liquidity > 0n) {
      const amts = amountsForLiquidity(r.liquidity, st.sqrtPriceX96, r.tickLower, r.tickUpper, m0.decimals, m1.decimals);
      amount0 = amts.amount0;
      amount1 = amts.amount1;
    }

    let rawFee0 = r.tokensOwed0 || 0n;
    let rawFee1 = r.tokensOwed1 || 0n;
    if (r.liquidity > 0n && st) {
      if (r.version === "v3" && poolAddr && st.fgGlobal0 != null && st.fgGlobal1 != null && r.feeGrowthInside0LastX128 != null && r.feeGrowthInside1LastX128 != null) {
        const lowIdx = v3TickIdx.get(`${poolAddr}:${r.tickLower}`);
        const upIdx = v3TickIdx.get(`${poolAddr}:${r.tickUpper}`);
        const lowTick = lowIdx != null && feeRes[lowIdx]?.success ? decodeV3TickFeeGrowth(feeRes[lowIdx].returnData) : null;
        const upTick = upIdx != null && feeRes[upIdx]?.success ? decodeV3TickFeeGrowth(feeRes[upIdx].returnData) : null;
        if (lowTick && upTick) {
          const fgIn0 = computeV3FeeGrowthInside(st.tick, r.tickLower, r.tickUpper, st.fgGlobal0, lowTick.feeGrowthOutside0X128, upTick.feeGrowthOutside0X128);
          const fgIn1 = computeV3FeeGrowthInside(st.tick, r.tickLower, r.tickUpper, st.fgGlobal1, lowTick.feeGrowthOutside1X128, upTick.feeGrowthOutside1X128);
          rawFee0 += unclaimedFeesFromGrowth(r.liquidity, fgIn0, r.feeGrowthInside0LastX128);
          rawFee1 += unclaimedFeesFromGrowth(r.liquidity, fgIn1, r.feeGrowthInside1LastX128);
        }
      } else if (r.version === "v4" && r.poolId) {
        const pid = r.poolId.toLowerCase();
        const fgIdx = v4FgIdx.get(`${pid}:${r.tickLower}:${r.tickUpper}`);
        const piIdx = v4PosInfoIdx.get(`${r.id}`);
        const fg = fgIdx != null && feeRes[fgIdx]?.success ? decodeTwoUint256(feeRes[fgIdx].returnData) : null;
        const pi = piIdx != null && feeRes[piIdx]?.success ? decodeV4StatePositionInfo(feeRes[piIdx].returnData) : null;
        if (fg && pi) {
          rawFee0 += unclaimedFeesFromGrowth(r.liquidity, fg.a, pi.feeGrowthInside0LastX128);
          rawFee1 += unclaimedFeesFromGrowth(r.liquidity, fg.b, pi.feeGrowthInside1LastX128);
        }
      }
    }

    const feeAmt0 = safeTokenDecimals(rawFee0, m0.decimals);
    const feeAmt1 = safeTokenDecimals(rawFee1, m1.decimals);
    const principalUsd0 = p0 != null ? amount0 * p0 : 0;
    const principalUsd1 = p1 != null ? amount1 * p1 : 0;
    const feeUsd0 = p0 != null ? feeAmt0 * p0 : 0;
    const feeUsd1 = p1 != null ? feeAmt1 * p1 : 0;
    const total0 = amount0 + feeAmt0;
    const total1 = amount1 + feeAmt1;
    const usd0 = principalUsd0 + feeUsd0;
    const usd1 = principalUsd1 + feeUsd1;
    const rungUsd = (p0 != null || p1 != null) ? (usd0 + usd1) : null;
    const rungFeeUsd = (p0 != null || p1 != null) ? (feeUsd0 + feeUsd1) : null;
    const inRange = st != null && r.liquidity > 0n && st.tick >= r.tickLower && st.tick < r.tickUpper;

    const groupKey = `${chain.slug}:${r.version}:${poolAddr || v3Key}:${r.source}`;
    let g = groups.get(groupKey);
    if (!g) {
      const { baseIs0, baseAddr, quoteAddr } = orderBaseQuote(chain.slug, r.token0, r.token1);
      const baseMeta = baseIs0 ? m0 : m1;
      const quoteMeta = baseIs0 ? m1 : m0;
      const feePpm = r.version === "v4" && st?.lpFeePpm != null ? st.lpFeePpm : (r.fee <= 1_000_000 ? r.fee : null);
      const feeTierPct = feePpm != null ? Number((feePpm / 10000).toFixed(4)) : null;
      const deltaTargetToken = baseAddr === ZERO_ADDRESS ? (chain.wrappedNative || quoteAddr) : baseAddr;
      const poolType = r.version === "v4" ? "Uniswap V4" : "Uniswap V3";
      g = {
        id: groupKey,
        chain: chain.slug,
        version: r.version,
        type: poolType,
        source: r.source,
        poolAddress: poolAddr || null,
        pairName: `${baseMeta.symbol} / ${quoteMeta.symbol}`,
        baseAddr,
        quoteAddr,
        baseSymbol: baseMeta.symbol,
        quoteSymbol: quoteMeta.symbol,
        baseIs0,
        feeTierPct,
        currentTick: st?.tick ?? null,
        minTick: r.tickLower,
        maxTick: r.tickUpper,
        amount0: 0,
        amount1: 0,
        feeAmt0: 0,
        feeAmt1: 0,
        valueUsd: 0,
        unclaimedUsd: 0,
        hasUsdPrice: false,
        inRange: false,
        rungCount: 0,
        openBlock: null,
        deltaUrl: deltaPoolUrl(chain.slug, deltaTargetToken, poolAddr, poolType),
        _rungs: [],
      };
      groups.set(groupKey, g);
    }

    g.minTick = Math.min(g.minTick, r.tickLower);
    g.maxTick = Math.max(g.maxTick, r.tickUpper);
    g.amount0 += total0;
    g.amount1 += total1;
    g.feeAmt0 += feeAmt0;
    g.feeAmt1 += feeAmt1;
    if (rungUsd != null) {
      g.valueUsd += rungUsd;
      g.unclaimedUsd += rungFeeUsd || 0;
      g.hasUsdPrice = true;
    }
    if (inRange) g.inRange = true;
    g.rungCount += 1;
    const rungOpenBlock = openBlockByTokenId.get(`${r.version}:${r.id}`);
    if (rungOpenBlock && (g.openBlock == null || rungOpenBlock < g.openBlock)) g.openBlock = rungOpenBlock;
    g._rungs.push({
      id: r.id,
      tickLower: r.tickLower,
      tickUpper: r.tickUpper,
      liquidity: r.liquidity,
      usd0: principalUsd0,
      usd1: principalUsd1,
    });
  }

  // Date the positions: every row carries the block it opened or closed at, so one batched
  // eth_getBlockByNumber per distinct block turns "Recent log" into a real "closed 3h ago".
  const neededBlocks = new Set();
  for (const g of groups.values()) if (g.openBlock) neededBlocks.add(g.openBlock);
  for (const ev of closedEvents) {
    if (ev.blockNumber) neededBlocks.add(ev.blockNumber);
    const ob = openBlockByTokenId.get(`${ev.version}:${ev.tokenId}`);
    if (ob) neededBlocks.add(ob);
  }
  const blockTs = neededBlocks.size
    ? await blockTimestamps(chain.slug, neededBlocks, chain.logsConfig)
    : new Map();
  const tsOf = (block) => (block ? (blockTs.get(block) ?? null) : null);

  const positions = [...groups.values()].map((g) => {
    const baseAmount = g.baseIs0 ? g.amount0 : g.amount1;
    const quoteAmount = g.baseIs0 ? g.amount1 : g.amount0;
    const unclaimedBase = g.baseIs0 ? g.feeAmt0 : g.feeAmt1;
    const unclaimedQuote = g.baseIs0 ? g.feeAmt1 : g.feeAmt0;

    /** @type {number | null} */
    let downPct = null;
    /** @type {number | null} */
    let upPct = null;
    /** @type {number | null} */
    let nowPct = null;
    if (g.currentTick != null && g.maxTick > g.minTick) {
      const sign = g.baseIs0 ? 1 : -1;
      const dLow = sign * (g.minTick - g.currentTick);
      const dHigh = sign * (g.maxTick - g.currentTick);
      const lowTickDiff = Math.min(dLow, dHigh);
      const highTickDiff = Math.max(dLow, dHigh);
      downPct = Math.max(-99.99, Math.min(9999, (Math.pow(1.0001, lowTickDiff) - 1) * 100));
      upPct = Math.max(-99.99, Math.min(9999, (Math.pow(1.0001, highTickDiff) - 1) * 100));
      const frac = g.baseIs0
        ? (g.currentTick - g.minTick) / (g.maxTick - g.minTick)
        : (g.maxTick - g.currentTick) / (g.maxTick - g.minTick);
      nowPct = Math.max(0, Math.min(100, Math.round(frac * 100)));
    }

    const bars = g._rungs.length > 1 ? buildChartBars(g._rungs, g.currentTick, g.baseIs0) : [];
    const shape = g._rungs.length >= 3 ? classifyLadderShape(g._rungs, g.currentTick) : null;
    const { _rungs, amount0, amount1, feeAmt0, feeAmt1, baseIs0, openBlock, ...clean } = g;
    return normalizeEvmPosition({
      ...clean,
      openedAt: tsOf(openBlock),
      valueUsd: g.hasUsdPrice ? g.valueUsd : null,
      unclaimedUsd: g.hasUsdPrice ? g.unclaimedUsd : null,
      baseAmount,
      quoteAmount,
      unclaimedBase,
      unclaimedQuote,
      shape,
      downPct: downPct != null && Number.isFinite(downPct) ? Math.round(downPct * 10) / 10 : null,
      upPct: upPct != null && Number.isFinite(upPct) ? Math.round(upPct * 10) / 10 : null,
      nowPct,
      bars,
    }, { status: "open", nativePrice: nativeUsd });
  });

  /** @type {Map<string, any>} */
  const closedGroups = new Map();
  for (const ev of closedEvents) {
    const meta = knownTokenIdMeta.get(`${ev.version}:${ev.tokenId}`);
    if (!meta) continue;
    const v3Key = `${meta.token0}:${meta.token1}:${meta.fee}`;
    const poolAddr = meta.version === "v3" ? (v3Pools.get(v3Key)?.addr || "") : (meta.poolId || "");
    const m0 = tokenMeta.get(meta.token0) || { symbol: "TOKEN0", decimals: 18 };
    const m1 = tokenMeta.get(meta.token1) || { symbol: "TOKEN1", decimals: 18 };
    const p0 = tokenPrices.get(meta.token0) ?? null;
    const p1 = tokenPrices.get(meta.token1) ?? null;

    const a0 = safeTokenDecimals(ev.amount0, m0.decimals);
    const a1 = safeTokenDecimals(ev.amount1, m1.decimals);
    const f0 = safeTokenDecimals(ev.fee0, m0.decimals);
    const f1 = safeTokenDecimals(ev.fee1, m1.decimals);
    if (a0 <= 0 && a1 <= 0 && f0 <= 0 && f1 <= 0) continue;

    const cKey = `${chain.slug}:${meta.version}:${poolAddr || v3Key}:${ev.txHash || ev.blockNumber}`;
    let cg = closedGroups.get(cKey);
    if (!cg) {
      const { baseIs0, baseAddr, quoteAddr } = orderBaseQuote(chain.slug, meta.token0, meta.token1);
      const baseMeta = baseIs0 ? m0 : m1;
      const quoteMeta = baseIs0 ? m1 : m0;
      const deltaTargetToken = baseAddr === ZERO_ADDRESS ? (chain.wrappedNative || quoteAddr) : baseAddr;
      const poolType = meta.version === "v4" ? "Uniswap V4" : "Uniswap V3";
      const feeTierPct = meta.fee <= 1_000_000 ? Number((meta.fee / 10000).toFixed(4)) : null;
      cg = {
        id: cKey,
        chain: chain.slug,
        version: meta.version,
        type: poolType,
        source: "ladder",
        eventKind: ev.kind,
        poolAddress: poolAddr || null,
        pairName: `${baseMeta.symbol} / ${quoteMeta.symbol}`,
        baseAddr,
        quoteAddr,
        baseSymbol: baseMeta.symbol,
        quoteSymbol: quoteMeta.symbol,
        baseIs0,
        feeTierPct,
        txHash: ev.txHash || null,
        blockNumber: ev.blockNumber || 0,
        amount0: 0,
        amount1: 0,
        fee0: 0,
        fee1: 0,
        withdrawnUsd: 0,
        feesUsd: 0,
        hasUsdPrice: false,
        _tokenIds: new Set(),
        _openBlock: null,
        deltaUrl: deltaPoolUrl(chain.slug, deltaTargetToken, poolAddr, poolType),
      };
      closedGroups.set(cKey, cg);
    }
    if (ev.kind === "closed") cg.eventKind = "closed";
    else if (ev.kind === "decreased" && cg.eventKind === "fees") cg.eventKind = "decreased";
    cg.amount0 += a0;
    cg.amount1 += a1;
    cg.fee0 += f0;
    cg.fee1 += f1;
    cg._tokenIds.add(ev.tokenId);
    const evOpenBlock = openBlockByTokenId.get(`${ev.version}:${ev.tokenId}`);
    if (evOpenBlock && (cg._openBlock == null || evOpenBlock < cg._openBlock)) cg._openBlock = evOpenBlock;
    if (p0 != null || p1 != null) {
      cg.withdrawnUsd += (p0 != null ? a0 * p0 : 0) + (p1 != null ? a1 * p1 : 0);
      cg.feesUsd += (p0 != null ? f0 * p0 : 0) + (p1 != null ? f1 * p1 : 0);
      cg.hasUsdPrice = true;
    }
  }

  const recentClosed = [...closedGroups.values()].map((cg) => {
    const baseAmount = cg.baseIs0 ? cg.amount0 : cg.amount1;
    const quoteAmount = cg.baseIs0 ? cg.amount1 : cg.amount0;
    const feeBase = cg.baseIs0 ? cg.fee0 : cg.fee1;
    const feeQuote = cg.baseIs0 ? cg.fee1 : cg.fee0;
    const totalUsd = cg.hasUsdPrice ? (cg.withdrawnUsd + cg.feesUsd) : null;
    const closedAt = tsOf(cg.blockNumber);
    const openedAt = tsOf(cg._openBlock);
    const { amount0, amount1, fee0, fee1, baseIs0, _tokenIds, _openBlock, ...clean } = cg;
    return normalizeEvmPosition({
      ...clean,
      rungCount: _tokenIds.size,
      openedAt,
      closedAt,
      holdSec: openedAt != null && closedAt != null && closedAt >= openedAt ? closedAt - openedAt : null,
      baseAmount,
      quoteAmount,
      feeBase,
      feeQuote,
      withdrawnUsd: cg.hasUsdPrice ? cg.withdrawnUsd : null,
      feesUsd: cg.hasUsdPrice ? cg.feesUsd : null,
      valueUsd: totalUsd,
    }, { status: "closed", nativePrice: nativeUsd });
  });

  return { positions, recentClosed, nativeUsd, partialLogs: managedAndV4.partialLogs, logWindow: managedAndV4.logWindow };
}

/**
 * Scans currently open Uniswap V3, Uniswap V4, and Delta LadderManager positions
 * (plus live unclaimed fees, ladder strategy shapes, and recent closed ladder events)
 * for `wallet` on one enabled EVM chain or across all enabled EVM chains ("all").
 * @param {string} wallet
 * @param {{ chain?: string, refresh?: boolean, enabledChains?: Record<string, boolean> | null }} [opts]
 */
export async function walletOpenPositions(wallet, { chain = "all", refresh = false, enabledChains = null } = {}) {
  if (!isEvmAddress(wallet) || wallet.toLowerCase() === ZERO_ADDRESS) return null;
  const target = chain === "all" || !chain ? "all" : normalizeChainSlug(chain);
  if (!target || (target !== "all" && !isEvmChain(target))) return null;

  const slugs = target === "all"
    ? EVM_CHAIN_SLUGS.filter((slug) => isChainEnabled(slug, enabledChains))
    : (isChainEnabled(target, enabledChains) ? [target] : []);

  if (!slugs.length) {
    const coverage = evmCoverageNote(target, []);
    const summary = {
      totalUsd: null, totalUnclaimedUsd: null, positionCount: 0, rungCount: 0,
      inRangeCount: 0, outOfRangeCount: 0, closedCount: 0, closedWithdrawnUsd: null, closedFeesUsd: null,
    };
    return {
      wallet,
      chain: target,
      positions: [],
      recentClosed: [],
      chainNativePrices: {},
      summary,
      coverage,
      walletView: buildWalletView({ chain: target, address: wallet, positions: [], totals: summary, coverage }),
      chainsScanned: [],
      partialLogs: false,
      scannedAt: Date.now(),
    };
  }

  const key = `${target}:${slugs.join(",")}:${wallet.toLowerCase()}`;
  if (!refresh) {
    const cached = walletCache.get(key);
    if (cached) return cached;
  }

  const chainResults = await Promise.all(
    slugs.map((slug) => {
      const c = getChain(slug);
      return c
        ? scanChainPositions(c, wallet).catch(() => ({ positions: [], recentClosed: [], nativeUsd: null, partialLogs: true, logWindow: null }))
        : { positions: [], recentClosed: [], nativeUsd: null, partialLogs: false, logWindow: null };
    })
  );

  const positions = chainResults.flatMap((r) => r.positions);
  positions.sort((a, b) => {
    const va = a.valueUsd ?? -1;
    const vb = b.valueUsd ?? -1;
    if (vb !== va) return vb - va;
    if (a.inRange !== b.inRange) return a.inRange ? -1 : 1;
    return (b.rungCount || 0) - (a.rungCount || 0);
  });

  const recentClosed = chainResults.flatMap((r) => r.recentClosed || []);
  recentClosed.sort((a, b) => (b.blockNumber || 0) - (a.blockNumber || 0) || (b.valueUsd ?? -1) - (a.valueUsd ?? -1));

  /** @type {Record<string, number>} */
  const chainNativePrices = {};
  for (let i = 0; i < slugs.length; i++) {
    const np = chainResults[i]?.nativeUsd;
    if (np != null && Number.isFinite(np) && np > 0) chainNativePrices[slugs[i]] = np;
  }

  let totalUsd = 0;
  let totalUnclaimedUsd = 0;
  let hasUsd = false;
  let inRangeCount = 0;
  let rungCount = 0;
  for (const p of positions) {
    if (p.valueUsd != null) {
      totalUsd += p.valueUsd;
      totalUnclaimedUsd += p.unclaimedUsd || 0;
      hasUsd = true;
    }
    if (p.inRange) inRangeCount++;
    rungCount += p.rungCount || 1;
  }

  let closedWithdrawnUsd = 0;
  let closedFeesUsd = 0;
  let hasClosedUsd = false;
  for (const c of recentClosed) {
    if (c.valueUsd != null) {
      closedWithdrawnUsd += c.withdrawnUsd || 0;
      closedFeesUsd += c.feesUsd || 0;
      hasClosedUsd = true;
    }
  }

  const summary = {
    totalUsd: hasUsd ? totalUsd : null,
    totalUnclaimedUsd: hasUsd ? totalUnclaimedUsd : null,
    positionCount: positions.length,
    rungCount,
    inRangeCount,
    outOfRangeCount: positions.length - inRangeCount,
    closedCount: recentClosed.length,
    closedWithdrawnUsd: hasClosedUsd ? closedWithdrawnUsd : null,
    closedFeesUsd: hasClosedUsd ? closedFeesUsd : null,
  };
  /** @type {Record<string, { from: number, to: number, reachedStart: boolean } | null>} */
  const logWindows = {};
  for (let i = 0; i < slugs.length; i++) logWindows[slugs[i]] = chainResults[i]?.logWindow || null;
  const coverage = evmCoverageNote(target, slugs, logWindows);

  const payload = {
    wallet,
    chain: target,
    positions,
    recentClosed,
    chainNativePrices,
    summary,
    coverage,
    walletView: buildWalletView({
      chain: target,
      address: wallet,
      positions: [...positions, ...recentClosed],
      totals: summary,
      coverage,
    }),
    chainsScanned: slugs,
    partialLogs: chainResults.some((r) => r.partialLogs),
    scannedAt: Date.now(),
  };

  walletCache.set(key, payload);
  return payload;
}
