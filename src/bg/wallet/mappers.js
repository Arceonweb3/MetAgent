// Pure DLMM, DLMM Pro & DAMM v2 position mappers -> LpPosition objects
import { toFiniteNumber as num } from "../../shared/protocol.js";
import { meteoraPoolUrl, baseTokenOf, lpEntryBinFromDeposits } from "../../shared/pools.js";
import { nowSec, int, sum, str, usdOf, solOf, tokenOf } from "./request.js";

const SHAPE_RATIO = 1.25, MIN_SHARE = 10, PRO_MAX_COLS = 70;
const tokenAmount = (symbol, amount, usd, sol) => ({ symbol, amount: num(amount), usd: num(usd), sol: num(sol) });
const dlmmToken = (symbol, t) => tokenAmount(symbol, t?.amount, t?.usd, t?.amountSol);
const proToken = (symbol, t) => tokenAmount(symbol, t?.amount, t?.usd, t?.amount_sol);
const dammToken = (symbol, t, side) => tokenAmount(symbol, t?.[`amount_${side}`], t?.[`amount_${side}_usd`], t?.[`amount_${side}_sol`]);

function finish(p) {
  const end = p.status === "closed" ? p.closedAt : nowSec();
  p.holdSec = p.createdAt != null && end != null && end >= p.createdAt ? end - p.createdAt : null;
  p.meteoraUrl = meteoraPoolUrl(p.type, p.pool);
  return p;
}

export const dlmmPoolMeta = (item) => ({
  pool: str(item?.poolAddress),
  x: tokenOf(item?.tokenXMint, item?.tokenX),
  y: tokenOf(item?.tokenYMint, item?.tokenY),
  binStep: num(item?.binStep),
  baseFeePct: num(item?.baseFee),
  lastClosedAt: int(item?.lastClosedAt),
});

export function dlmmLpPosition(row, meta) {
  const closed = row?.isClosed === true, live = row?.unrealizedPnl || {}, fees = row?.allTimeFees?.total;
  const unclaimed = closed ? null : sum(num(live.unclaimedFeeTokenX?.usd), num(live.unclaimedFeeTokenY?.usd));
  const unclaimedSol = closed ? null : sum(num(live.unclaimedFeeTokenX?.amountSol), num(live.unclaimedFeeTokenY?.amountSol));
  return finish({
    address: str(row?.positionAddress), pool: meta.pool, type: "DLMM",
    name: `${meta.x.symbol} / ${meta.y.symbol}`, mintX: meta.x.mint, mintY: meta.y.mint, base: baseTokenOf(meta.x, meta.y),
    status: closed ? "closed" : "open", inRange: closed || row?.isOutOfRange == null ? null : !row.isOutOfRange,
    createdAt: int(row?.createdAt), closedAt: closed ? int(row?.closedAt) : null,
    depositUsd: num(row?.allTimeDeposits?.total?.usd), depositSol: num(row?.allTimeDeposits?.total?.sol),
    withdrawUsd: num(row?.allTimeWithdrawals?.total?.usd), withdrawSol: num(row?.allTimeWithdrawals?.total?.sol),
    feesUsd: sum(num(fees?.usd), unclaimed), feesSol: sum(num(fees?.sol), unclaimedSol),
    valueUsd: closed ? null : num(live.balances), valueSol: closed ? null : num(live.balancesSol),
    pnlUsd: num(row?.pnlUsd), pnlPct: num(row?.pnlPctChange), pnlSol: num(row?.pnlSol), pnlSolPct: num(row?.pnlSolPctChange),
    minPrice: num(row?.minPrice), maxPrice: num(row?.maxPrice),
    lowerBinId: int(row?.lowerBinId), upperBinId: int(row?.upperBinId),
    activePrice: closed ? null : num(row?.poolActivePrice),
    binStep: meta.binStep, baseFeePct: meta.baseFeePct ?? null,
    balanceX: closed ? null : dlmmToken(meta.x.symbol, live.balanceTokenX),
    balanceY: closed ? null : dlmmToken(meta.y.symbol, live.balanceTokenY),
    unclaimedX: closed ? null : dlmmToken(meta.x.symbol, live.unclaimedFeeTokenX),
    unclaimedY: closed ? null : dlmmToken(meta.y.symbol, live.unclaimedFeeTokenY),
    unclaimedUsd: unclaimed, unclaimedSol,
    fee24hPct: closed ? null : num(row?.feePerTvl24h),
    depositEntryBin: lpEntryBinFromDeposits({ minPrice: num(row?.minPrice), lowerBinId: int(row?.lowerBinId), binStep: meta.binStep }, row?.allTimeDeposits, meta.y.mint),
  });
}

