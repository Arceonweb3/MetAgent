/* ──────────────────────────────────────────────────────────────
   MetAgent — LP Planner math (new feature, built from 1 Dec 2026
   for the CoinGecko hackathon)
   Pure functions only: no network, no DOM, no storage. They turn
   the planner data from src/bg/lpplanner.js (CoinGecko candles and
   trades, Meteora's fee and bin step, live bins from RPC) into the
   numbers the planner shows. Every one of them is an estimate.
   Prices are Y per X (a DLMM bin's unit); amounts are whole tokens.
   - volatility        σ from candle closes; a gap with no trades
                       counts over its real length
   - suggestedRange    price × e^(±z·σ·√days)
   - toQuickFill       that range as Quick Fill's "% below / above"
   - rangeBins         how many bins the range covers
   - timeInRange       how often such a range held in the past
   - volumeInRange     volume traded at prices inside the range
   - poolValueInRange, liquidityShare, feesPerDay
   - spotEdgeValues    Spot position vs holding, at each range edge
   - tradeSizes, binsMoved  typical trade and how far it moves price
   - lpPlan            all of the above for one pool and one input
   ────────────────────────────────────────────────────────────── */

/**
 * @typedef {import("../bg/coingecko.js").Candle} Candle
 * @typedef {import("../bg/coingecko.js").Trade} Trade
 * @typedef {{ id: number, x: number, y: number }} LiveBin
 * @typedef {{ perStep: number, perDay: number, returns: number, steps: number }} Volatility
 * @typedef {{ lower: number, upper: number, downPct: number, upPct: number }} PriceRange
 */

const DAY = 86_400;

// Two-sided normal quantiles: 80% of outcomes fall within ±1.2816 σ, 95% within ±1.96 σ
const Z = Object.freeze({ 80: 1.2815515655446004, 95: 1.959963984540054 });

// Quick Fill's limits for "Range below (%)" and "Range above (%)" (src/quickfill/validate.js)
const QUICK_FILL_LIMITS = Object.freeze({ down: 99, up: 2000 });

// One DLMM position holds at most this many bins; a wider range needs more than one
const MAX_BINS_PER_POSITION = 1400;

// Rounding guard: 12.34 × 100 is 1234.0000000000002 in floating point
const EPS = 1e-9;

const positive = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;

/**
 * Volatility from candle closes (pure). Each return is ln(close / previous close); a gap of k candles
 * with no trades (CoinGecko leaves those candles out) is one return over k steps, so its variance
 * counts k times: σ² per step = Σ r² / Σ steps. The mean return is taken as 0, as usual for short
 * horizons. null with fewer than two usable candles.
 * @param {Candle[]} candles  oldest first
 * @param {number} stepSeconds  3600 for hourly candles, 86400 for daily
 * @returns {Volatility | null}
 */
export function volatility(candles, stepSeconds) {
  if (!Array.isArray(candles) || !positive(stepSeconds)) return null;
  let sumSq = 0, steps = 0, returns = 0;
  for (let i = 1; i < candles.length; i++) {
    const a = candles[i - 1], b = candles[i];
    const dt = (b.t - a.t) / stepSeconds;
    if (!(dt > 0) || !positive(a.close) || !positive(b.close)) continue;
    const r = Math.log(b.close / a.close);
    sumSq += r * r;
    steps += dt;
    returns++;
  }
  if (!returns) return null;
  const perStep = Math.sqrt(sumSq / steps);
  return { perStep, perDay: perStep * Math.sqrt(DAY / stepSeconds), returns, steps };
}

/**
 * The range the price should stay inside for `days` with the given confidence (pure):
 * price × e^(±z·σ·√days), σ per day. Symmetric in log price, so the % above is larger than the % below.
 * @param {number} price
 * @param {number} sigmaPerDay
 * @param {number} days
 * @param {80 | 95} confidence
 * @returns {PriceRange | null}
 */
