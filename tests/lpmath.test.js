// LP Planner math (src/shared/lpmath.js), checked on the JUP/SOL answers saved on 4 Dec 2026 in
// tests/fixtures/coingecko/ (see tests/lpplanner.test.js) and on small made-up pools.
// The expected numbers were worked out apart from this code, from the raw fixture files:
//   Hourly closes, 72 candles in a row → 71 log returns, Σ r² / 71 steps → σ = 0.0081077 per hour,
//     × √24 = 0.0397195 per day. The 30 daily candles give 0.0401805 per day: the two agree.
//   Price now (bin 156, step 80): 0.003466115 SOL per JUP.
//   80% for 1 day: w = 1.28155 × 0.0397195 × √1 = 0.0509025 → 4.9629% below, 5.2220% above.
//   95% for 7 days: w = 1.95996 × 0.0397195 × √7 = 0.2059684 → 18.6141% below, 22.8714% above.
//   That 1-day range in bins of 0.8%: ln(1.0522/0.9504) / ln(1.008) = 12.776 bins wide; 7 below, 7 above.
//   Time in range: the 48 hourly starts with a full day after them; 35 held → 72.92%.
//   Volume: the sample has 3 days of candles → 22,911.15 SOL per day, 18,686.15 inside that range.
//   Trades: 24 sizes; median (12th and 13th: 4.0331 and 4.9419) = 4.4875 USD; 90th percentile
//     between the 21st and 22nd (51.8468 and 62.5742) at 0.7 = 59.3560 USD. SOL = 65.794 USD (median).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadBackground } from "./load.js";
import * as lp from "../src/shared/lpmath.js";

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/coingecko", name), "utf8"));
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} not within ${tolerance} of ${expected}`);

const POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const SOL = "So11111111111111111111111111111111111111112";
const PRICE = 0.003466115329527114; // bin 156 at step 80, SOL per JUP

const { bg } = loadBackground();
const OHLCV = fixture("jup-sol-ohlcv-token.json");
const HOUR = bg.parseOhlcv(OHLCV.hour, "hour", "token").candles;
const DAYS = bg.parseOhlcv(OHLCV.day, "day", "token").candles;
const TRADES = bg.parseTrades(fixture("jup-sol-trades.json"));

// ── Volatility ──

test("volatility of JUP/SOL: 0.81% an hour, 3.97% a day; daily candles agree", () => {
  const h = lp.volatility(HOUR, 3600);
  near(h.perStep, 0.008107702570869223, 1e-12, "per hour");
  near(h.perDay, 0.039719468569761926, 1e-12, "per day");
  assert.deepEqual([h.returns, h.steps], [71, 71]);
  near(lp.volatility(DAYS, 86400).perDay, 0.040180486935233135, 1e-12, "from daily candles");
});

test("a gap with no trades counts over its real length", () => {
  // closes 1 → e^0.1 (1 hour) → e^0.3 (2 hours later): σ² = (0.1² + 0.2²) / 3 hours
  const c = (t, close) => ({ t, open: close, high: close, low: close, close, volume: 0 });
  const v = lp.volatility([c(0, 1), c(3600, Math.exp(0.1)), c(3 * 3600, Math.exp(0.3))], 3600);
  near(v.perStep, Math.sqrt(0.05 / 3), 1e-12, "per hour");
  assert.deepEqual([v.returns, v.steps], [2, 3]);
  assert.equal(lp.volatility([c(0, 1)], 3600), null, "one candle has no return");
  assert.equal(lp.volatility(null, 3600), null);
});

// ── Suggested range and Quick Fill ──

test("suggested range: 80% for 1 day and 95% for 7 days", () => {
  const sigma = lp.volatility(HOUR, 3600).perDay;
  const day = lp.suggestedRange(PRICE, sigma, 1, 80);
  near(day.downPct, 4.962871756952403, 1e-9, "80% 1 d below");
  near(day.upPct, 5.222034639199506, 1e-9, "80% 1 d above");
  near(day.lower * day.upper, PRICE * PRICE, 1e-15, "symmetric in log price");
  const week = lp.suggestedRange(PRICE, sigma, 7, 95);
  near(week.downPct, 18.614118490963172, 1e-9, "95% 7 d below");
  near(week.upPct, 22.87143438864925, 1e-9, "95% 7 d above");
  assert.equal(lp.suggestedRange(PRICE, sigma, 1, /** @type {any} */ (90)), null, "only 80% and 95%");
});

test("Quick Fill gets the range rounded outward to 2 decimals, within 0–99 and 0–2000", () => {
  assert.deepEqual(lp.toQuickFill({ lower: 0, upper: 0, downPct: 4.962871756952403, upPct: 5.222034639199506 }),
    { rangeDown: "4.97", rangeUp: "5.23", clamped: false });
  assert.deepEqual(lp.toQuickFill({ lower: 0, upper: 0, downPct: 12.34, upPct: 0 }),
    { rangeDown: "12.34", rangeUp: "0", clamped: false }, "12.34 stays 12.34 despite floating point");
  assert.deepEqual(lp.toQuickFill({ lower: 0, upper: 0, downPct: 99.6, upPct: 2400 }),
    { rangeDown: "99", rangeUp: "2000", clamped: true });
  assert.equal(lp.toQuickFill({ lower: 1, upper: 1, downPct: 0, upPct: 0 }), null, "Quick Fill refuses 0 and 0");
  // Every value passes Quick Fill's own checks
  const qf = lp.toQuickFill(lp.suggestedRange(PRICE, 0.04, 30, 95));
  assert.match(qf.rangeDown, /^\d+(\.\d{1,2})?$/);
  assert.match(qf.rangeUp, /^\d+(\.\d{1,2})?$/);
});

test("a manual range in % becomes prices", () => {
  const r = lp.rangeFromPercents(2, 25, 50);
  assert.deepEqual(r, { lower: 1.5, upper: 3, downPct: 25, upPct: 50 });
  assert.equal(lp.rangeFromPercents(2, 100, 5), null, "100% below would be a price of 0");
});

// ── Bins ──

test("the 80% 1-day range is 12.8 bins of 0.8% wide: 7 below the active bin, 7 above", () => {
  const range = lp.suggestedRange(PRICE, lp.volatility(HOUR, 3600).perDay, 1, 80);
  const b = lp.rangeBins(PRICE, range, 80);
  near(b.exact, 12.776471729222353, 1e-9, "exact width");
  assert.deepEqual([b.below, b.above, b.total, b.positions, b.tooWide], [7, 7, 15, 1, false]);
});

test("a range over 1,400 bins is flagged as more than one position", () => {
  // step 1 (0.01%): ln 2 / ln 1.0001 = 6,931.8 → 6,932 below; ln 4 / ln 1.0001 = 13,863.6 → 13,864 above
  const b = lp.rangeBins(1, lp.rangeFromPercents(1, 50, 300), 1);
  assert.deepEqual([b.below, b.above, b.total, b.positions, b.tooWide], [6932, 13864, 20797, 15, true]);
  // exactly on a bin edge is not rounded up a bin: 1.01² above at step 100 is 2 bins
  assert.equal(lp.rangeBins(1, { lower: 1, upper: 1.0201, downPct: 0, upPct: 2.01 }, 100).above, 2);
});

// ── Time in range and volume ──

test("time in range: the 80% 1-day range held for a full day in 35 of 48 past starts", () => {
  const r = lp.suggestedRange(PRICE, lp.volatility(HOUR, 3600).perDay, 1, 80);
  const t = lp.timeInRange(HOUR, r.downPct, r.upPct, 1);
  assert.deepEqual([t.held, t.windows], [35, 48]);
  near(t.pct, 72.91666666666667, 1e-9, "share");
  assert.equal(lp.timeInRange(HOUR, r.downPct, r.upPct, 7), null, "3 days of candles can't test a week");
  const wide = lp.timeInRange(HOUR, 50, 100, 1);
  assert.equal(wide.held, wide.windows, "a range ±50% held every time");
});

test("volume in range: 22,911 SOL a day traded, 18,686 of it inside the 80% 1-day range", () => {
  const r = lp.suggestedRange(PRICE, lp.volatility(HOUR, 3600).perDay, 1, 80);
  const v = lp.volumeInRange(HOUR, 3600, r);
  assert.equal(v.days, 3, "the sample holds 3 days, fewer than the 7 asked for");
  near(v.all, 22911.154744911342, 1e-6, "all volume per day");
  near(v.inRange, 18686.147881977722, 1e-6, "in range per day");
  near(lp.volumeInRange(HOUR, 3600, null).inRange, v.all, 1e-9, "full range = all volume");
  // A candle spanning 1 → 4 with a range of 1 → 2 counts for ln 2 / ln 4 = half its volume
  const c = [{ t: 0, open: 1, high: 4, low: 1, close: 4, volume: 100 }];
  near(lp.volumeInRange(c, 86400, { lower: 1, upper: 2, downPct: 0, upPct: 0 }, 1).inRange, 50, 1e-9, "half");
});

// ── Liquidity, share and fees (a made-up pool: 1 Y per X, step 1%, no decimals) ──

const BINS = [
  { id: -2, x: 0, y: 100 }, { id: -1, x: 0, y: 100 }, { id: 0, x: 50, y: 50 },
  { id: 1, x: 100, y: 0 }, { id: 2, x: 100, y: 0 },
];

test("pool value in a bin range, your share and fees per day", () => {
  // bins −1..1: 100 + (50 × 1 + 50) + 100 × 1.01 = 301 Y
  near(lp.poolValueInRange(BINS, 0, 100, 1, 0, 0, -1, 1), 301, 1e-9, "value");
  assert.equal(lp.liquidityShare(100, 300), 0.25);
  assert.equal(lp.liquidityShare(0, 300), null);
  // 1,000 Y a day × 0.15% × 95% (protocol keeps 5%) × 10% share = 0.1425 Y
  near(lp.feesPerDay(1000, 0.15, 0.1, 5), 0.1425, 1e-12, "fees");
  near(lp.feesPerDay(1000, 0.15, 0.1), 0.15, 1e-12, "no protocol cut");
});

test("bins moved: a trade walks bin by bin and crosses empty ones", () => {
  // up: bin 0 holds 50 X = 50 Y, bin 1 holds 100 X = 101 Y → 120 Y ends in bin 1
  assert.deepEqual(lp.binsMoved(BINS, 0, 100, 1, 0, 0, 120, "up"), { bins: 1, exhausted: false });
  // 50 + 101 + 102.01 = 253.01 Y in all: 300 runs past what was read
  assert.deepEqual(lp.binsMoved(BINS, 0, 100, 1, 0, 0, 300, "up"), { bins: 2, exhausted: true });
  assert.deepEqual(lp.binsMoved(BINS, 0, 100, 1, 0, 0, 120, "down"), { bins: 1, exhausted: false });
  const gap = [{ id: 0, x: 0, y: 10 }, { id: -3, x: 0, y: 100 }];
  assert.deepEqual(lp.binsMoved(gap, 0, 100, 1, 0, 0, 50, "down"), { bins: 3, exhausted: false });
  assert.deepEqual(lp.binsMoved(gap, 0, 100, 1, 0, 0, 5, "down"), { bins: 0, exhausted: false }, "stays in the active bin");
});

// ── Value at the range edges (Spot) ──

test("Spot vs holding at each edge: 3 bins of 1 Y at price 1, step 1%", () => {
  // Start: 1.5 X and 1.5 Y. Down to 1/1.01: X = 1.5 + 0.5 + 1.01 = 3.01, worth 3.01/1.01 = 2.98020;
  // holding is worth 1.5/1.01 + 1.5 = 2.98515 → −0.1658%. Up to 1.01: Y = 1.5 + 0.5 + 1.01 = 3.01;
  // holding 1.5 × 1.01 + 1.5 = 3.015 → −0.1658% as well.
  const e = lp.spotEdgeValues(1, 100, 1, 1, 3);
  assert.deepEqual([e.x0, e.y0], [1.5, 1.5]);
  near(e.lower.price, 1 / 1.01, 1e-12, "lower edge");
  near(e.lower.value, 3.01 / 1.01, 1e-12, "value at lower");
  near(e.lower.hold, 1.5 / 1.01 + 1.5, 1e-12, "hold at lower");
  near(e.lower.ilPct, (3.01 / 1.01 / (1.5 / 1.01 + 1.5) - 1) * 100, 1e-9, "IL at lower");
  near(e.upper.value, 3.01, 1e-12, "value at upper");
  near(e.upper.ilPct, (3.01 / 3.015 - 1) * 100, 1e-9, "IL at upper");
  assert.ok(e.lower.ilPct < 0 && e.upper.ilPct < 0, "a position always trails holding at its edges");
  const wide = lp.spotEdgeValues(1, 100, 20, 20, 3);
  assert.ok(wide.lower.ilPct < e.lower.ilPct, "a wider range loses more by the time it reaches its edge");
});

// ── Trades ──

test("trade sizes of JUP/SOL: median 4.49 USD, 90th percentile 59.36 USD, SOL at 65.79 USD", () => {
  const t = lp.tradeSizes(TRADES, SOL);
  assert.equal(t.count, 24);
  near(t.medianUsd, 4.487521688058569, 1e-9, "median");
  near(t.p90Usd, 59.355978511229424, 1e-9, "p90");
  near(t.yUsd, 65.79414061582659, 1e-6, "SOL in USD");
  assert.equal(lp.tradeSizes([], SOL), null);
});

// ── The whole plan ──

const LIVE = { activeId: 156, binStep: 80, bins: [{ id: 155, x: 0, y: 5e9 }, { id: 156, x: 1e6, y: 1e9 }, { id: 157, x: 3e6, y: 0 }] };
const plannerData = (over = {}) => bg.combinePlannerData({
  type: "DLMM", address: POOL, meteora: fixture("meteora-jup-sol.json"),
  hour: bg.parseOhlcv(OHLCV.hour, "hour", "token"), day: bg.parseOhlcv(OHLCV.day, "day", "token"),
  trades: TRADES, bins: LIVE, ...over,
});

test("lpPlan for a DLMM pool puts the parts together", () => {
  const p = lp.lpPlan(plannerData(), { amountY: 10, days: 1, confidence: 80, protocolFeePct: 5 });
  assert.deepEqual(p.notes, []);
  near(p.range.downPct, 4.962871756952403, 1e-9, "range");
  assert.deepEqual(p.quickFill, { rangeDown: "4.97", rangeUp: "5.23", clamped: false });
  assert.deepEqual([p.bins.below, p.bins.above, p.timeInRange.held, p.timeInRange.windows], [7, 7, 35, 48]);
  // bins 149–163 hold 5 + (1 × price + 1) + 3 × price × 1.008 SOL
  const pool = 5 + PRICE + 1 + 3 * PRICE * 1.008;
  near(p.share, 10 / (pool + 10), 1e-9, "share");
  near(p.feesPerDay, 18686.147881977722 * 0.0015 * 0.95 * p.share, 1e-6, "fees");
  near(p.feesPctPerDay, (p.feesPerDay / 10) * 100, 1e-9, "fees as % of the deposit");
  assert.ok(p.edges.lower.ilPct < 0 && p.edges.upper.ilPct < 0);
  // A median trade of 4.49 USD = 0.068 SOL: the active bin holds 1 SOL, so the price stays put
  assert.deepEqual(p.moves.median.down, { bins: 0, exhausted: false });
});

test("lpPlan with a manual range, and with nothing to go on", () => {
  const manual = lp.lpPlan(plannerData(), { amountY: 10, days: 7, confidence: 95, range: { downPct: 10, upPct: 20 } });
  assert.deepEqual(manual.quickFill, { rangeDown: "10", rangeUp: "20", clamped: false });
  assert.ok(manual.notes.includes("timeInRange"), "3 days of candles can't test a week");

  const young = lp.lpPlan(plannerData({ hour: null, day: null, trades: null, bins: null }), { amountY: 10, days: 1, confidence: 80 });
  assert.deepEqual(young.notes, ["history", "trades", "range", "share"]);
  assert.deepEqual([young.vol, young.range, young.bins, young.feesPerDay, young.moves], [null, null, null, null, null]);
});

test("lpPlan for a DAMM v2 pool: volatility and a full-range fee estimate only", () => {
  const data = { ...plannerData({ bins: null }), type: "DAMM v2" };
  const p = lp.lpPlan(data, { amountY: 10, days: 1, confidence: 80 });
  assert.deepEqual([p.range, p.quickFill, p.bins, p.timeInRange, p.edges, p.moves], [null, null, null, null, null, null]);
  near(p.vol.perDay, 0.039719468569761926, 1e-12, "volatility");
  // 10 SOL × 65.79 USD against the pool's 1,548,332 USD TVL
  const usd = 10 * p.trades.yUsd;
  near(p.share, usd / (data.tvlUsd + usd), 1e-12, "share of TVL");
  near(p.feesPerDay, 22911.154744911342 * 0.0015 * p.share, 1e-6, "fees on all volume");
});