function sideShape(points) {
  const nonZero = points.filter((p) => p.v > 0);
  if (nonZero.length < 2) return null;
  const sorted = [...nonZero].sort((a, b) => a.d - b.d), k = Math.max(1, Math.floor(sorted.length / 3));
  const avg = (list) => list.reduce((s, p) => s + p.v, 0) / list.length;
  const near = avg(sorted.slice(0, k)), far = avg(sorted.slice(-k));
  if (near <= 0 && far <= 0) return null;
  if (near <= 0) return "Bid-Ask";
  if (far <= 0) return "Curve";
  const r = far / near;
  return r >= SHAPE_RATIO ? "Bid-Ask" : r <= 1 / SHAPE_RATIO ? "Curve" : "Spot";
}

function rangeBounds(ranges) {
  let lo = Infinity, hi = -Infinity, minPrice = Infinity, maxPrice = -Infinity;
  for (const r of ranges) {
    if (Number.isInteger(r?.lower_tick_id) && Number.isInteger(r?.upper_tick_id) && r.upper_tick_id > r.lower_tick_id) {
      if (r.lower_tick_id < lo) lo = r.lower_tick_id;
      if (r.upper_tick_id > hi) hi = r.upper_tick_id;
    }
    const minP = num(r?.min_price), maxP = num(r?.max_price);
    if (minP != null && minP > 0 && minP < minPrice) minPrice = minP;
    if (maxP != null && maxP > 0 && maxP > maxPrice) maxPrice = maxP;
  }
  return {
    lowerBinId: lo < Infinity ? lo : null,
    upperBinId: hi > -Infinity ? hi : null,
    minPrice: minPrice < Infinity ? minPrice : null,
    maxPrice: maxPrice > -Infinity ? maxPrice : null,
  };
}