export function suggestedRange(price, sigmaPerDay, days, confidence) {
  const z = Z[confidence];
  if (!positive(price) || !(sigmaPerDay >= 0) || !positive(days) || !z) return null;
  const w = z * sigmaPerDay * Math.sqrt(days);
  return { lower: price * Math.exp(-w), upper: price * Math.exp(w), downPct: (1 - Math.exp(-w)) * 100, upPct: Math.expm1(w) * 100 };
}

/**
 * A range given as % below and % above the price (a manual override) (pure).
 * @param {number} price
 * @param {number} downPct  0–99
 * @param {number} upPct  ≥ 0
 * @returns {PriceRange | null}
 */
export function rangeFromPercents(price, downPct, upPct) {
  if (!positive(price) || !(downPct >= 0 && downPct < 100) || !(upPct >= 0)) return null;
  return { lower: price * (1 - downPct / 100), upper: price * (1 + upPct / 100), downPct, upPct };
}

/**
 * A range as Quick Fill's fields (pure): rounded outward to 2 decimals and held to Quick Fill's limits
 * (0–99 below, 0–2000 above). `clamped` says a limit cut the range. null when both sides round to 0,
 * which Quick Fill refuses.
 * @param {PriceRange | null} range
 * @returns {{ rangeDown: string, rangeUp: string, clamped: boolean } | null}
 */
export function toQuickFill(range) {
  if (!range) return null;
  const up2 = (n) => Math.ceil(n * 100 - EPS) / 100;
  const down = Math.min(QUICK_FILL_LIMITS.down, up2(range.downPct));
  const up = Math.min(QUICK_FILL_LIMITS.up, up2(range.upPct));
  if (down <= 0 && up <= 0) return null;
  const clamped = range.downPct > QUICK_FILL_LIMITS.down || range.upPct > QUICK_FILL_LIMITS.up;
  return { rangeDown: String(down), rangeUp: String(up), clamped };
}

/**
 * How many DLMM bins a range covers (pure). exact = ln(upper / lower) / ln(1 + binStep / 10,000), the
 * width in bin steps. below/above: whole bins from the active bin to each edge, rounded outward;
 * total counts the active bin too. Over 1,400 bins the range needs more than one position.
 * @param {number} price  the active bin's price
 * @param {PriceRange} range
 * @param {number} binStep  in basis points
 */
export function rangeBins(price, range, binStep) {
  if (!positive(price) || !range || !positive(binStep)) return null;
  const step = Math.log1p(binStep / 10_000);
  const below = Math.max(0, Math.ceil(Math.log(price / range.lower) / step - EPS));
  const above = Math.max(0, Math.ceil(Math.log(range.upper / price) / step - EPS));
  const total = below + above + 1;
  return {
    exact: Math.log(range.upper / range.lower) / step,
    below, above, total,
    positions: Math.ceil(total / MAX_BINS_PER_POSITION),
    tooWide: total > MAX_BINS_PER_POSITION,
  };
}

/**
 * How often a range of this width held the price for a whole period in the past (pure). Every candle
 * is a start: the range is set around its close, and it held if every later candle within `days`
 * stayed inside it, high and low. Starts whose period runs past the last candle are skipped. The
 * windows overlap, so this is a rate, not a count of independent tries. null when no start fits.
 * @param {Candle[]} candles  oldest first
 * @param {number} downPct
 * @param {number} upPct
 * @param {number} days
 * @returns {{ held: number, windows: number, pct: number } | null}
 */
export function timeInRange(candles, downPct, upPct, days) {
  if (!Array.isArray(candles) || candles.length < 2 || !positive(days)) return null;
  const period = days * DAY;
  const last = candles[candles.length - 1].t;
  let windows = 0, held = 0;
  for (let i = 0; i < candles.length && candles[i].t + period <= last; i++) {
    const lo = candles[i].close * (1 - downPct / 100);
    const hi = candles[i].close * (1 + upPct / 100);
    let ok = true;
    // The position opens at candle i's close; candle j is inside the period when it starts ≤ `period` later
    for (let j = i + 1; j < candles.length && candles[j].t - candles[i].t <= period; j++) {
      if (candles[j].low < lo || candles[j].high > hi) { ok = false; break; }
    }
    windows++;
    if (ok) held++;
  }
  return windows ? { held, windows, pct: (held / windows) * 100 } : null;
}

