// Caches open DLMM pools seen per wallet in storage.local for speculative prefetching
import { KEYS, extApi, isObj } from "../../shared/protocol.js";
import { isPublicKey } from "../../shared/solana.js";

export const MAX_WALLETS = 20;
const MAX_POOLS = 50;
/** @type {Map<string, { at: number, pools: string[] }>} */
const memory = new Map();
const area = () => extApi?.storage?.local || null;

export function sanitizeOpenPools(raw) {
  /** @type {Array<[string, { at: number, pools: string[] }]>} */
  const rows = [];
  if (!isObj(raw)) return rows;
  for (const [wallet, v] of Object.entries(raw)) {
    if (!isPublicKey(wallet) || !isObj(v) || !Array.isArray(v.pools)) continue;
    const at = typeof v.at === "number" && Number.isFinite(v.at) ? v.at : 0;
    const pools = [...new Set(v.pools.filter((p) => typeof p === "string" && isPublicKey(p)))].slice(0, MAX_POOLS);
    rows.push([wallet, { at, pools }]);
  }
  return rows.sort((a, b) => a[1].at - b[1].at).slice(-MAX_WALLETS);
}

const loaded = (async () => {
  try {
    const got = await area()?.get(KEYS.walletOpenPools);
    const existing = [...memory.entries()];
    memory.clear();
    for (const [wallet, entry] of sanitizeOpenPools(got?.[KEYS.walletOpenPools])) memory.set(wallet, entry);
    for (const [wallet, entry] of existing) { memory.delete(wallet); memory.set(wallet, entry); }
    while (memory.size > MAX_WALLETS) memory.delete(memory.keys().next().value);
  } catch {}
})();

/** @type {ReturnType<typeof setTimeout> | null} */
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    await loaded;
    area()?.set({ [KEYS.walletOpenPools]: Object.fromEntries(memory) }).catch(() => {});
  }, 500);
}

export async function recallOpenPools(wallet) {
  await loaded;
  return memory.get(wallet)?.pools || [];
}

export function rememberOpenPools(wallet, pools) {
  if (!isPublicKey(wallet)) return;
  const list = [...new Set(pools.filter((p) => typeof p === "string" && isPublicKey(p)))].slice(0, MAX_POOLS);
  const had = memory.get(wallet)?.pools;
  memory.delete(wallet);
  memory.set(wallet, { at: Date.now(), pools: list });
  while (memory.size > MAX_WALLETS) memory.delete(memory.keys().next().value);
  if (!had || had.length !== list.length || had.some((p, i) => p !== list[i])) save();
}