function proBinsAndStrategy(row, meta, bounds) {
  const raw = row?.is_closed !== true && Array.isArray(row?.current_ranges) ? row.current_ranges : [];
  const ranges = raw.filter((r) => Number.isInteger(r?.lower_tick_id) && Number.isInteger(r?.upper_tick_id) && r.upper_tick_id > r.lower_tick_id);
  if (!ranges.length) return { proBins: null, proStrategy: null };
  const lo = Math.min(...ranges.map((r) => r.lower_tick_id));
  const hi = Math.max(...ranges.map((r) => r.upper_tick_id));
  if (!(hi > lo)) return { proBins: null, proStrategy: null };
  const step = Number.isInteger(meta.tickSpacing) && meta.tickSpacing > 0 ? meta.tickSpacing : 1;
  const cols = Math.max(1, Math.min(PRO_MAX_COLS, Math.ceil((hi - lo) / step)));
  const colSpan = (hi - lo) / cols;
  const cur = Number.isInteger(meta.tickCurrentId) ? meta.tickCurrentId : null;
  /** @type {number | null} */
  let activeBinId = null;
  if (cur != null) activeBinId = cur < lo ? -1 : cur >= hi ? cols : Math.min(cols - 1, Math.max(0, Math.floor((cur - lo) / colSpan)));
  else if (meta.activePrice > 0 && bounds.minPrice > 0 && bounds.maxPrice > bounds.minPrice) {
    const share = Math.log(meta.activePrice / bounds.minPrice) / Math.log(bounds.maxPrice / bounds.minPrice);
    activeBinId = share < 0 ? -1 : share >= 1 ? cols : Math.min(cols - 1, Math.max(0, Math.floor(share * cols)));
  }
  if (activeBinId == null) return { proBins: null, proStrategy: null };

  const bins = Array.from({ length: cols }, () => [0, 0]);
  let totalLiq = 0;
  for (const r of ranges) {
    const liq = num(r.liquidity);
    if (liq == null || liq <= 0) continue;
    const startCol = Math.max(0, Math.floor((r.lower_tick_id - lo) / colSpan));
    const endCol = Math.min(cols - 1, Math.ceil((r.upper_tick_id - lo) / colSpan) - 1);
    for (let c = startCol; c <= endCol; c++) {
      const cLo = lo + c * colSpan, cHi = cLo + colSpan;
      const oLo = Math.max(r.lower_tick_id, cLo), oHi = Math.min(r.upper_tick_id, cHi), overlap = oHi - oLo;
      if (!(overlap > 0)) continue;
      const mass = liq * (overlap / colSpan);
      totalLiq += mass;
      if (cur == null) { bins[c][0] += mass * 0.5; bins[c][1] += mass * 0.5; }
      else if (oHi <= cur) bins[c][1] += mass;
      else if (oLo >= cur) bins[c][0] += mass;
      else {
        const yFrac = Math.min(1, Math.max(0, (cur - oLo) / overlap));
        bins[c][1] += mass * yFrac;
        bins[c][0] += mass * (1 - yFrac);
      }
    }
  }
  if (!(totalLiq > 0)) return { proBins: null, proStrategy: null };

  const bid = [], ask = [];
  let bidMass = 0, askMass = 0;
  for (let i = 0; i < cols; i++) {
    const v = bins[i][0] + bins[i][1];
    if (i <= activeBinId) { bid.push({ d: activeBinId - i, v }); bidMass += v; }
    if (i >= activeBinId) { ask.push({ d: i - activeBinId, v }); askMass += v; }
  }
  const usd = new Map();
  const give = (shape, mass) => { if (shape && mass > 0) usd.set(shape, (usd.get(shape) || 0) + mass); };
  give(sideShape(bid), bidMass);
  give(sideShape(ask), askMass);
  const sumMass = [...usd.values()].reduce((a, b) => a + b, 0);
  const mix = sumMass > 0
    ? [...usd].map(([shape, v]) => ({ shape, pct: Math.round((v / sumMass) * 100) })).filter((m) => m.pct >= MIN_SHARE).sort((a, b) => b.pct - a.pct)
    : [];
  const proStrategy = mix.length ? { label: mix.map((m) => m.shape).join(" + "), mix } : null;
  return { proBins: { lowerBinId: 0, upperBinId: cols - 1, activeBinId, bins }, proStrategy };
}

/** @param {any} item @param {any} [poolInfo] */
export const dlmmProPoolMeta = (item, poolInfo = null) => ({
  pool: str(item?.pool_address || poolInfo?.address),
  x: tokenOf(poolInfo?.token_x?.address || item?.token_x, poolInfo?.token_x?.symbol),
  y: tokenOf(poolInfo?.token_y?.address || item?.token_y, poolInfo?.token_y?.symbol),
  tickSpacing: num(item?.pool?.tick_spacing ?? poolInfo?.pool_config?.tick_spacing),
  baseFeePct: num(item?.pool?.base_fee_pct ?? poolInfo?.pool_config?.base_fee_pct),
  activePrice: num(item?.pool?.pool_price ?? poolInfo?.current_price),
  tickCurrentId: int(item?.pool?.tick_current_id ?? poolInfo?.tick_current_id),
  lastClosedAt: int(item?.last_activity_at),
});