/**
 * Volume per day traded at prices inside a range, over the last `days` of candles (pure). A candle
 * counts in proportion to how much of its low–high span (in log price) lies in the range; a candle
 * with no span counts whole or not at all. Volume is in the candles' unit (History.volumeMint).
 * Candles left out for having no trades count as zero volume.
 * @param {Candle[]} candles  oldest first
 * @param {number} stepSeconds
 * @param {PriceRange | null} range  null = the full range (all volume)
 * @param {number} [days]
 * @returns {{ inRange: number, all: number, days: number } | null}
 */
export function volumeInRange(candles, stepSeconds, range, days = 7) {
  if (!Array.isArray(candles) || !candles.length || !positive(stepSeconds) || !positive(days)) return null;
  const end = candles[candles.length - 1].t + stepSeconds;
  const from = Math.max(candles[0].t, end - days * DAY);
  let inRange = 0, all = 0;
  for (const c of candles) {
    if (c.t < from) continue;
    all += c.volume;
    if (!range) { inRange += c.volume; continue; }
    const lo = Math.max(c.low, range.lower), hi = Math.min(c.high, range.upper);
    if (hi < lo) continue;
    inRange += c.high > c.low ? c.volume * (Math.log(hi / lo) / Math.log(c.high / c.low)) : c.volume;
  }
  const span = (end - from) / DAY;
  return { inRange: inRange / span, all: all / span, days: span };
}

/**
 * The pool's liquidity in a bin range, valued in Y (pure): Σ x × the bin's price + y, whole tokens.
 * Only the bins in `bins` are counted (poolLiveBins reads the bin arrays near the active bin), so for a
 * very wide range this can be short, and the fee estimate then too high.
 * @param {LiveBin[]} bins  raw amounts
 * @param {number} activeId
 * @param {number} binStep
 * @param {number} price  the active bin's price, Y per X in whole tokens
 * @param {number} xDecimals
 * @param {number} yDecimals
 * @param {number} fromId
 * @param {number} toId
 */
export function poolValueInRange(bins, activeId, binStep, price, xDecimals, yDecimals, fromId, toId) {
  if (!Array.isArray(bins) || !positive(price)) return null;
  const xScale = Math.pow(10, -xDecimals), yScale = Math.pow(10, -yDecimals);
  let value = 0;
  for (const b of bins) {
    if (b.id < fromId || b.id > toId) continue;
    value += b.x * xScale * price * Math.pow(1 + binStep / 10_000, b.id - activeId) + b.y * yScale;
  }
  return value;
}

/**
 * Your share of the liquidity once you add yours (pure): amount / (pool + amount). Any one unit.
 * @param {number} amount
 * @param {number} pool
 */
export function liquidityShare(amount, pool) {
  return positive(amount) && pool >= 0 && Number.isFinite(pool) ? amount / (pool + amount) : null;
}

/**
 * Fees you would earn per day (pure): volume in range × base fee × your share, less the protocol's cut.
 * Dynamic fees are left out, so on a busy day this is low. Same unit as the volume.
 * @param {number} volumePerDay
 * @param {number} baseFeePct  e.g. 0.15 for 0.15%
 * @param {number} share  0–1
 * @param {number} [protocolFeePct]  the part of fees the protocol keeps, e.g. 5
 */
export function feesPerDay(volumePerDay, baseFeePct, share, protocolFeePct = 0) {
  if (!(volumePerDay >= 0) || !(baseFeePct >= 0) || !(share >= 0)) return null;
  return volumePerDay * (baseFeePct / 100) * (1 - protocolFeePct / 100) * share;
}

/**
 * A Spot position's worth at each range edge versus holding the tokens it was made from (pure), all in Y.
 * The deposit `amountY` is spread as equal value per bin at today's price: bins below the active one
 * hold Y, bins above hold X, the active bin half of each. As the price falls to the lower edge every
 * Y bin is bought into X at its own price; as it rises to the upper edge every X bin is sold for Y.
 * ilPct = value / hold − 1, in %: what the position lost against simply holding (before fees).
 * @param {number} price
 * @param {number} binStep
 * @param {number} below  bins below the active bin
 * @param {number} above  bins above it
 * @param {number} amountY  the deposit, valued in Y
 */
