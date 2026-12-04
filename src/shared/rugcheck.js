/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Anti-Rug Evaluator (Ported from Meteora DLMM AI)
   Pure, stateless Stage 1 token safety engine.
   Loaded by both background (for alerts) and content scripts
   (for the widget safety badge and protective pool gate).
   Keep free of DOM and window-only globals.
   ────────────────────────────────────────────────────────────── */

import { toFiniteNumber } from "./protocol.js";
import { MINTS } from "./pools.js";
import { PROGRAMS } from "./solana.js";

export const RUG_THRESHOLDS = {
  MIN_HOLDERS: 100,
  MIN_FDV_USD: 8000,
  MIN_AGE_HOURS: 1.0,
  ACCEL_MIN_AGE_HOURS: 0.4,   // 24m fast-track for high-traction launches
  ACCEL_MIN_HOLDERS: 200,
  ACCEL_MIN_FDV_USD: 20000,
  MAX_TRANSFER_FEE_PCT: 7.5,  // > 7.5% Token-2022 fee indicates honeypot tax risk
  // CoinGecko holder data (sampled 4 Dec 2026): memecoins' top 10 usually hold 15–30% (the pool's own
  // vault included); blue chips with locked team supply hold 50–88% (JUP 65%, TRUMP 88%). Creator
  // wallets of the sampled tokens held 0–3.6%. Both checks are skipped once a token has
  // CONCENTRATION_EXEMPT_HOLDERS holders.
  MAX_TOP10_PCT: 50,
  MAX_DEV_HOLDING_PCT: 40,
  CONCENTRATION_EXEMPT_HOLDERS: 1000,
};

/**
 * CoinGecko's token info (src/bg/coingecko.js parseTokenInfo); every field null when unknown.
 * Authorities: true = still set, false = renounced.
 * @typedef {{ holders: number | null, top10Pct: number | null, devHoldingPct: number | null,
 *   honeypot: boolean | null, gtScore: number | null, mintAuthority: boolean | null,
 *   freezeAuthority: boolean | null }} CoingeckoTokenInfo
 */

// Regulated institutional mints that legitimately retain compliance freeze authorities
const INSTITUTIONAL_FREEZE_MINTS = new Set([
  MINTS.USDC,
  MINTS.USDT,
  MINTS.PYUSD,
  MINTS.USDG,
  MINTS.EURC,
  "USDH1SM1ojwWUga67PGrgFWUHibbjqMvuMaDkRJTgkX",  // USDH (Hubble)
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",  // cbBTC (Coinbase)
]);

// Regulated issuer freeze authority pubkeys (stablecoins, cbBTC, tokenized equities)
const INSTITUTIONAL_FREEZE_AUTHORITIES = new Set([
  "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar", // Circle (USDC)
  "6FF2CPcL6fat16QVJH6W27DeBcX7TSqbwY3a5wtyVJLC", // Circle (EURC)
  "Q6XprfkF8RQQKoQVG33xT88H7wi8Uk1B1CC7YAs69Gi",  // Tether (USDT)
  "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", // Paxos (PYUSD, USDG)
  "DSFAkPhfrSR95J9oq9Sh8rUetbj5vgFmwiSuHw6rAVnz", // Coinbase (cbBTC)
  "2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a", // Backed / xStocks tokenized equities
  "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs", // Backed / xStocks (MSFTx, AAPLx, TSLAx, NVDAx, GOOGLx)
  "WV9PJN7XTmTLVwbutCLFxp8TyePee6Xq5mRq6Fti5Wc",  // PreStocks tokenized pre-IPO shares (e.g. ANTHROPIC); user-trusted issuer
]);

// Regulated issuer permanent-delegate authorities not already listed as freeze authorities
const INSTITUTIONAL_PERMANENT_DELEGATES = new Set([
  "5aMNNLQJwAEeoemTEMkv5NVjqKwvvefRYCQ5Z67HFvEq", // Backed / xStocks compliance permanent delegate (e.g. MSFTx)
]);

