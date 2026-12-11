/* ──────────────────────────────────────────────────────────────
   MetAgent — Background wallet LP: pure DLMM & DAMM v2 mappers
   Turns raw Meteora Data API rows into LpPosition objects.
   ────────────────────────────────────────────────────────────── */

import { toFiniteNumber as num } from "../../shared/protocol.js";
import { meteoraPoolUrl, baseTokenOf, lpEntryBinFromDeposits } from "../../shared/pools.js";
import { nowSec, int, sum, str, usdOf, solOf, tokenOf } from "./request.js";

// One token's amount in a position: { symbol, amount, usd, sol }
const tokenAmount = (symbol, amount, usd, sol) => ({ symbol, amount: num(amount), usd: num(usd), sol: num(sol) });
// DLMM TokenAmount { amount, usd, amountSol }
const dlmmToken = (symbol, t) => tokenAmount(symbol, t?.amount, t?.usd, t?.amountSol);
// DAMM v2 AmountTotals { amount_x, amount_x_usd, amount_x_sol, … }
const dammToken = (symbol, t, side) => tokenAmount(symbol, t?.[`amount_${side}`], t?.[`amount_${side}_usd`], t?.[`amount_${side}_sol`]);

function finish(p) {
  const end = p.status === "closed" ? p.closedAt : nowSec();
  p.holdSec = p.createdAt != null && end != null && end >= p.createdAt ? end - p.createdAt : null;
  p.meteoraUrl = meteoraPoolUrl(p.type, p.pool);
  return p;
}

// A DLMM pool from /portfolio or /portfolio/open
export function dlmmPoolMeta(item) {
  return {
    pool: str(item?.poolAddress),
    x: tokenOf(item?.tokenXMint, item?.tokenX),
    y: tokenOf(item?.tokenYMint, item?.tokenY),
    binStep: num(item?.binStep),
    baseFeePct: num(item?.baseFee), // already in percent (bin step 4: 0.04)
    lastClosedAt: int(item?.lastClosedAt),
  };
}

// One row of DLMM /positions/<pool>/pnl, with its pool from dlmmPoolMeta
export function dlmmLpPosition(row, meta) {
  const closed = row?.isClosed === true;
  const range = { minPrice: num(row?.minPrice), lowerBinId: int(row?.lowerBinId), binStep: meta.binStep };
  const live = row?.unrealizedPnl || {};
  // Trading fees only, like DAMM v2: farm rewards are left out
  const unclaimed = closed ? null : sum(num(live.unclaimedFeeTokenX?.usd), num(live.unclaimedFeeTokenY?.usd));
  const unclaimedSol = closed ? null : sum(num(live.unclaimedFeeTokenX?.amountSol), num(live.unclaimedFeeTokenY?.amountSol));
  const fees = row?.allTimeFees?.total;
  return finish({
    address: str(row?.positionAddress),
    pool: meta.pool,
    type: "DLMM",
    name: `${meta.x.symbol} / ${meta.y.symbol}`,
    mintX: meta.x.mint,
    mintY: meta.y.mint,
    base: baseTokenOf(meta.x, meta.y),
    status: closed ? "closed" : "open",
    inRange: closed || row?.isOutOfRange == null ? null : !row.isOutOfRange,
    createdAt: int(row?.createdAt),
    closedAt: closed ? int(row?.closedAt) : null,
    depositUsd: num(row?.allTimeDeposits?.total?.usd),
    depositSol: num(row?.allTimeDeposits?.total?.sol),
    withdrawUsd: num(row?.allTimeWithdrawals?.total?.usd),
    withdrawSol: num(row?.allTimeWithdrawals?.total?.sol),
    feesUsd: sum(num(fees?.usd), unclaimed),
    feesSol: sum(num(fees?.sol), unclaimedSol),
    valueUsd: closed ? null : num(live.balances),
    valueSol: closed ? null : num(live.balancesSol),
    pnlUsd: num(row?.pnlUsd),
    pnlPct: num(row?.pnlPctChange),
    pnlSol: num(row?.pnlSol),
    pnlSolPct: num(row?.pnlSolPctChange),
    minPrice: num(row?.minPrice),
    maxPrice: num(row?.maxPrice),
    lowerBinId: int(row?.lowerBinId),
    upperBinId: int(row?.upperBinId),
    activePrice: closed ? null : num(row?.poolActivePrice),
    binStep: meta.binStep,
    baseFeePct: meta.baseFeePct ?? null,
    // Per token, open only: what the position holds and its unclaimed trading fees
    balanceX: closed ? null : dlmmToken(meta.x.symbol, live.balanceTokenX),
    balanceY: closed ? null : dlmmToken(meta.y.symbol, live.balanceTokenY),
    unclaimedX: closed ? null : dlmmToken(meta.x.symbol, live.unclaimedFeeTokenX),
    unclaimedY: closed ? null : dlmmToken(meta.y.symbol, live.unclaimedFeeTokenY),
    unclaimedUsd: unclaimed,
    unclaimedSol: unclaimedSol,
    // Fees earned per deposited value over the last 24h, in % (Meteora's Fee/24h)
    fee24hPct: closed ? null : num(row?.feePerTvl24h),
    // The entry when the first deposit's transaction can't be read (average of all deposits)
    depositEntryBin: lpEntryBinFromDeposits(range, row?.allTimeDeposits, meta.y.mint),
  });
}

