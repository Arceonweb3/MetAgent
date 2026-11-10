/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Anti-Rug Evaluator (Ported from Meteora DLMM AI)
   Pure, stateless Stage 1 token safety engine.
   Loaded by both background.js (for Telegram alerts) and content
   scripts (for the widget safety badge and protective pool gate).
   Keep free of DOM and window-only globals.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

MetAgent.SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
MetAgent.TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

MetAgent.RUG_THRESHOLDS = {
  MIN_HOLDERS: 100,
  MIN_FDV_USD: 8000,
  MIN_AGE_HOURS: 1.0,
  ACCEL_MIN_AGE_HOURS: 0.4,   // 24m fast-track for high-traction launches
  ACCEL_MIN_HOLDERS: 200,
  ACCEL_MIN_FDV_USD: 20000,
  MAX_TRANSFER_FEE_PCT: 7.5,  // > 7.5% Token-2022 fee indicates honeypot tax risk
};

// Regulated institutional mints that legitimately retain compliance freeze authorities
MetAgent.INSTITUTIONAL_FREEZE_MINTS = new Set([
  "So11111111111111111111111111111111111111112",  // Wrapped SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC (Circle)
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT (Tether)
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD (PayPal / Paxos)
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG (Global Dollar / Paxos)
  "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", // EURC (Circle)
  "USDH1SM1ojwWUga67PGrgFWUHibbjqMvuMaDkRJTgkX",  // USDH (Hubble)
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",  // cbBTC (Coinbase)
]);

// Regulated issuer freeze authority pubkeys (stablecoins, cbBTC, tokenized equities)
MetAgent.INSTITUTIONAL_FREEZE_AUTHORITIES = new Set([
  "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar", // Circle (USDC)
  "6FF2CPcL6fat16QVJH6W27DeBcX7TSqbwY3a5wtyVJLC", // Circle (EURC)
  "Q6XprfkF8RQQKoQVG33xT88H7wi8Uk1B1CC7YAs69Gi",  // Tether (USDT)
  "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", // Paxos (PYUSD, USDG)
  "DSFAkPhfrSR95J9oq9Sh8rUetbj5vgFmwiSuHw6rAVnz", // Coinbase (cbBTC)
  "2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a", // Backed / xStocks tokenized equities
  "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs", // Backed / xStocks (MSFTx, AAPLx, TSLAx, NVDAx, GOOGLx)
]);

// What a mint check reports when there is no mint account to read (also used by src/bg/pools.js)
MetAgent.NO_MINT_ACCOUNT = Object.freeze({
  exists: false,
  freezeAuthority: null,
  mintAuthority: null,
  transferFeeBps: 0,
  transferFeePct: 0,
  isToken2022: false,
});

/**
 * Parses Solana JSON-RPC `getAccountInfo` (`encoding: "jsonParsed"`) result.value
 * for SPL Token and Token-2022 mint accounts.
 */
MetAgent.parseMintAccountRpc = function(rpcValue) {
  if (!rpcValue || !rpcValue.data) return { ...MetAgent.NO_MINT_ACCOUNT };

  const owner = rpcValue.owner || "";
  const isToken2022 = owner === MetAgent.TOKEN_2022_PROGRAM_ID;
  const isSplToken = owner === MetAgent.SPL_TOKEN_PROGRAM_ID;
  const parsed = rpcValue.data && typeof rpcValue.data === "object" && !Array.isArray(rpcValue.data)
    ? rpcValue.data.parsed
    : null;
  if ((!isSplToken && !isToken2022) || !parsed || (parsed.type && parsed.type !== "mint")) {
    return { ...MetAgent.NO_MINT_ACCOUNT };
  }
  const info = parsed.info || {};

  const freezeAuthority = info.freezeAuthority || null;
  const mintAuthority = info.mintAuthority || null;

  let transferFeeBps = 0;
  const extensions = Array.isArray(info.extensions) ? info.extensions : [];
  for (const ext of extensions) {
    if (ext && ext.extension === "transferFeeConfig") {
      const state = ext.state || {};
      const newer = state.newerTransferFee || {};
      const older = state.olderTransferFee || {};
      const bps = newer.transferFeeBasisPoints != null
        ? newer.transferFeeBasisPoints
        : (older.transferFeeBasisPoints ?? 0);
      transferFeeBps = Number(bps) || 0;
      break;
    }
  }

  return {
    exists: true,
    freezeAuthority,
    mintAuthority,
    transferFeeBps,
    transferFeePct: Math.round(transferFeeBps) / 100,
    isToken2022,
  };
};

