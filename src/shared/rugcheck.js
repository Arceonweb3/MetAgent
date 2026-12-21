/* Shared Stage 1 token anti-rug evaluator (pure, stateless, DOM-free) */

import { toFiniteNumber } from "./protocol.js";
import { MINTS } from "./pools.js";
import { PROGRAMS } from "./solana.js";

export const RUG_THRESHOLDS = {
  MIN_HOLDERS: 100,
  MIN_AGE_HOURS: 1.0,
  ACCEL_MIN_AGE_HOURS: 0.4,
  ACCEL_MIN_HOLDERS: 200,
  ACCEL_MIN_FDV_USD: 20000,
  MAX_TRANSFER_FEE_PCT: 7.5,
  MAX_TOP10_PCT: 50,
  CONCENTRATION_EXEMPT_HOLDERS: 1000,
};

/**
 * @typedef {{ holders: number | null, top10Pct: number | null, devHoldingPct: number | null,
 *   honeypot: boolean | null, gtScore: number | null, mintAuthority: boolean | null,
 *   freezeAuthority: boolean | null, migratedPool?: string | null }} CoingeckoTokenInfo
 */

const INSTITUTIONAL_FREEZE_MINTS = new Set([
  MINTS.USDC, MINTS.USDT, MINTS.PYUSD, MINTS.USDG, MINTS.EURC,
  "USDH1SM1ojwWUga67PGrgFWUHibbjqMvuMaDkRJTgkX",
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
]);

const INSTITUTIONAL_FREEZE_AUTHORITIES = new Set([
  "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
  "6FF2CPcL6fat16QVJH6W27DeBcX7TSqbwY3a5wtyVJLC",
  "Q6XprfkF8RQQKoQVG33xT88H7wi8Uk1B1CC7YAs69Gi",
  "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk",
  "DSFAkPhfrSR95J9oq9Sh8rUetbj5vgFmwiSuHw6rAVnz",
  "2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a",
  "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs",
  "WV9PJN7XTmTLVwbutCLFxp8TyePee6Xq5mRq6Fti5Wc",
  // Backed Finance xStocks (tokenized equities: TSLAx, SPYx, METAx, …): shared compliance freeze authority
  "91XxqBuCppj6vL9zTqjB651Fb6GoNgv2NU4o7aAueZ8c",
  // OnRe ONyc (tokenized reinsurance): Squads 3-of-6 multisig, per docs.onre.finance token reference
  "45YnzauhsBM8CpUz96Djf8UG5vqq2Dua62wuW9H3jaJ5",
]);

const INSTITUTIONAL_PERMANENT_DELEGATES = new Set([
  "5aMNNLQJwAEeoemTEMkv5NVjqKwvvefRYCQ5Z67HFvEq",
  // Backed Finance xStocks: shared compliance permanent delegate
  "FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC",
]);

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

const extensionStateOf = (extensions, name) => extensions.find((e) => e && e.extension === name)?.state ?? null;

