/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: LP Planner data (new feature, built from
   1 Dec 2026 for the CoinGecko hackathon)
   Gathers everything the planner needs for one Meteora pool:
   - CoinGecko (through the proxy): hourly candles (~6 weeks), daily
     candles (longer history) and the last 24 h of trades;
   - Meteora's Data API: the two tokens, their decimals, base fee and
     bin step;
   - Solana RPC (DLMM only): the active bin and the liquidity around it.
   The sources load in parallel and each may fail alone: the answer
   lists the parts it is missing instead of failing whole.
   Prices are turned the pool's way: Y per X, the unit a DLMM bin
   price is in. CoinGecko's "base" token may be either side, so its
   candles are flipped when it is Y. Young pools with too few candles
   get enough: false, so the planner shows "not enough history"
   instead of a number.
   This module holds no planner math (ranges, IL, fee estimates):
   that comes with the planner's UI.
   ────────────────────────────────────────────────────────────── */

import { poolOhlcv, poolTrades } from "./coingecko.js";
import { datapiPool } from "./pools.js";
import { poolLiveBins } from "./bins.js";
import { meteoraData } from "./parse.js";

// Fewer candles than this and the planner says "not enough history": one day of hours, one week of days
const MIN_CANDLES = Object.freeze({ hour: 24, day: 7 });

/**
 * @typedef {import("./coingecko.js").Candle} Candle
 * @typedef {import("./coingecko.js").Ohlcv} Ohlcv
 * @typedef {import("./coingecko.js").Trade} Trade
 * @typedef {import("./bins.js").LiveBins} LiveBins
 * @typedef {{ mint: string, symbol: string, decimals: number | null }} PlannerToken
 * @typedef {{ candles: Candle[], count: number, need: number, enough: boolean, flipped: boolean, volumeMint: string | null }} History
 */

/**
 * Candles priced as Y per X (pure). CoinGecko prices its base token in its quote token; when the base
 * is the pool's Y token each price is inverted (and high/low swap). null when CoinGecko's tokens aren't
 * this pool's X and Y, or the prices are in USD (then they are no bin price).
 * @param {Ohlcv | null} ohlcv
 * @param {string} xMint
 * @param {string} yMint
 * @returns {{ candles: Candle[], flipped: boolean, volumeMint: string | null } | null}
 */
export function orientCandles(ohlcv, xMint, yMint) {
  if (!ohlcv || ohlcv.currency !== "token") return null;
  if (ohlcv.base === xMint && ohlcv.quote === yMint) {
    return { candles: ohlcv.candles, flipped: false, volumeMint: yMint };
  }
  if (ohlcv.base === yMint && ohlcv.quote === xMint) {
    const candles = ohlcv.candles.map((c) => ({
      t: c.t, open: 1 / c.open, high: 1 / c.low, low: 1 / c.high, close: 1 / c.close, volume: c.volume,
    }));
    return { candles, flipped: true, volumeMint: xMint };
  }
  return null;
}

/**
 * One timeframe's history for the planner (pure), or null when the candles couldn't be turned the
 * pool's way. enough: false means "not enough history" (fewer than MIN_CANDLES candles).
 * @param {Ohlcv | null} ohlcv
 * @param {"hour" | "day"} timeframe
 * @param {string} xMint
 * @param {string} yMint
 * @returns {History | null}
 */
export function plannerHistory(ohlcv, timeframe, xMint, yMint) {
  const oriented = orientCandles(ohlcv, xMint, yMint);
  if (!oriented) return null;
  const need = MIN_CANDLES[timeframe];
  const count = oriented.candles.length;
  return { ...oriented, count, need, enough: count >= need };
}

/**
 * A DLMM bin's price as Y per X in whole tokens (pure): (1 + binStep / 10,000)^binId, scaled by the
 * tokens' decimals. null when an input is missing.
 * @param {number} binId
 * @param {number} binStep
 * @param {number | null} xDecimals
 * @param {number | null} yDecimals
 */
export function binPrice(binId, binStep, xDecimals, yDecimals) {
  if (!Number.isInteger(binId) || !(binStep > 0) || xDecimals == null || yDecimals == null) return null;
  const price = Math.pow(1 + binStep / 10_000, binId) * Math.pow(10, xDecimals - yDecimals);
  return Number.isFinite(price) && price > 0 ? price : null;
}

const plannerToken = (t) => (t?.address
  ? { mint: String(t.address), symbol: String(t.symbol || ""), decimals: Number.isInteger(t.decimals) ? t.decimals : null }
  : null);

/**
 * Everything the planner needs, from the parts the sources returned (pure, so it can be checked
 * against saved answers). A part that is undefined failed to load; null means its source doesn't know
 * the pool. `missing` names the parts the planner has to do without.
 * @param {{ type: "DLMM" | "DAMM v2", address: string, meteora?: any, hour?: Ohlcv | null,
 *           day?: Ohlcv | null, trades?: Trade[] | null, bins?: LiveBins | null }} parts
 */
export function combinePlannerData({ type, address, meteora, hour, day, trades, bins }) {
  /** @type {string[]} */
  const missing = [];
  const note = (name, value) => { if (value == null) missing.push(name); };
  note("meteora", meteora);
  note("hour", hour);
  note("day", day);
  note("trades", trades);
  if (type === "DLMM") note("bins", bins);

  const tokenX = plannerToken(meteora?.token_x);
  const tokenY = plannerToken(meteora?.token_y);
  const m = meteora ? meteoraData(meteora, type) : null;
  // The pool account is the truth for the bin step; the Data API's is the fallback
  const binStep = bins?.binStep ?? m?.binStep ?? null;

  const history = (ohlcv, timeframe) => (tokenX && tokenY ? plannerHistory(ohlcv ?? null, timeframe, tokenX.mint, tokenY.mint) : null);
  const activePrice = bins && tokenX && tokenY ? binPrice(bins.activeId, bins.binStep, tokenX.decimals, tokenY.decimals) : null;

  return {
    address,
    type,
    tokenX,
    tokenY,
    baseFeePct: m?.baseFeePct ?? null,
    binStep,
    tvlUsd: m?.tvl ?? null,
    // Y per X now: the active bin's price (DLMM), else Meteora's current price
    price: activePrice ?? (meteora ? (Number(meteora.current_price) > 0 ? Number(meteora.current_price) : null) : null),
    activeBinId: bins?.activeId ?? null,
    liveBins: bins?.bins ?? null,
    hour: history(hour, "hour"),
    day: history(day, "day"),
    trades: trades ?? null,
    missing,
  };
}

// undefined when the part failed, so combinePlannerData can tell failure from "not known"
const settle = (promise) => promise.then((v) => v, () => undefined);

/**
 * #7 + #8 + Meteora + RPC for one pool, loaded in parallel. Never rejects: what failed is in `missing`.
 * Candles are kept 5 min, trades 30 s, live bins 10 s (see coingecko.js and bins.js).
 * @param {"DLMM" | "DAMM v2"} type
 * @param {string} address
 */
export async function lpPlannerData(type, address) {
  const [meteora, hour, day, trades, bins] = await Promise.all([
    settle(datapiPool(type, address)),
    settle(poolOhlcv(address, "hour")),
    settle(poolOhlcv(address, "day")),
    settle(poolTrades(address)),
    type === "DLMM" ? settle(poolLiveBins(address)) : Promise.resolve(null),
  ]);
  return combinePlannerData({ type, address, meteora, hour, day, trades, bins });
}
