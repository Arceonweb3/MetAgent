/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: Quick Fill lookups
   A wallet's token balance (WALLET_BALANCE) and a pool's tokens
   (POOL_INFO), asked by src/quickfill/fill.js on Meteora.
   Only public addresses ever arrive here: the router checks both
   with isPublicKey first.
   ────────────────────────────────────────────────────────────── */

import { POOL_TYPE_BY_KEY } from "../shared/protocol.js";
import { deriveTokenAccounts, parseTokenAccounts } from "../shared/solana.js";
import { TIMEOUTS, rpc } from "./http.js";
import { createCache } from "./cache.js";
import { datapiPool, getCachedPoolTokens } from "./pools.js";

/**
 * A wallet's balance of one token, read from its derived token accounts (normal and Token-2022).
 * Never cached: right after a buy, the newest balance is the whole point. `processed` is the fastest
 * commitment; a fill is only a suggestion the user's wallet still has to confirm.
 * Resolves { raw, decimals, … }, or null when the RPCs failed (a missing account is a zero balance).
 */
export async function walletBalance(wallet, mint) {
  const accounts = await deriveTokenAccounts(wallet, mint);
  if (!accounts) return null;
  const answer = await rpc("getMultipleAccounts", [accounts, { encoding: "jsonParsed", commitment: "processed" }]);
  return answer ? parseTokenAccounts(answer.value) : null;
}

// A pool's tokens never change, so they're kept for a minute. A pool that wasn't found isn't kept.
const poolTokens = createCache({ ttl: (data) => (data ? 60e3 : 0), max: 50 });

/**
 * Mints, symbols, decimals and verified flags of a pool's two tokens, plus a DLMM pool's bin step
 * (null when unknown), or null when the Meteora Data API doesn't know the pool (yet).
 * kind: "dlmm" | "damm".
 */
export function quickFillPoolInfo(kind, pool) {
  const type = POOL_TYPE_BY_KEY[kind];
  const shared = getCachedPoolTokens(type, pool);
  if (shared) return Promise.resolve(shared);
  return poolTokens.load(`${kind}:${pool}`, async () => {
    const info = await datapiPool(type, pool, { timeout: TIMEOUTS.quickFillPool, retryMiss: true })
      .catch(() => null);
    if (!info?.token_x?.address || !info?.token_y?.address) return null;
    const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
    const binStep = Number(info.pool_config?.bin_step);
    return { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null };
  });
}
