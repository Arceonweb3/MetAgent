/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Anti-Rug thresholds & maturity helpers
   Common thresholds and timestamp / maturity window helpers used
   by both Solana (SPL / Token-2022) and EVM (GoPlus / RPC) checks.
   ────────────────────────────────────────────────────────────── */

export const RUG_THRESHOLDS = Object.freeze({
  MIN_HOLDERS: 100,
  MIN_FDV_USD: 8000,
  MIN_AGE_HOURS: 1.0,
  ACCEL_MIN_AGE_HOURS: 0.4,   // 24m fast-track for high-traction launches
  ACCEL_MIN_HOLDERS: 200,
  ACCEL_MIN_FDV_USD: 20000,
  MAX_TRANSFER_FEE_PCT: 7.5,  // > 7.5% Token-2022 fee indicates honeypot tax risk
  MAX_TAX_PCT: 7.5,           // > 7.5% EVM buy or sell tax flags honeypot / rug tax risk
  STALE_HOLDERS_MAX: 20,      // GoPlus holder_count <= 20 while heavily traded signals indexer lag
  STALE_HOLDERS_MIN_BUYS: 150, // >= 150 buys in 24h across pairs contradicts a <= 20 holder snapshot
});

// Normalize epoch timestamps that may arrive in seconds or milliseconds
export function normalizeEpochMs(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? n : n * 1000;
}

/**
 * Shared maturity inputs: holders, FDV, pool age in hours, and accelerated 24m fast-track check.
 * @param {any} input
 * @param {number | string | null} [fallbackHolders]
 */
export function computeMaturity(input = {}, fallbackHolders = null) {
  const T = RUG_THRESHOLDS;
  const rawHolders = input.holders ?? fallbackHolders;
  const holders = rawHolders != null && rawHolders !== "" && Number.isFinite(Number(rawHolders))
    ? Math.max(0, Math.round(Number(rawHolders)))
    : null;
  const fdvUsd = input.fdvUsd != null && input.fdvUsd !== "" && Number.isFinite(Number(input.fdvUsd)) && Number(input.fdvUsd) >= 0
    ? Number(input.fdvUsd)
    : null;

  /** @type {number | null} */
  let ageHours = null;
  if (input.poolAgeHours != null && Number.isFinite(Number(input.poolAgeHours))) {
    ageHours = Math.max(0, Number(input.poolAgeHours));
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

  return { holders, fdvUsd, ageHours, isAccelerated, effectiveMinAgeHours };
}