// Normalize epoch timestamps that may arrive in seconds or milliseconds
MetAgent.normalizeEpochMs = function(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? n : n * 1000;
};

/**
 * Evaluates Stage 1 Anti-Rug & Market Quality checks for a token.
 *
 * Returns:
 *   {
 *     status: "safe" | "caution" | "danger" | "unknown" (on-chain checks didn't run),
 *     hardFlags: [{ code, short, detail }],
 *     cautionFlags: [{ code, short, detail }],
 *     infoFlags: [{ code, short, detail }],
 *     metrics: { ... }
 *   }
 */
MetAgent.evaluateTokenRugRisk = function(input = {}) {
  const T = MetAgent.RUG_THRESHOLDS;
  const mint = String(input.mint || "");
  const mintMeta = input.mintMeta || null;
  const rpcFailed = !!(mintMeta && mintMeta.rpcFailed);

  const holders = input.holders != null && Number.isFinite(Number(input.holders))
    ? Math.max(0, Math.round(Number(input.holders)))
    : null;
  const fdvUsd = input.fdvUsd != null && Number.isFinite(Number(input.fdvUsd)) && Number(input.fdvUsd) >= 0
    ? Number(input.fdvUsd)
    : null;

  let ageHours = null;
  if (input.poolAgeHours != null && Number.isFinite(Number(input.poolAgeHours))) {
    ageHours = Math.max(0, Number(input.poolAgeHours));
  } else {
    const createdMs = MetAgent.normalizeEpochMs(input.createdAtMs);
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

  // 1. Freeze Authority check (RPC primary, Meteora datapi `freeze_authority_disabled` fallback)
  let freezeActive = false;
  let freezeAddr = null;
  if (mintMeta && mintMeta.exists) {
    freezeAddr = mintMeta.freezeAuthority || null;
    freezeActive = !!freezeAddr;
  } else if (input.freezeAuthorityDisabledHint === false) {
    freezeActive = true;
  }

  const isWhitelistedFreeze =
    MetAgent.INSTITUTIONAL_FREEZE_MINTS.has(mint) ||
    (freezeAddr != null && MetAgent.INSTITUTIONAL_FREEZE_AUTHORITIES.has(freezeAddr));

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
  const transferFeePct = mintMeta?.exists ? (Number(mintMeta.transferFeePct) || 0) : 0;
  const isToken2022 = !!(mintMeta?.exists && mintMeta.isToken2022);
  if (transferFeePct > T.MAX_TRANSFER_FEE_PCT) {
    hardFlags.push({
      code: "transfer_fee_trap",
      short: `${transferFeePct.toFixed(1)}% Token-2022 tax`,
      detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`,
    });
  } else if (transferFeePct > 0) {
    infoFlags.push({
      code: "transfer_fee_moderate",
      short: `${transferFeePct.toFixed(2)}% Token-2022 fee`,
      detail: `Token-2022 transfer fee of ${transferFeePct.toFixed(2)}% (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`,
    });
  }

  // 3. Meteora pool blacklist check
  if (input.isBlacklistedPool === true) {
    hardFlags.push({
      code: "meteora_blacklisted",
      short: "Blacklisted on Meteora",
      detail: "Flagged on Meteora's pool blacklist",
    });
  }

  // 4. Maturity / Caution checks (Holders, FDV, Pool Age with Accelerated 24m tier)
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

  // 5. Informational notes (Mint Authority is explicitly NOT penalized)
  const mintAuthority = mintMeta?.exists ? (mintMeta.mintAuthority || null) : null;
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
      detail: "On-chain Token-2022 fee inspection timed out; using Meteora API metadata",
    });
  } else if (!(mintMeta && mintMeta.exists)) {
    infoFlags.push({
      code: "onchain_unchecked",
      short: "On-chain checks not run",
      detail: "No mint account was read, so freeze authority and transfer tax are unchecked",
    });
  }

  // Freeze authority and the transfer tax are hard checks read from the mint account. Without it
  // (RPC down, or no mint account) "safe" would be a guess: the result is "unknown" unless a hard
  // flag was found anyway (from Meteora's freeze hint or the blacklist). Caution flags still list.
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
      freezeKnown: !!(mintMeta && mintMeta.exists) || typeof input.freezeAuthorityDisabledHint === "boolean",
      isWhitelistedFreeze,
      mintAuthority,
      transferFeePct,
      isToken2022,
      rpcChecked,
    },
  };
};