// What a mint check reports when there is no mint account to read (also used by src/bg/pools.js)
export const NO_MINT_ACCOUNT = Object.freeze({
  exists: false,
  freezeAuthority: null,
  mintAuthority: null,
  transferFeeBps: 0,
  transferFeePct: 0,
  pendingTransferFeeBps: null,
  pendingTransferFeePct: null,
  pendingTransferFeeEpoch: null,
  permanentDelegate: null,
  defaultAccountStateFrozen: false,
  transferHookProgramId: null,
  isToken2022: false,
});

function extensionsOf(rpcValue) {
  const parsed = rpcValue?.data && typeof rpcValue.data === "object" && !Array.isArray(rpcValue.data)
    ? rpcValue.data.parsed
    : null;
  return Array.isArray(parsed?.info?.extensions) ? parsed.info.extensions : [];
}

function extensionStateOf(extensions, name) {
  const ext = extensions.find((e) => e && e.extension === name);
  return ext?.state ?? null;
}

function transferFeeConfigOf(rpcValue) {
  return extensionStateOf(extensionsOf(rpcValue), "transferFeeConfig");
}

const feeBpsOf = (fee) => {
  const n = Number(fee?.transferFeeBasisPoints);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const feeEpochOf = (fee) => {
  if (fee?.epoch == null || fee.epoch === "") return null;
  const n = Number(fee.epoch);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * True when a Token-2022 mint has differing older/newer transfer fees and needs the cluster
 * epoch to distinguish an active/scheduled fee change from obsolete historical olderTransferFee.
 */
export function needsTransferFeeEpoch(rpcValue) {
  if (!rpcValue || rpcValue.owner !== PROGRAMS.TOKEN_2022) return false;
  const state = transferFeeConfigOf(rpcValue);
  if (!state) return false;
  if (feeBpsOf(state.olderTransferFee) === feeBpsOf(state.newerTransferFee)) return false;
  const newerEpoch = feeEpochOf(state.newerTransferFee);
  return newerEpoch != null && newerEpoch > 0;
}

/**
 * Parses Solana JSON-RPC `getAccountInfo` (`encoding: "jsonParsed"`) result.value
 * for SPL Token and Token-2022 mint accounts.
 * `currentEpoch` (optional) resolves Token-2022 older/newer transfer fees accurately:
 * - currentEpoch >= newer.epoch: newer is enforced and older is obsolete history
 * - currentEpoch < newer.epoch: older is enforced now and newer is pending at newer.epoch
 * - currentEpoch unavailable: fail-safe to Math.max(older, newer)
 */
export function parseMintAccountRpc(rpcValue, currentEpoch = null) {
  if (!rpcValue || !rpcValue.data) return { ...NO_MINT_ACCOUNT };

  const owner = rpcValue.owner || "";
  const isToken2022 = owner === PROGRAMS.TOKEN_2022;
  const isSplToken = owner === PROGRAMS.TOKEN;
  const parsed = rpcValue.data && typeof rpcValue.data === "object" && !Array.isArray(rpcValue.data)
    ? rpcValue.data.parsed
    : null;
  if ((!isSplToken && !isToken2022) || !parsed || (parsed.type && parsed.type !== "mint")) {
    return { ...NO_MINT_ACCOUNT };
  }
  const info = parsed.info || {};

  const freezeAuthority = info.freezeAuthority || null;
  const mintAuthority = info.mintAuthority || null;

  const extensions = extensionsOf(rpcValue);
  let transferFeeBps = 0;
  /** @type {number | null} */
  let pendingTransferFeeBps = null;
  /** @type {number | null} */
  let pendingTransferFeeEpoch = null;
  const feeState = extensionStateOf(extensions, "transferFeeConfig");
  if (feeState) {
    const olderBps = feeBpsOf(feeState.olderTransferFee);
    const newerBps = feeBpsOf(feeState.newerTransferFee);
    const newerEpoch = feeEpochOf(feeState.newerTransferFee);
    const epoch = currentEpoch != null && currentEpoch !== "" && Number.isInteger(Number(currentEpoch)) && Number(currentEpoch) >= 0
      ? Number(currentEpoch)
      : null;

    if (olderBps === newerBps) {
      transferFeeBps = newerBps;
    } else if (epoch != null && newerEpoch != null) {
      if (epoch >= newerEpoch) {
        transferFeeBps = newerBps;
      } else {
        transferFeeBps = olderBps;
        pendingTransferFeeBps = newerBps;
        pendingTransferFeeEpoch = newerEpoch;
      }
    } else if (newerEpoch === 0) {
      transferFeeBps = newerBps;
    } else {
      transferFeeBps = Math.max(olderBps, newerBps);
    }
  }

  const permDelState = extensionStateOf(extensions, "permanentDelegate");
  const permanentDelegate = typeof permDelState?.delegate === "string" && permDelState.delegate
    ? permDelState.delegate
    : null;

  const defaultState = extensionStateOf(extensions, "defaultAccountState");
  const defaultAccountStateVal = typeof defaultState === "string"
    ? defaultState
    : (defaultState?.accountState ?? defaultState?.state ?? null);
  const defaultAccountStateFrozen = typeof defaultAccountStateVal === "string"
    && defaultAccountStateVal.toLowerCase() === "frozen";

  const hookState = extensionStateOf(extensions, "transferHook");
  const transferHookProgramId = typeof hookState?.programId === "string" && hookState.programId
    ? hookState.programId
    : null;

  return {
    exists: true,
    freezeAuthority,
    mintAuthority,
    transferFeeBps,
    transferFeePct: Math.round(transferFeeBps) / 100,
    pendingTransferFeeBps,
    pendingTransferFeePct: pendingTransferFeeBps != null ? Math.round(pendingTransferFeeBps) / 100 : null,
    pendingTransferFeeEpoch,
    permanentDelegate,
    defaultAccountStateFrozen,
    transferHookProgramId,
    isToken2022,
  };
}

// Normalize epoch timestamps that may arrive in seconds or milliseconds
export function normalizeEpochMs(ts) {
  const n = toFiniteNumber(ts);
  if (n == null || n <= 0) return null;
  return n > 1e12 ? n : n * 1000;
}

/**
 * Evaluates Stage 1 Anti-Rug & Market Quality checks for a token.
 */
export function evaluateTokenRugRisk(input = {}) {
  const T = RUG_THRESHOLDS;
  const mint = String(input.mint || "");
  const mintMeta = input.mintMeta || null;
  const rpcFailed = !!(mintMeta && mintMeta.rpcFailed);
  /** @type {CoingeckoTokenInfo | null} */
  const cg = input.coingeckoInfo && typeof input.coingeckoInfo === "object" ? input.coingeckoInfo : null;

  const rawHolders = toFiniteNumber(input.holders);
  const holders = rawHolders != null ? Math.max(0, Math.round(rawHolders)) : null;
  const rawFdv = toFiniteNumber(input.fdvUsd);
  const fdvUsd = rawFdv != null && rawFdv >= 0 ? rawFdv : null;

  /** @type {number | null} */
  let ageHours = null;
  const rawAge = toFiniteNumber(input.poolAgeHours);
  if (rawAge != null) {
    ageHours = Math.max(0, rawAge);
  } else {
    const createdMs = normalizeEpochMs(input.createdAtMs);
    const nowMs = input.nowMs != null ? Number(input.nowMs) : Date.now();
    if (createdMs != null && nowMs >= createdMs) {
      ageHours = (nowMs - createdMs) / 3600000;
    } else if (createdMs != null) {
      ageHours = 0;
    }
  }

  const isAccelerated =
    holders != null && holders >= T.ACCEL_MIN_HOLDERS &&
    fdvUsd != null && fdvUsd >= T.ACCEL_MIN_FDV_USD;
  const effectiveMinAgeHours = isAccelerated ? T.ACCEL_MIN_AGE_HOURS : T.MIN_AGE_HOURS;

  const hardFlags = [];
  const cautionFlags = [];
  const infoFlags = [];

  // 1. Freeze Authority check (RPC primary; without it, Meteora datapi `freeze_authority_disabled` or
  // CoinGecko's `freeze_authority`, either one reporting it set is enough)
  let freezeActive = false;
  /** @type {string | null} */
  let freezeAddr = null;
  if (mintMeta && mintMeta.exists) {
    freezeAddr = mintMeta.freezeAuthority || null;
    freezeActive = !!freezeAddr;
  } else if (input.freezeAuthorityDisabledHint === false || cg?.freezeAuthority === true) {
    freezeActive = true;
  }

  const isWhitelistedFreeze =
    INSTITUTIONAL_FREEZE_MINTS.has(mint) ||
    (freezeAddr != null && INSTITUTIONAL_FREEZE_AUTHORITIES.has(freezeAddr));

  if (freezeActive && !isWhitelistedFreeze) {
    const shortAddr = freezeAddr ? ` (${freezeAddr.slice(0, 4)}…${freezeAddr.slice(-4)})` : "";
    hardFlags.push({
      code: "freeze_authority",
      short: "Freeze Authority active",
      detail: `Freeze authority enabled${shortAddr} — issuer can freeze token & LP accounts`,
    });
  } else if (freezeActive && isWhitelistedFreeze) {
    infoFlags.push({
      code: "freeze_whitelisted",
      short: "Verified issuer freeze authority",
      detail: "Compliance freeze authority belongs to a whitelisted regulated issuer",
    });
  }

  // 2. Token-2022 Transfer Fee trap check (> 7.5% hard block; > 0% informational)
  // Both the currently enforced fee and any pending scheduled fee are checked so neither
  // an active honeypot dropping to 0% nor a 0% token scheduling a rug fee can look clean.
  const transferFeePct = mintMeta?.exists ? (toFiniteNumber(mintMeta.transferFeePct) ?? 0) : 0;
  const rawPendingFee = mintMeta?.exists ? toFiniteNumber(mintMeta.pendingTransferFeePct) : null;
  const pendingTransferFeePct = rawPendingFee != null ? Math.max(0, rawPendingFee) : null;
  const pendingTransferFeeEpoch = pendingTransferFeePct != null && Number.isInteger(mintMeta?.pendingTransferFeeEpoch)
    ? mintMeta.pendingTransferFeeEpoch
    : null;
  const effectiveFeePct = Math.max(transferFeePct, pendingTransferFeePct ?? 0);
  const epochSuffix = pendingTransferFeeEpoch != null ? ` at epoch ${pendingTransferFeeEpoch}` : " next epoch";
  const isToken2022 = !!(mintMeta?.exists && mintMeta.isToken2022);

  if (effectiveFeePct > T.MAX_TRANSFER_FEE_PCT) {
    if (transferFeePct > T.MAX_TRANSFER_FEE_PCT && pendingTransferFeePct != null) {
      hardFlags.push({
        code: "transfer_fee_trap",
        short: `${transferFeePct.toFixed(1)}% Token-2022 tax`,
        detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% now (changing to ${pendingTransferFeePct.toFixed(1)}%${epochSuffix}; > ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`,
      });
    } else if (pendingTransferFeePct != null && pendingTransferFeePct > T.MAX_TRANSFER_FEE_PCT) {
      hardFlags.push({
        code: "transfer_fee_trap",
        short: `${pendingTransferFeePct.toFixed(1)}% Token-2022 tax pending`,
        detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% now, rising to ${pendingTransferFeePct.toFixed(1)}%${epochSuffix} (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`,
      });
    } else {
      hardFlags.push({
        code: "transfer_fee_trap",
        short: `${transferFeePct.toFixed(1)}% Token-2022 tax`,
        detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`,
      });
    }
  } else if (effectiveFeePct > 0) {
    if (pendingTransferFeePct != null) {
      infoFlags.push({
        code: "transfer_fee_moderate",
        short: `${transferFeePct.toFixed(2)}% → ${pendingTransferFeePct.toFixed(2)}% Token-2022 fee`,
        detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(2)}% now, changing to ${pendingTransferFeePct.toFixed(2)}%${epochSuffix} (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`,
      });
    } else {
      infoFlags.push({
        code: "transfer_fee_moderate",
        short: `${transferFeePct.toFixed(2)}% Token-2022 fee`,
        detail: `Token-2022 transfer fee of ${transferFeePct.toFixed(2)}% (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`,
      });
    }
  }

  // 2b. Dangerous Token-2022 extensions: Permanent Delegate, DefaultAccountState (frozen), Transfer Hook
  const permanentDelegate = mintMeta?.exists ? (mintMeta.permanentDelegate || null) : null;
  const isWhitelistedPermanentDelegate = permanentDelegate != null && (
    INSTITUTIONAL_FREEZE_MINTS.has(mint) ||
    INSTITUTIONAL_FREEZE_AUTHORITIES.has(permanentDelegate) ||
    INSTITUTIONAL_PERMANENT_DELEGATES.has(permanentDelegate)
  );
  if (permanentDelegate && !isWhitelistedPermanentDelegate) {
    const shortAddr = ` (${permanentDelegate.slice(0, 4)}…${permanentDelegate.slice(-4)})`;
    hardFlags.push({
      code: "permanent_delegate",
      short: "Permanent Delegate active",
      detail: `Token-2022 permanent delegate enabled${shortAddr} — issuer can transfer or burn tokens from any account`,
    });
  } else if (permanentDelegate && isWhitelistedPermanentDelegate) {
    infoFlags.push({
      code: "permanent_delegate_whitelisted",
      short: "Verified issuer permanent delegate",
      detail: "Compliance permanent delegate belongs to a whitelisted regulated issuer",
    });
  }

  const defaultAccountStateFrozen = !!(mintMeta?.exists && mintMeta.defaultAccountStateFrozen);
  if (defaultAccountStateFrozen) {
    hardFlags.push({
      code: "default_account_frozen",
      short: "Accounts frozen by default",
      detail: "Token-2022 DefaultAccountState is frozen — new holder and LP accounts start frozen",
    });
  }

  const transferHookProgramId = mintMeta?.exists ? (mintMeta.transferHookProgramId || null) : null;
  if (transferHookProgramId) {
    const shortProg = ` (${transferHookProgramId.slice(0, 4)}…${transferHookProgramId.slice(-4)})`;
    hardFlags.push({
      code: "transfer_hook",
      short: "Transfer Hook active",
      detail: `Token-2022 transfer hook program enabled${shortProg} — transfers execute custom code that can block sells or drain`,
    });
  }

  // 2c. CoinGecko honeypot verdict (only "yes" counts; "unknown" is the usual answer on Solana)
  const honeypot = cg?.honeypot ?? null;
  if (honeypot === true) {
    hardFlags.push({
      code: "honeypot",
      short: "Honeypot (CoinGecko)",
      detail: "CoinGecko flags this token as a honeypot — it can be bought but not sold",
    });
  }

  // 3. Maturity / Caution checks (Holders, FDV, Pool Age with Accelerated 24m tier)
  if (holders != null && holders < T.MIN_HOLDERS) {
    cautionFlags.push({
      code: "low_holders",
      short: `Low holders (${holders})`,
      detail: `Holder count (${holders}) is below ${T.MIN_HOLDERS} minimum`,
    });
  }

  if (fdvUsd != null && fdvUsd < T.MIN_FDV_USD) {
    const fdvTxt = `$${Math.round(fdvUsd).toLocaleString("en-US")}`;
    cautionFlags.push({
      code: "low_fdv",
      short: `Low FDV (${fdvTxt})`,
      detail: `Market cap / FDV (${fdvTxt}) is below $${T.MIN_FDV_USD.toLocaleString("en-US")} minimum`,
    });
  }

  if (ageHours != null && ageHours < effectiveMinAgeHours) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    const reqMins = Math.round(effectiveMinAgeHours * 60);
    cautionFlags.push({
      code: "young_pool",
      short: `Young pool (${mins}m)`,
      detail: `Pool age (${mins}m) is under the ${reqMins}m maturity window`,
    });
  }

  // 4. Holder concentration (CoinGecko). A broad holder base (CONCENTRATION_EXEMPT_HOLDERS) exempts the
  // top-10 and dev checks: there the large wallets are usually locked team or treasury supply.
  const broadHolderBase = holders != null && holders >= T.CONCENTRATION_EXEMPT_HOLDERS;
  const top10Pct = cg?.top10Pct ?? null;
  if (top10Pct != null && top10Pct > T.MAX_TOP10_PCT && !broadHolderBase) {
    cautionFlags.push({
      code: "top10_concentration",
      short: `Top 10 hold ${Math.round(top10Pct)}%`,
      detail: `The 10 largest holders own ${top10Pct.toFixed(1)}% of the supply (over ${T.MAX_TOP10_PCT}%) — a few wallets can move the price`,
    });
  }

  const devHoldingPct = cg?.devHoldingPct ?? null;
  if (devHoldingPct != null && devHoldingPct > T.MAX_DEV_HOLDING_PCT && !broadHolderBase) {
    cautionFlags.push({
      code: "dev_holding",
      short: `Dev holds ${Math.round(devHoldingPct)}%`,
      detail: `The creator's wallet holds ${devHoldingPct.toFixed(1)}% of the supply (over ${T.MAX_DEV_HOLDING_PCT}%)`,
    });
  }

  // 5. Informational notes (Mint Authority is explicitly NOT penalized)
  const mintAuthority = mintMeta?.exists ? (mintMeta.mintAuthority || null) : null;

  // CoinGecko's authority data is only a cross-check: when it disagrees with the chain, the chain wins
  if (mintMeta?.exists && cg) {
    const differs = [];
    if (cg.freezeAuthority != null && cg.freezeAuthority !== !!mintMeta.freezeAuthority) differs.push("freeze");
    if (cg.mintAuthority != null && cg.mintAuthority !== !!mintMeta.mintAuthority) differs.push("mint");
    if (differs.length) {
      infoFlags.push({
        code: "coingecko_authority_mismatch",
        short: "CoinGecko authority data differs",
        detail: `CoinGecko reports a different ${differs.join(" and ")} authority than the chain — the on-chain result is used`,
      });
    }
  }
  if (mintAuthority) {
    infoFlags.push({
      code: "mint_authority",
      short: "Mint authority active (info)",
      detail: "Mint authority is enabled — informational only (common on LSTs, bridges, and emission tokens)",
    });
  }

  if (rpcFailed && !(mintMeta && mintMeta.exists)) {
    infoFlags.push({
      code: "rpc_unavailable",
      short: "RPC check unavailable",
      detail: "On-chain Token-2022 extension inspection timed out; using Meteora API metadata",
    });
  } else if (!(mintMeta && mintMeta.exists)) {
    infoFlags.push({
      code: "onchain_unchecked",
      short: "On-chain checks not run",
      detail: "No mint account was read, so freeze authority and Token-2022 extensions are unchecked",
    });
  }

  const rpcChecked = !!(mintMeta && mintMeta.exists);
  let status = "safe";
  if (hardFlags.length > 0) status = "danger";
  else if (!rpcChecked) status = "unknown";
  else if (cautionFlags.length > 0) status = "caution";

  return {
    status,
    hardFlags,
    cautionFlags,
    infoFlags,
    metrics: {
      holders,
      fdvUsd,
      poolAgeHours: ageHours != null ? Math.round(ageHours * 100) / 100 : null,
      effectiveMinAgeHours,
      isAccelerated,
      freezeAuthority: freezeAddr,
      freezeActive,
      freezeKnown: !!(mintMeta && mintMeta.exists) || typeof input.freezeAuthorityDisabledHint === "boolean" ||
        typeof cg?.freezeAuthority === "boolean",
      isWhitelistedFreeze,
      mintAuthority,
      transferFeePct,
      pendingTransferFeePct,
      pendingTransferFeeEpoch,
      permanentDelegate,
      isWhitelistedPermanentDelegate,
      defaultAccountStateFrozen,
      transferHookProgramId,
      isToken2022,
      rpcChecked,
      // CoinGecko (Beta): where `holders` came from, and the extra holder signals
      holdersSource: holders == null ? null : (input.holdersSource || null),
      coingeckoChecked: !!cg,
      top10Pct,
      devHoldingPct,
      honeypot,
      gtScore: cg?.gtScore ?? null,
    },
  };
}
