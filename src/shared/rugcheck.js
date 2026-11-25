/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Anti-Rug Evaluator Facade
   Dispatches Stage 1 token safety evaluation by chain between
   Solana (SPL / Token-2022) and EVM (GoPlus + on-chain RPC
   fallback). Loaded by both background and content scripts.
   Keep free of DOM and window-only globals.
   ────────────────────────────────────────────────────────────── */

import { isEvmChain } from "./chains.js";
import { isEvmAddress } from "./evm.js";
import { evaluateSolanaRugRisk } from "./rugcheck/solana.js";
import { evaluateEvmRugRisk } from "./rugcheck/goplus.js";

export { RUG_THRESHOLDS, normalizeEpochMs } from "./rugcheck/thresholds.js";
export { NO_MINT_ACCOUNT, needsTransferFeeEpoch, parseMintAccountRpc } from "./rugcheck/solana.js";
export { NO_SECURITY_DATA, parseGoPlusSecurity, buildOnChainFallbackSecurity } from "./rugcheck/goplus.js";

/**
 * Evaluates Stage 1 Anti-Rug & Market Quality checks for a Solana or EVM token.
 * @param {any} [input]
 */
export function evaluateTokenRugRisk(input = {}) {
  const isEvm = input.chain
    ? isEvmChain(input.chain)
    : (input.security != null || isEvmAddress(input.address || input.mint));
  return isEvm ? evaluateEvmRugRisk(input) : evaluateSolanaRugRisk(input);
}