export function spotEdgeValues(price, binStep, below, above, amountY) {
  if (!positive(price) || !positive(binStep) || !positive(amountY) || !(below >= 0) || !(above >= 0)) return null;
  const g = 1 + binStep / 10_000;
  const v = amountY / (below + above + 1);
  const x0 = (above * v + v / 2) / price;   // X held at the start
  const y0 = below * v + v / 2;             // Y held at the start

  // Down to the lower edge: the active bin's Y and every Y bin turn into X
  let xAtLower = x0 + v / 2 / price;
  for (let k = 1; k <= below; k++) xAtLower += v / (price * Math.pow(g, -k));
  // Up to the upper edge: the active bin's X and every X bin turn into Y
  let yAtUpper = y0 + v / 2;
  for (let k = 1; k <= above; k++) yAtUpper += (v / price) * price * Math.pow(g, k);

  const edge = (at, value) => {
    const hold = x0 * at + y0;
    return { price: at, value, hold, ilPct: (value / hold - 1) * 100 };
  };
  const lower = price * Math.pow(g, -below), upper = price * Math.pow(g, above);
  return { x0, y0, lower: edge(lower, xAtLower * lower), upper: edge(upper, yAtUpper) };
}

// Linear interpolation between ranks (the usual "type 7" percentile)
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/**
 * Trade sizes from the last 24 h of trades (pure): median and 90th percentile in USD, and Y's USD price
 * read off the trades themselves (median of usd / Y amount), to turn a USD size into Y.
 * @param {Trade[] | null} trades
 * @param {string} yMint
 */
export function tradeSizes(trades, yMint) {
  if (!Array.isArray(trades) || !trades.length) return null;
  const usd = trades.map((t) => t.usd).filter(positive).sort((a, b) => a - b);
  const yUsd = trades
    .map((t) => (t.fromMint === yMint ? t.usd / t.fromAmount : t.toMint === yMint ? t.usd / t.toAmount : NaN))
    .filter(positive).sort((a, b) => a - b);
  if (!usd.length) return null;
  return { count: usd.length, medianUsd: percentile(usd, 0.5), p90Usd: percentile(usd, 0.9), yUsd: percentile(yUsd, 0.5) };
}

/**
 * How many bins a trade of `sizeY` (valued in Y) moves the price (pure). A buy of X takes X from the
 * active bin upward, a sell takes Y from it downward; empty bins on the way are crossed too. The price
 * ends in the bin where the trade runs out: the answer is that bin's distance from the active one.
 * exhausted: the bins read ran out before the trade did, so the move is at least `bins`.
 * @param {LiveBin[]} bins  raw amounts
 * @param {number} activeId
 * @param {number} binStep
 * @param {number} price  the active bin's price, Y per X in whole tokens
 * @param {number} xDecimals
 * @param {number} yDecimals
 * @param {number} sizeY
 * @param {"up" | "down"} direction
 */
export function binsMoved(bins, activeId, binStep, price, xDecimals, yDecimals, sizeY, direction) {
  if (!Array.isArray(bins) || !positive(price) || !positive(sizeY)) return null;
  const up = direction === "up";
  const side = bins
    .filter((b) => (up ? b.id >= activeId && b.x > 0 : b.id <= activeId && b.y > 0))
    .sort((a, b) => (up ? a.id - b.id : b.id - a.id));
  let left = sizeY;
  for (const b of side) {
    left -= up
      ? b.x * Math.pow(10, -xDecimals) * price * Math.pow(1 + binStep / 10_000, b.id - activeId)
      : b.y * Math.pow(10, -yDecimals);
    if (left <= 0) return { bins: Math.abs(b.id - activeId), exhausted: false };
  }
  return { bins: side.length ? Math.abs(side[side.length - 1].id - activeId) : 0, exhausted: true };
}