const feeBpsOf = (fee) => {
  const n = Number(fee?.transferFeeBasisPoints);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const feeEpochOf = (fee) => {
  if (fee?.epoch == null || fee.epoch === "") return null;
  const n = Number(fee.epoch);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

export function needsTransferFeeEpoch(rpcValue) {
  if (!rpcValue || rpcValue.owner !== PROGRAMS.TOKEN_2022) return false;
  const state = extensionStateOf(extensionsOf(rpcValue), "transferFeeConfig");
  if (!state || feeBpsOf(state.olderTransferFee) === feeBpsOf(state.newerTransferFee)) return false;
  const newerEpoch = feeEpochOf(state.newerTransferFee);
  return newerEpoch != null && newerEpoch > 0;
}

export function parseMintAccountRpc(rpcValue, currentEpoch = null) {
  if (!rpcValue || !rpcValue.data) return { ...NO_MINT_ACCOUNT };
  const owner = rpcValue.owner || "";
  const isToken2022 = owner === PROGRAMS.TOKEN_2022;
  const parsed = rpcValue.data && typeof rpcValue.data === "object" && !Array.isArray(rpcValue.data)
    ? rpcValue.data.parsed : null;
  if (
    (owner !== PROGRAMS.TOKEN && !isToken2022) ||
    !parsed || typeof parsed !== "object" || parsed.type !== "mint" ||
    !parsed.info || typeof parsed.info !== "object" || Array.isArray(parsed.info)
  ) return { ...NO_MINT_ACCOUNT };

  const info = parsed.info;
  const extensions = extensionsOf(rpcValue);
  let transferFeeBps = 0;
  /** @type {number | null} */ let pendingTransferFeeBps = null;
  /** @type {number | null} */ let pendingTransferFeeEpoch = null;
  const feeState = extensionStateOf(extensions, "transferFeeConfig");
  if (feeState) {
    const olderBps = feeBpsOf(feeState.olderTransferFee);
    const newerBps = feeBpsOf(feeState.newerTransferFee);
    const newerEpoch = feeEpochOf(feeState.newerTransferFee);
    const epoch = currentEpoch != null && currentEpoch !== "" && Number.isInteger(Number(currentEpoch)) && Number(currentEpoch) >= 0
      ? Number(currentEpoch) : null;
    if (olderBps === newerBps) transferFeeBps = newerBps;
    else if (epoch != null && newerEpoch != null) {
      if (epoch >= newerEpoch) transferFeeBps = newerBps;
      else { transferFeeBps = olderBps; pendingTransferFeeBps = newerBps; pendingTransferFeeEpoch = newerEpoch; }
    } else if (newerEpoch === 0) transferFeeBps = newerBps;
    else transferFeeBps = Math.max(olderBps, newerBps);
  }

  const permDel = extensionStateOf(extensions, "permanentDelegate");
  const permanentDelegate = typeof permDel?.delegate === "string" && permDel.delegate ? permDel.delegate : null;
  const defState = extensionStateOf(extensions, "defaultAccountState");
  const defVal = typeof defState === "string" ? defState : (defState?.accountState ?? defState?.state ?? null);
  const hookState = extensionStateOf(extensions, "transferHook");

  return {
    exists: true,
    freezeAuthority: info.freezeAuthority || null,
    mintAuthority: info.mintAuthority || null,
    transferFeeBps,
    transferFeePct: Math.round(transferFeeBps) / 100,
    pendingTransferFeeBps,
    pendingTransferFeePct: pendingTransferFeeBps != null ? Math.round(pendingTransferFeeBps) / 100 : null,
    pendingTransferFeeEpoch,
    permanentDelegate,
    defaultAccountStateFrozen: typeof defVal === "string" && defVal.toLowerCase() === "frozen",
    transferHookProgramId: typeof hookState?.programId === "string" && hookState.programId ? hookState.programId : null,
    isToken2022,
  };
}

export function normalizeEpochMs(ts) {
  const n = toFiniteNumber(ts);
  if (n == null || n <= 0) return null;
  return n > 1e12 ? n : n * 1000;
}

const shortKey = (k) => (k ? ` (${k.slice(0, 4)}…${k.slice(-4)})` : "");
const pushFlag = (list, code, short, detail) => list.push({ code, short, detail });

export function evaluateTokenRugRisk(input = {}) {
  const T = RUG_THRESHOLDS;
  const mint = String(input.mint || "");
  const mintMeta = input.mintMeta || null;
  const rpcChecked = !!(mintMeta && mintMeta.exists);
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
  if (rawAge != null) ageHours = Math.max(0, rawAge);
  else {
    const createdMs = normalizeEpochMs(input.createdAtMs);
    const nowMs = input.nowMs != null ? Number(input.nowMs) : Date.now();
    if (createdMs != null) ageHours = nowMs >= createdMs ? (nowMs - createdMs) / 3600000 : 0;
  }

  const isAccelerated = holders != null && holders >= T.ACCEL_MIN_HOLDERS && fdvUsd != null && fdvUsd >= T.ACCEL_MIN_FDV_USD;
  const effectiveMinAgeHours = isAccelerated ? T.ACCEL_MIN_AGE_HOURS : T.MIN_AGE_HOURS;

  const hardFlags = [];
  const cautionFlags = [];
  const infoFlags = [];

  // 1. Freeze Authority
  const freezeAddr = rpcChecked ? (mintMeta.freezeAuthority || null) : null;
  const freezeActive = rpcChecked ? !!freezeAddr : (input.freezeAuthorityDisabledHint === false || cg?.freezeAuthority === true);
  const isWhitelistedFreeze = INSTITUTIONAL_FREEZE_MINTS.has(mint) ||
    (freezeAddr != null && INSTITUTIONAL_FREEZE_AUTHORITIES.has(freezeAddr));
  if (freezeActive && !isWhitelistedFreeze) {
    pushFlag(hardFlags, "freeze_authority", "Freeze Authority active",
      `Freeze authority enabled${shortKey(freezeAddr)} — issuer can freeze token & LP accounts`);
  } else if (freezeActive) {
    pushFlag(infoFlags, "freeze_whitelisted", "Verified issuer freeze authority",
      "Compliance freeze authority belongs to a whitelisted regulated issuer");
  }

  // 2. Token-2022 transfer fee & extensions
  const transferFeePct = rpcChecked ? (toFiniteNumber(mintMeta.transferFeePct) ?? 0) : 0;
  const rawPendingFee = rpcChecked ? toFiniteNumber(mintMeta.pendingTransferFeePct) : null;
  const pendingTransferFeePct = rawPendingFee != null ? Math.max(0, rawPendingFee) : null;
  const pendingTransferFeeEpoch = pendingTransferFeePct != null && Number.isInteger(mintMeta?.pendingTransferFeeEpoch)
    ? mintMeta.pendingTransferFeeEpoch : null;
  const effectiveFeePct = Math.max(transferFeePct, pendingTransferFeePct ?? 0);
  const epochSuffix = pendingTransferFeeEpoch != null ? ` at epoch ${pendingTransferFeeEpoch}` : " next epoch";
  const isToken2022 = !!(rpcChecked && mintMeta.isToken2022);

  if (effectiveFeePct > T.MAX_TRANSFER_FEE_PCT) {
    const rising = pendingTransferFeePct != null && !(transferFeePct > T.MAX_TRANSFER_FEE_PCT);
    const short = `${(rising ? pendingTransferFeePct : transferFeePct).toFixed(1)}% Token-2022 tax${rising ? " pending" : ""}`;
    const detail = rising
      ? `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% now, rising to ${pendingTransferFeePct.toFixed(1)}%${epochSuffix} (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`
      : pendingTransferFeePct != null
        ? `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% now (changing to ${pendingTransferFeePct.toFixed(1)}%${epochSuffix}; > ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`
        : `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`;
    pushFlag(hardFlags, "transfer_fee_trap", short, detail);
  } else if (effectiveFeePct > 0) {
    const short = pendingTransferFeePct != null
      ? `${transferFeePct.toFixed(2)}% → ${pendingTransferFeePct.toFixed(2)}% Token-2022 fee`
      : `${transferFeePct.toFixed(2)}% Token-2022 fee`;
    const detail = pendingTransferFeePct != null
      ? `Token-2022 transfer fee is ${transferFeePct.toFixed(2)}% now, changing to ${pendingTransferFeePct.toFixed(2)}%${epochSuffix} (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`
      : `Token-2022 transfer fee of ${transferFeePct.toFixed(2)}% (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`;
    pushFlag(infoFlags, "transfer_fee_moderate", short, detail);
  }

  const permanentDelegate = rpcChecked ? (mintMeta.permanentDelegate || null) : null;
  const isWhitelistedPermanentDelegate = permanentDelegate != null && (
    INSTITUTIONAL_FREEZE_MINTS.has(mint) ||
    INSTITUTIONAL_FREEZE_AUTHORITIES.has(permanentDelegate) ||
    INSTITUTIONAL_PERMANENT_DELEGATES.has(permanentDelegate)
  );
  if (permanentDelegate && !isWhitelistedPermanentDelegate) {
    pushFlag(hardFlags, "permanent_delegate", "Permanent Delegate active",
      `Token-2022 permanent delegate enabled${shortKey(permanentDelegate)} — issuer can transfer or burn tokens from any account`);
  } else if (permanentDelegate) {
    pushFlag(infoFlags, "permanent_delegate_whitelisted", "Verified issuer permanent delegate",
      "Compliance permanent delegate belongs to a whitelisted regulated issuer");
  }

  const defaultAccountStateFrozen = !!(rpcChecked && mintMeta.defaultAccountStateFrozen);
  if (defaultAccountStateFrozen) {
    pushFlag(hardFlags, "default_account_frozen", "Accounts frozen by default",
      "Token-2022 DefaultAccountState is frozen — new holder and LP accounts start frozen");
  }

  const transferHookProgramId = rpcChecked ? (mintMeta.transferHookProgramId || null) : null;
  if (transferHookProgramId) {
    pushFlag(hardFlags, "transfer_hook", "Transfer Hook active",
      `Token-2022 transfer hook program enabled${shortKey(transferHookProgramId)} — transfers execute custom code that can block sells or drain`);
  }

  const honeypot = cg?.honeypot ?? null;
  if (honeypot === true) {
    pushFlag(hardFlags, "honeypot", "Honeypot (CoinGecko)",
      "CoinGecko flags this token as a honeypot — it can be bought but not sold");
  }

  // 3. Maturity & holder concentration
  if (holders != null && holders < T.MIN_HOLDERS) {
    pushFlag(cautionFlags, "low_holders", `Low holders (${holders})`, `Holder count (${holders}) is below ${T.MIN_HOLDERS} minimum`);
  }
  if (ageHours != null && ageHours < effectiveMinAgeHours) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    pushFlag(cautionFlags, "young_pool", `Young pool (${mins}m)`, `Pool age (${mins}m) is under the ${Math.round(effectiveMinAgeHours * 60)}m maturity window`);
  }

  const top10Pct = cg?.top10Pct ?? null;
  if (top10Pct != null && top10Pct > T.MAX_TOP10_PCT && !(holders != null && holders >= T.CONCENTRATION_EXEMPT_HOLDERS)) {
    pushFlag(cautionFlags, "top10_concentration", `Top 10 hold ${Math.round(top10Pct)}%`,
      `The 10 largest holders own ${top10Pct.toFixed(1)}% of the supply (over ${T.MAX_TOP10_PCT}%) — a few wallets can move the price`);
  }

  // Launch tool fingerprint (Helius via the proxy; research in docs/proxima-detection.md)
  const launch = input.launch && typeof input.launch === "object" ? input.launch : null;
  const launchMatches = Array.isArray(launch?.matches) ? launch.matches.filter((m) => typeof m === "string") : [];
  if (launchMatches.includes("proxima")) {
    pushFlag(cautionFlags, "proxima_launch", "Possible Proxima launch",
      "Created with a lookup table used by the Proxima bundler — supply is often spread over many wallets at launch");
  }

  // 4. Informational notes
  const mintAuthority = rpcChecked ? (mintMeta.mintAuthority || null) : null;
  if (rpcChecked && cg) {
    const differs = [];
    if (cg.freezeAuthority != null && cg.freezeAuthority !== !!mintMeta.freezeAuthority) differs.push("freeze");
    if (cg.mintAuthority != null && cg.mintAuthority !== !!mintMeta.mintAuthority) differs.push("mint");
    if (differs.length) {
      pushFlag(infoFlags, "coingecko_authority_mismatch", "CoinGecko authority data differs",
        `CoinGecko reports a different ${differs.join(" and ")} authority than the chain — the on-chain result is used`);
    }
  }
  if (mintAuthority) {
    pushFlag(infoFlags, "mint_authority", "Mint authority active (info)",
      "Mint authority is enabled — informational only (common on LSTs, bridges, and emission tokens)");
  }
  if (!rpcChecked) {
    pushFlag(infoFlags,
      rpcFailed ? "rpc_unavailable" : "onchain_unchecked",
      rpcFailed ? "RPC check unavailable" : "On-chain checks not run",
      rpcFailed
        ? "On-chain Token-2022 extension inspection timed out; using Meteora API metadata"
        : "No mint account was read, so freeze authority and Token-2022 extensions are unchecked"
    );
  }

  const status = hardFlags.length > 0 ? "danger" : !rpcChecked ? "unknown" : cautionFlags.length > 0 ? "caution" : "safe";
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
      freezeKnown: rpcChecked || typeof input.freezeAuthorityDisabledHint === "boolean" || typeof cg?.freezeAuthority === "boolean",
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
      holdersSource: holders == null ? null : (input.holdersSource || null),
      coingeckoChecked: !!cg,
      top10Pct,
      devHoldingPct: cg?.devHoldingPct ?? null,
      honeypot,
      gtScore: cg?.gtScore ?? null,
      launchpad: launch?.launchpad === "pump" || launch?.launchpad === "other" ? launch.launchpad : null,
      launchMatches,
    },
  };
}
