/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: Quick Fill lookups (Meteora + Delta)
   Solana: wallet ATA token balance (WALLET_BALANCE) & Meteora
   pool metadata (POOL_INFO).
   EVM: wallet native / ERC-20 balance (WALLET_BALANCE with chain)
   & ERC-20 symbol/decimals (TOKEN_META) via public RPC / Multicall3.
   Only public addresses ever arrive here: the router checks them
   before calling these functions.
   ────────────────────────────────────────────────────────────── */

import { deriveTokenAccounts, parseTokenAccounts } from "../shared/solana.js";
import {
  ZERO_ADDRESS, isEvmAddress, SELECTORS, encodeBalanceOf, decodeUint256, decodeErc20String,
} from "../shared/evm.js";
import { getChain } from "../shared/chains.js";
import { TIMEOUTS, rpc, evmRpc, evmMulticall } from "./http.js";
import { createCache } from "./cache.js";
import { datapiPool } from "./pools.js";

const POOL_TYPES = { dlmm: "DLMM", damm: "DAMM v2" };

/**
 * Solana wallet's balance of one token, read from its derived token accounts (normal and Token-2022).
 * Never cached: right after a buy, the newest balance is the whole point.
 * Resolves { raw, decimals, … }, or null when the RPCs failed (a missing account is a zero balance).
 */
export async function walletBalance(wallet, mint) {
  const accounts = await deriveTokenAccounts(wallet, mint);
  if (!accounts) return null;
  const answer = await rpc("getMultipleAccounts", [accounts, { encoding: "jsonParsed", commitment: "processed" }]);
  return answer ? parseTokenAccounts(answer.value) : null;
}

// A Meteora pool's tokens never change, so they're kept for a minute. A miss isn't kept.
const poolTokens = createCache({ ttl: (data) => (data ? 60e3 : 0), max: 50 });

/**
 * Mints, symbols, decimals and verified flags of a Meteora pool's two tokens, plus a DLMM pool's
 * bin step (null when unknown), or null when the Meteora Data API doesn't know the pool (yet).
 * kind: "dlmm" | "damm".
 */
export function quickFillPoolInfo(kind, pool) {
  return poolTokens.load(`${kind}:${pool}`, async () => {
    const info = await datapiPool(POOL_TYPES[kind], pool, { timeout: TIMEOUTS.quickFillPool, retryMiss: true })
      .catch(() => null);
    if (!info?.token_x?.address || !info?.token_y?.address) return null;
    const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
    const binStep = Number(info.pool_config?.bin_step);
    return { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null };
  });
}

// ── Delta EVM Quick Fill lookups ──
const tokenMetaCache = createCache({ ttl: (d) => (d ? 5 * 60e3 : 0), max: 100 });

/**
 * Reads a public EVM wallet's balance of `token` (native ETH/BNB/HYPE when token is empty or
 * ZERO_ADDRESS, otherwise ERC-20 `balanceOf(wallet)` + `decimals()` in one Multicall3 batch).
 * Never cached. Resolves `{ raw: string, decimals: number }` or null on RPC failure.
 */
export async function evmWalletBalance(chainSlug, wallet, token) {
  const chain = getChain(chainSlug);
  if (!chain || chain.kind !== "evm" || !isEvmAddress(wallet)) return null;

  if (!token || token.toLowerCase() === ZERO_ADDRESS) {
    const hex = await evmRpc(chain.slug, "eth_getBalance", [wallet, "latest"]);
    if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex)) return null;
    return { raw: BigInt(hex).toString(), decimals: chain.nativeDecimals };
  }

  if (!isEvmAddress(token)) return null;
  const res = await evmMulticall(chain.slug, [
    { target: token, allowFailure: true, callData: encodeBalanceOf(wallet) },
    { target: token, allowFailure: true, callData: SELECTORS.ERC20_DECIMALS },
  ]);
  if (!res || res.length < 2 || !res[0].success) return null;
  const raw = decodeUint256(res[0].returnData);
  const dec = res[1].success ? decodeUint256(res[1].returnData) : 18n;
  if (raw == null) return null;
  const decimals = dec != null && dec <= 36n ? Number(dec) : 18;
  return { raw: raw.toString(), decimals };
}

/**
 * Reads an ERC-20 token's `symbol()` and `decimals()` via Multicall3 (cached 5 min).
 */
export function evmTokenMeta(chainSlug, token) {
  const chain = getChain(chainSlug);
  if (!chain || chain.kind !== "evm" || !isEvmAddress(token)) return Promise.resolve(null);
  return tokenMetaCache.load(`${chain.slug}:${token.toLowerCase()}`, async () => {
    const res = await evmMulticall(chain.slug, [
      { target: token, allowFailure: true, callData: SELECTORS.ERC20_SYMBOL },
      { target: token, allowFailure: true, callData: SELECTORS.ERC20_DECIMALS },
    ]);
    if (!res || res.length < 2) return null;
    const symbol = res[0].success ? decodeErc20String(res[0].returnData) : null;
    const dec = res[1].success ? decodeUint256(res[1].returnData) : null;
    if (!symbol && dec == null) return null;
    return {
      address: token,
      symbol: symbol || "TOKEN",
      decimals: dec != null && dec <= 36n ? Number(dec) : 18,
    };
  });
}