// One row of DAMM v2 open_positions (closed = false) or closed_positions (closed = true)
export function dammLpPosition(row, closed) {
  const x = tokenOf(row?.token_x?.address, row?.token_x?.symbol);
  const y = tokenOf(row?.token_y?.address, row?.token_y?.symbol);
  const unclaimed = closed ? null : usdOf(row?.current_position?.unclaimed_fees);
  const unclaimedSol = closed ? null : solOf(row?.current_position?.unclaimed_fees);
  return finish({
    address: str(row?.position_address),
    pool: str(row?.pool_address),
    type: "DAMM v2",
    name: x.symbol !== "?" || y.symbol !== "?" ? `${x.symbol} / ${y.symbol}` : str(row?.pool_name) || "? / ?",
    mintX: x.mint,
    mintY: y.mint,
    base: baseTokenOf(x, y),
    status: closed ? "closed" : "open",
    inRange: null,
    createdAt: int(row?.created_at),
    closedAt: closed ? int(row?.closed_at) : null,
    depositUsd: usdOf(row?.total_deposits),
    depositSol: solOf(row?.total_deposits), // the amount_*_sol fields (live, 20 Nov 2026; not in the OpenAPI schema)
    withdrawUsd: usdOf(row?.total_withdraws),
    withdrawSol: solOf(row?.total_withdraws),
    feesUsd: sum(usdOf(row?.total_claimed_fees), unclaimed),
    feesSol: sum(solOf(row?.total_claimed_fees), unclaimedSol),
    valueUsd: closed ? null : usdOf(row?.current_position?.current_deposits),
    valueSol: closed ? null : solOf(row?.current_position?.current_deposits),
    pnlUsd: num(closed ? row?.pnl : row?.unrealized_pnl),
    pnlPct: num(closed ? row?.pnl_change_pct : row?.unrealized_pnl_change_pct),
    pnlSol: num(row?.pnl_sol),
    pnlSolPct: num(row?.pnl_sol_pct_change),
    minPrice: null,
    maxPrice: null,
    lowerBinId: null,
    upperBinId: null,
    activePrice: null,
    binStep: null,
    baseFeePct: null,
    balanceX: closed ? null : dammToken(x.symbol, row?.current_position?.current_deposits, "x"),
    balanceY: closed ? null : dammToken(y.symbol, row?.current_position?.current_deposits, "y"),
    unclaimedX: closed ? null : dammToken(x.symbol, row?.current_position?.unclaimed_fees, "x"),
    unclaimedY: closed ? null : dammToken(y.symbol, row?.current_position?.unclaimed_fees, "y"),
    unclaimedUsd: unclaimed,
    unclaimedSol: unclaimedSol,
    fee24hPct: closed ? null : num(row?.fee_per_tvl_24h),
  });
}