export function dlmmProLpPosition(row, meta) {
  const closed = row?.is_closed === true, live = closed ? null : row?.unrealized_pnl || null, fees = row?.all_time_fees?.total;
  const unclaimed = !live ? null : sum(num(live.unclaimed_fee_token_x?.usd), num(live.unclaimed_fee_token_y?.usd));
  const unclaimedSol = !live ? null : sum(num(live.unclaimed_fee_token_x?.amount_sol), num(live.unclaimed_fee_token_y?.amount_sol));
  const ranges = (!closed && Array.isArray(row?.current_ranges) && row.current_ranges.length ? row.current_ranges : row?.opening_ranges) || [];
  const bounds = rangeBounds(ranges);
  const { proBins, proStrategy } = closed ? { proBins: null, proStrategy: null } : proBinsAndStrategy(row, meta, bounds);
  const x = meta.x?.mint ? meta.x : tokenOf(row?.token_x, meta.x?.symbol), y = meta.y?.mint ? meta.y : tokenOf(row?.token_y, meta.y?.symbol);
  return finish({
    address: str(row?.position_address), pool: meta.pool, type: "DLMM Pro",
    name: `${x.symbol} / ${y.symbol}`, mintX: x.mint, mintY: y.mint, base: baseTokenOf(x, y),
    status: closed ? "closed" : "open", inRange: closed || row?.out_of_range == null ? null : !row.out_of_range,
    createdAt: int(row?.created_at), closedAt: closed ? int(row?.closed_at) : null,
    depositUsd: num(row?.all_time_deposits?.total?.usd), depositSol: num(row?.all_time_deposits?.total?.sol),
    withdrawUsd: num(row?.all_time_withdrawals?.total?.usd), withdrawSol: num(row?.all_time_withdrawals?.total?.sol),
    feesUsd: sum(num(fees?.usd), unclaimed), feesSol: sum(num(fees?.sol), unclaimedSol),
    valueUsd: !live ? null : num(live.balances), valueSol: !live ? null : num(live.balances_sol),
    pnlUsd: num(row?.pnl_usd), pnlPct: num(row?.pnl_pct_change), pnlSol: num(row?.pnl_sol), pnlSolPct: num(row?.pnl_sol_pct_change),
    ...bounds,
    activePrice: closed ? null : meta.activePrice,
    binStep: meta.tickSpacing, baseFeePct: meta.baseFeePct ?? null,
    balanceX: !live ? null : proToken(x.symbol, live.balance_token_x),
    balanceY: !live ? null : proToken(y.symbol, live.balance_token_y),
    unclaimedX: !live ? null : proToken(x.symbol, live.unclaimed_fee_token_x),
    unclaimedY: !live ? null : proToken(y.symbol, live.unclaimed_fee_token_y),
    unclaimedUsd: unclaimed, unclaimedSol,
    fee24hPct: closed ? null : num(row?.fee_per_tvl_24h),
    depositEntryBin: null,
    proBins, proStrategy,
  });
}

export function dammLpPosition(row, closed) {
  const x = tokenOf(row?.token_x?.address, row?.token_x?.symbol), y = tokenOf(row?.token_y?.address, row?.token_y?.symbol);
  const cur = row?.current_position, unclaimed = closed ? null : usdOf(cur?.unclaimed_fees), unclaimedSol = closed ? null : solOf(cur?.unclaimed_fees);
  return finish({
    address: str(row?.position_address), pool: str(row?.pool_address), type: "DAMM v2",
    name: x.symbol !== "?" || y.symbol !== "?" ? `${x.symbol} / ${y.symbol}` : str(row?.pool_name) || "? / ?",
    mintX: x.mint, mintY: y.mint, base: baseTokenOf(x, y),
    status: closed ? "closed" : "open", inRange: null,
    createdAt: int(row?.created_at), closedAt: closed ? int(row?.closed_at) : null,
    depositUsd: usdOf(row?.total_deposits), depositSol: solOf(row?.total_deposits),
    withdrawUsd: usdOf(row?.total_withdraws), withdrawSol: solOf(row?.total_withdraws),
    feesUsd: sum(usdOf(row?.total_claimed_fees), unclaimed), feesSol: sum(solOf(row?.total_claimed_fees), unclaimedSol),
    valueUsd: closed ? null : usdOf(cur?.current_deposits), valueSol: closed ? null : solOf(cur?.current_deposits),
    pnlUsd: num(closed ? row?.pnl : row?.unrealized_pnl),
    pnlPct: num(closed ? row?.pnl_change_pct : row?.unrealized_pnl_change_pct),
    pnlSol: num(row?.pnl_sol), pnlSolPct: num(row?.pnl_sol_pct_change),
    minPrice: null, maxPrice: null, lowerBinId: null, upperBinId: null, activePrice: null, binStep: null, baseFeePct: null,
    balanceX: closed ? null : dammToken(x.symbol, cur?.current_deposits, "x"),
    balanceY: closed ? null : dammToken(y.symbol, cur?.current_deposits, "y"),
    unclaimedX: closed ? null : dammToken(x.symbol, cur?.unclaimed_fees, "x"),
    unclaimedY: closed ? null : dammToken(y.symbol, cur?.unclaimed_fees, "y"),
    unclaimedUsd: unclaimed, unclaimedSol,
    fee24hPct: closed ? null : num(row?.fee_per_tvl_24h),
  });
}
