/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: a wallet's free SOL and USDC
   (the holdings row under the Portfolio tab's total value)
   One getMultipleAccounts call reads the wallet account itself (its
   lamports = native SOL) and its two USDC token accounts (normal SPL
   and Token-2022, derived locally: src/shared/solana.js). Wrapped SOL
   is not counted. Never cached: Refresh should show the balance now.
   ────────────────────────────────────────────────────────────── */

import { deriveTokenAccounts, parseTokenAccounts, isPublicKey } from "../shared/solana.js";
import { MINTS } from "../shared/pools.js";
import { rpc } from "./http.js";

const LAMPORTS_PER_SOL = 1e9;
const USDC_DECIMALS = 6;

/**
 * The wallet's native SOL and USDC in whole units: { sol, usdc }, or null when the RPCs failed.
 * A missing account is a zero balance.
 * @param {string} wallet
 * @returns {Promise<{ sol: number, usdc: number } | null>}
 */
export async function walletHoldings(wallet) {
  if (!isPublicKey(wallet)) return null;
  const usdcAccounts = await deriveTokenAccounts(wallet, MINTS.USDC);
  if (!usdcAccounts) return null;
  const answer = await rpc("getMultipleAccounts", [[wallet, ...usdcAccounts], { encoding: "jsonParsed", commitment: "confirmed" }]);
  if (!answer || !Array.isArray(answer.value)) return null;
  const [own, ...tokenAccounts] = answer.value;
  const lamports = Number(own?.lamports);
  // Both token accounts can exist: add them
  let usdc = 0;
  for (const account of tokenAccounts) {
    const parsed = parseTokenAccounts([account]);
    if (parsed?.raw && parsed.raw !== "0") usdc += Number(parsed.raw) / 10 ** (parsed.decimals ?? USDC_DECIMALS);
  }
  return { sol: Number.isFinite(lamports) && lamports > 0 ? lamports / LAMPORTS_PER_SOL : 0, usdc };
}