/**
 * Every number the planner shows for one pool and one set of inputs (pure).
 * data: lpPlannerData's answer. inputs.amountY: the deposit valued in Y; days: 1, 7 or 30;
 * confidence: 80 or 95; range: a manual { downPct, upPct } in place of the suggested one.
 * DAMM v2 pools have no bins: they get volatility and a full-range fee estimate only. A part that
 * can't be worked out is null and its reason is in `notes`.
 * @param {any} data
 * @param {{ amountY: number, days: number, confidence: 80 | 95, range?: { downPct: number, upPct: number } | null, protocolFeePct?: number }} inputs
 */
export function lpPlan(data, { amountY, days, confidence, range: manual = null, protocolFeePct = 0 }) {
  /** @type {string[]} */
  const notes = [];
  const hist = data.hour?.enough ? { ...data.hour, step: 3600 } : data.day?.enough ? { ...data.day, step: DAY } : null;
  if (!hist) notes.push("history");
  const vol = hist ? volatility(hist.candles, hist.step) : null;
  const trades = tradeSizes(data.trades, data.tokenY?.mint);
  if (!trades) notes.push("trades");
  const dlmm = data.type === "DLMM";
  const price = data.price;

  // Fees for the full range (DAMM v2): your share of the pool's TVL, both in USD
  const fullRangeFees = () => {
    const volume = hist ? volumeInRange(hist.candles, hist.step, null) : null;
    const amountUsd = trades?.yUsd ? amountY * trades.yUsd : null;
    const share = amountUsd != null && data.tvlUsd != null ? liquidityShare(amountUsd, data.tvlUsd) : null;
    if (share == null) notes.push("share");
    const fees = volume && share != null ? feesPerDay(volume.all, data.baseFeePct, share, protocolFeePct) : null;
    return { volume, share, fees };
  };

  if (!dlmm) {
    const { volume, share, fees } = fullRangeFees();
    return { type: data.type, vol, range: null, quickFill: null, bins: null, timeInRange: null, volume, share,
      feesPerDay: fees, feesPctPerDay: fees != null && amountY > 0 ? (fees / amountY) * 100 : null,
      edges: null, trades, moves: null, notes };
  }

  const range = manual
    ? rangeFromPercents(price, manual.downPct, manual.upPct)
    : vol ? suggestedRange(price, vol.perDay, days, confidence) : null;
  if (!range) notes.push("range");
  const bins = range && data.binStep ? rangeBins(price, range, data.binStep) : null;
  const held = range && hist ? timeInRange(hist.candles, range.downPct, range.upPct, days) : null;
  if (range && hist && !held) notes.push("timeInRange");
  const volume = range && hist ? volumeInRange(hist.candles, hist.step, range) : null;

  const { tokenX, tokenY } = data;
  const canValue = data.liveBins && bins && tokenX?.decimals != null && tokenY?.decimals != null && data.activeBinId != null;
  const pool = canValue
    ? poolValueInRange(data.liveBins, data.activeBinId, data.binStep, price, tokenX.decimals, tokenY.decimals,
      data.activeBinId - bins.below, data.activeBinId + bins.above)
    : null;
  const share = pool != null ? liquidityShare(amountY, pool) : null;
  if (share == null) notes.push("share");
  const fees = volume && share != null ? feesPerDay(volume.inRange, data.baseFeePct, share, protocolFeePct) : null;
  const edges = bins ? spotEdgeValues(price, data.binStep, bins.below, bins.above, amountY) : null;

  const move = (usd) => (canValue && trades?.yUsd && usd
    ? {
      up: binsMoved(data.liveBins, data.activeBinId, data.binStep, price, tokenX.decimals, tokenY.decimals, usd / trades.yUsd, "up"),
      down: binsMoved(data.liveBins, data.activeBinId, data.binStep, price, tokenX.decimals, tokenY.decimals, usd / trades.yUsd, "down"),
    }
    : null);

  return {
    type: data.type, vol, range, quickFill: toQuickFill(range), bins, timeInRange: held, volume, share,
    feesPerDay: fees, feesPctPerDay: fees != null && amountY > 0 ? (fees / amountY) * 100 : null,
    edges, trades, moves: trades ? { median: move(trades.medianUsd), p90: move(trades.p90Usd) } : null, notes,
  };
}
