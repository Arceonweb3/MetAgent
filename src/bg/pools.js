/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: unified pool scan dispatcher
   Routes Solana addresses to src/bg/pools/meteora.js and EVM
   addresses / V4 PoolIds to src/bg/pools/delta.js.
   Every fresh final result across both venues is emitted to
   onFreshPools listeners (src/bg/alerts.js).
   ────────────────────────────────────────────────────────────── */

import { normalizeChainSlug } from "../shared/chains.js";
import { isSolanaAddressLike } from "../shared/pools.js";
import { datapiPool, getMeteoraPools, serveMeteoraPools } from "./pools/meteora.js";
import { discoverOnChainPools, fetchOnChainTokenSecurity, getDeltaPools, serveDeltaPools } from "./pools/delta.js";

export { datapiPool, discoverOnChainPools, fetchOnChainTokenSecurity };

// Payloads carry a strictly increasing sequence across both venues so content scripts drop stale updates
let lastSeq = 0;
const nextSeq = () => (lastSeq = Math.max(Date.now(), lastSeq + 1));

/** @type {Array<(data: any) => any>} */
const freshListeners = [];

export function onFreshPools(fn) {
  freshListeners.push(fn);
}

function emitFresh(data) {
  for (const fn of freshListeners) {
    Promise.resolve()
      .then(() => fn(data))
      .catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e?.message || e));
  }
}

function isSolanaTarget(addr, chain) {
  const slug = normalizeChainSlug(chain);
  if (slug) return slug === "solana";
  return isSolanaAddressLike(addr);
}

/**
 * Fetches pools for `addr` on `chain` (Solana/Meteora or EVM/Delta).
 * @param {string} addr
 * @param {{ chain?: string | null, addressKind?: string, enabledChains?: Record<string, boolean> | null }} [opts]
 */
export function getPools(addr, { chain = null, addressKind = "unknown", enabledChains = null } = {}) {
  if (isSolanaTarget(addr, chain)) {
    return getMeteoraPools(addr, { addressKind, nextSeq, emitFresh });
  }
  return getDeltaPools(addr, { chain, addressKind, enabledChains, nextSeq, emitFresh });
}

/**
 * Answers a widget's FETCH_POOLS request for Solana or EVM chains.
 * @param {string} addr
 * @param {{ chain?: string | null, addressKind?: string, fast?: boolean, tabId?: number | null, enabledChains?: Record<string, boolean> | null }} [opts]
 */
export function servePools(addr, { chain = null, addressKind = "unknown", fast = true, tabId = null, enabledChains = null } = {}) {
  if (isSolanaTarget(addr, chain)) {
    return serveMeteoraPools(addr, { addressKind, fast, tabId, nextSeq, emitFresh });
  }
  return serveDeltaPools(addr, { chain, addressKind, fast, tabId, enabledChains, nextSeq, emitFresh });
}
