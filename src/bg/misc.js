/* Background lookups: Quick Fill token balance / pool tokens & Portfolio free SOL / USDC */

import { POOL_TYPE_BY_KEY } from "../shared/protocol.js";
import { MINTS } from "../shared/pools.js";
import { deriveTokenAccounts, parseTokenAccounts, isPublicKey } from "../shared/solana.js";
import { TIMEOUTS, rpc } from "./http.js";
import { createCache } from "./cache.js";
import { datapiPool, getCachedPoolTokens } from "./pools.js";

// ── Quick Fill lookups ──
export async function walletBalance(wallet, mint) {
  const accounts = await deriveTokenAccounts(wallet, mint);
  if (!accounts) return null;
  const answer = await rpc("getMultipleAccounts", [accounts, { encoding: "jsonParsed", commitment: "processed" }]);
  return answer ? parseTokenAccounts(answer.value) : null;
}

const poolTokens = createCache({ ttl: (data) => (data ? 60e3 : 0), max: 50 });

export function quickFillPoolInfo(kind, pool) {
  const type = POOL_TYPE_BY_KEY[kind];
  const shared = getCachedPoolTokens(type, pool);
  if (shared) return Promise.resolve(shared);
  return poolTokens.load(`${kind}:${pool}`, async () => {
    const info = await datapiPool(type, pool, { timeout: TIMEOUTS.quickFillPool, retryMiss: true }).catch(() => null);
    if (!info?.token_x?.address || !info?.token_y?.address) return null;
    const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
    const binStep = Number(kind === "dlmmPro" ? info.pool_config?.tick_spacing : info.pool_config?.bin_step);
    return { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null };
  });
}

// ── Portfolio free SOL & USDC holdings ──
const LAMPORTS_PER_SOL = 1e9;
const USDC_DECIMALS = 6;

/** @param {string} wallet @returns {Promise<{ sol: number, usdc: number } | null>} */
export async function walletHoldings(wallet) {
  if (!isPublicKey(wallet)) return null;
  const usdcAccounts = await deriveTokenAccounts(wallet, MINTS.USDC);
  if (!usdcAccounts) return null;
  const answer = await rpc("getMultipleAccounts", [[wallet, ...usdcAccounts], { encoding: "jsonParsed", commitment: "confirmed" }]);
  if (!answer || !Array.isArray(answer.value)) return null;
  const [own, ...tokenAccounts] = answer.value;
  const lamports = Number(own?.lamports);
  let usdc = 0;
  for (const account of tokenAccounts) {
    const parsed = parseTokenAccounts([account]);
    if (parsed?.raw && parsed.raw !== "0") usdc += Number(parsed.raw) / 10 ** (parsed.decimals ?? USDC_DECIMALS);
  }
  return { sol: Number.isFinite(lamports) && lamports > 0 ? lamports / LAMPORTS_PER_SOL : 0, usdc };
}
