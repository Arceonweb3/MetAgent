/* ──────────────────────────────────────────────────────────────
   MetAgent — Background wallet LP: the open pools seen last time
   A wallet's open positions take two hops: the list of its open DLMM
   pools, then each pool's positions. Which pools a wallet has open
   rarely changes, so the pools seen last time are asked for at once,
   alongside the list (streams.js). Their answers only fill the shared
   answer cache: positions still come from the pools the list names.
   Kept in storage.local (KEYS.walletOpenPools), so a service-worker
   stop doesn't lose them; at most MAX_WALLETS wallets, newest first.
   ────────────────────────────────────────────────────────────── */

import { KEYS, extApi } from "../../shared/protocol.js";
import { isPublicKey } from "../../shared/solana.js";

export const MAX_WALLETS = 20;
const MAX_POOLS = 50;

/** @type {Map<string, { at: number, pools: string[] }>} wallet → pools, oldest first */
const memory = new Map();
const area = () => extApi?.storage?.local || null;

/** A stored value as it may be used: valid addresses only, newest MAX_WALLETS wallets */
export function sanitizeOpenPools(raw) {
  /** @type {Array<[string, { at: number, pools: string[] }]>} */
  const rows = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return rows;
  for (const [wallet, v] of Object.entries(raw)) {
    if (!isPublicKey(wallet) || !v || typeof v !== "object" || !Array.isArray(v.pools)) continue;
    const at = typeof v.at === "number" && Number.isFinite(v.at) ? v.at : 0;
    const pools = [...new Set(v.pools.filter((p) => typeof p === "string" && isPublicKey(p)))].slice(0, MAX_POOLS);
    rows.push([wallet, { at, pools }]);
  }
  return rows.sort((a, b) => a[1].at - b[1].at).slice(-MAX_WALLETS);
}

const loaded = (async () => {
  try {
    const got = await area()?.get(KEYS.walletOpenPools);
    // Pools remembered while the storage was read are newer: they stay
    for (const [wallet, entry] of sanitizeOpenPools(got?.[KEYS.walletOpenPools])) if (!memory.has(wallet)) memory.set(wallet, entry);
  } catch { /* no storage: memory only */ }
})();

/** @type {ReturnType<typeof setTimeout> | null} */
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    area()?.set({ [KEYS.walletOpenPools]: Object.fromEntries(memory) }).catch(() => {});
  }, 500);
}

/** The DLMM pools `wallet` had open positions in last time (newest read), or [] */
export async function recallOpenPools(wallet) {
  await loaded;
  return memory.get(wallet)?.pools || [];
}

/** Remembers the complete list of `wallet`'s open DLMM pools (an empty list too) */
export function rememberOpenPools(wallet, pools) {
  if (!isPublicKey(wallet)) return;
  const list = [...new Set(pools.filter((p) => typeof p === "string" && isPublicKey(p)))].slice(0, MAX_POOLS);
  const had = memory.get(wallet)?.pools;
  memory.delete(wallet);
  memory.set(wallet, { at: Date.now(), pools: list });
  while (memory.size > MAX_WALLETS) memory.delete(memory.keys().next().value);
  // Only a changed list is written (the order of reads alone isn't worth a write)
  if (!had || had.length !== list.length || had.some((p, i) => p !== list[i])) save();
}
