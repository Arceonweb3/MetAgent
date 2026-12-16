// Open limit orders across Meteora DLMM & DLMM Pro for a wallet
import { DLMM_API, DLMM_PRO_API, toFiniteNumber as num } from "../shared/protocol.js";
import { meteoraPoolUrl } from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { TIMEOUTS, fetchJson, mapLimit } from "./http.js";
import { createCache } from "./cache.js";
import { int, str, tokenOf } from "./wallet/request.js";

const LO_PAGE_SIZE = 100;
const OPEN_LO_POOL_PAGES = 5;
const OPEN_LO_ORDER_PAGES = 5;
const LO_CONCURRENCY = 4;
const SOURCES = /** @type {const} */ ([["DLMM", DLMM_API], ["DLMM Pro", DLMM_PRO_API]]);

const cache = createCache({ ttl: (v) => (v?.failed?.length ? 0 : 30_000), max: 60 });

const sumDefined = (...vals) => {
  const known = vals.filter((v) => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

const clampPct = (v) => (v == null ? null : Math.min(100, Math.max(0, v)));

async function fetchLoJson(url) {
  const json = await fetchJson(url, { timeout: TIMEOUTS.walletLp });
  if (json == null || typeof json !== "object") throw new Error("No answer");
  return json;
}

/** @param {any} row @param {any} pool @param {"DLMM" | "DLMM Pro"} protocol @param {{ activePrice?: any }} [opts] */
export function limitOrderPosition(row, pool, protocol, { activePrice = null } = {}) {
  const isPro = protocol === "DLMM Pro";
  const poolAddr = str(pool?.pool_address);
  const x = tokenOf(pool?.token_x_mint, pool?.token_x), y = tokenOf(pool?.token_y_mint, pool?.token_y);
  const isAsk = row?.is_ask_side === true;
  const inputSymbol = str(row?.input_token) || (isAsk ? x.symbol : y.symbol);
  const outputSymbol = str(row?.output_token) || (isAsk ? y.symbol : x.symbol);

  const depositAmount = num(row?.input_amount), expectedOutput = num(row?.output_amount_expected);
  const depositUsd = num(row?.input_amount_usd), depositSol = num(row?.input_amount_sol);
  const unfilledAmount = num(row?.total_unfilled_amount);
  const unfilledUsd = num(row?.total_unfilled_amount_usd), unfilledSol = num(row?.total_unfilled_amount_sol);
  const filledAmount = num(row?.total_filled_amount);
  const filledUsd = num(row?.total_filled_amount_usd), filledSol = num(row?.total_filled_amount_sol);

  const unclaimedUsd = num(isPro ? row?.total_fee_usd : row?.total_bonus_usd);
  const unclaimedSol = num(isPro ? row?.total_fee_sol : row?.total_bonus_sol);
  const feeX = num(isPro ? row?.total_fee_x : row?.total_bonus_x);
  const feeY = num(isPro ? row?.total_fee_y : row?.total_bonus_y);

  const valueUsd = sumDefined(unfilledUsd, filledUsd, unclaimedUsd);
  const valueSol = sumDefined(unfilledSol, filledSol, unclaimedSol);

  const filledPct = clampPct(num(row?.filled_pct));
  const points = Array.isArray(isPro ? row?.tick_distribution : row?.bin_distribution)
    ? (isPro ? row.tick_distribution : row.bin_distribution)
    : [];
  const allFulfilled = points.length > 0 && points.every((pt) => pt?.fill_status === "fulfilled");
  const fillStatus = allFulfilled || (filledPct != null && filledPct >= 99.95)
    ? "filled"
    : filledPct != null && filledPct > 0
      ? "partial"
      : "open";

  return {
    address: str(row?.limit_order_address),
    pool: poolAddr,
    type: "Limit Orders",
    protocol,
    name: `${x.symbol} / ${y.symbol}`,
    mintX: x.mint,
    mintY: y.mint,
    status: "open",
    createdAt: int(row?.opened_at),
    meteoraUrl: meteoraPoolUrl(protocol, poolAddr),
    isAsk,
    inputSymbol,
    outputSymbol,
    depositAmount,
    expectedOutput,
    depositUsd,
    depositSol,
    unfilledAmount,
    unfilledUsd,
    unfilledSol,
    filledAmount,
    filledUsd,
    filledSol,
    filledPct,
    fillStatus,
    unclaimedUsd,
    unclaimedSol,
    feeX,
    feeY,
    valueUsd,
    valueSol,
    pnlUsd: num(row?.unrealized_pnl_usd),
    pnlPct: num(row?.unrealized_pnl_pct_usd),
    pnlSol: num(row?.unrealized_pnl_sol),
    pnlSolPct: num(row?.unrealized_pnl_pct_sol),
    minPrice: num(row?.lower_pool_price),
    maxPrice: num(row?.upper_pool_price),
    activePrice: num(activePrice),
    nearestUnfilledPrice: num(isPro ? row?.nearest_unfilled_tick_price : row?.nearest_unfilled_bin_price),
    binStep: num(isPro ? pool?.tick_spacing : pool?.bin_step),
    baseFeePct: num(pool?.base_fee),
    fee24hPct: null,
  };
}

async function fetchSourceOrders(wallet, protocol, api) {
  let scanCapped = false;
  const poolsUrl = (page) => `${api}/wallets/${wallet}/limit_orders/open/pools?page=${page}&page_size=${LO_PAGE_SIZE}`;
  const first = await fetchLoJson(poolsUrl(1));
  const totalPages = num(first.pages) ?? 0;
  if (totalPages > OPEN_LO_POOL_PAGES) scanCapped = true;
  const extraPages = totalPages > 1 ? Array.from({ length: Math.min(totalPages, OPEN_LO_POOL_PAGES) - 1 }, (_, i) => i + 2) : [];
  const restPools = extraPages.length ? await Promise.all(extraPages.map((p) => fetchLoJson(poolsUrl(p)))) : [];

  const summaries = new Map();
  for (const page of [first, ...restPools]) {
    for (const item of Array.isArray(page.data) ? page.data : []) {
      const addr = item?.pool?.pool_address;
      if (isPublicKey(addr) && !summaries.has(addr)) summaries.set(addr, item);
    }
  }

  /** @type {any[]} */
  const orders = [];
  await mapLimit([...summaries.entries()], LO_CONCURRENCY, async ([poolAddr, summary]) => {
    const ordersUrl = (page) => `${api}/wallets/${wallet}/limit_orders/open/pools/${encodeURIComponent(poolAddr)}?page=${page}&page_size=${LO_PAGE_SIZE}`;
    const p1 = await fetchLoJson(ordersUrl(1));
    const orderPages = num(p1.pages) ?? 0;
    if (orderPages > OPEN_LO_ORDER_PAGES) scanCapped = true;
    const more = orderPages > 1 ? Array.from({ length: Math.min(orderPages, OPEN_LO_ORDER_PAGES) - 1 }, (_, i) => i + 2) : [];
    const restOrders = more.length ? await Promise.all(more.map((p) => fetchLoJson(ordersUrl(p)))) : [];
    for (const resp of [p1, ...restOrders]) {
      const poolInfo = resp.pool || summary.pool;
      for (const row of Array.isArray(resp.data) ? resp.data : []) {
        const mapped = limitOrderPosition(row, poolInfo, protocol, { activePrice: resp.current_pool_price });
        if (isPublicKey(mapped.address)) orders.push(mapped);
      }
    }
  });
  return { orders, scanCapped };
}

/** @param {string} wallet @param {{ fresh?: boolean }} [opts] */
export async function walletLimitOrders(wallet, { fresh = false } = {}) {
  if (fresh) cache.delete(wallet);
  return cache.load(wallet, async () => {
    const results = await Promise.all(SOURCES.map(async ([protocol, api]) => {
      try { return { ok: true, protocol, ...(await fetchSourceOrders(wallet, protocol, api)) }; }
      catch { return { ok: false, protocol, orders: [], scanCapped: false }; }
    }));

    const seen = new Set();
    /** @type {any[]} */ const orders = [];
    /** @type {string[]} */ const failedSources = [];
    let scanCapped = false;

    for (const r of results) {
      if (!r.ok) { failedSources.push(r.protocol); continue; }
      if (r.scanCapped) scanCapped = true;
      for (const o of r.orders) {
        if (!seen.has(o.address)) { seen.add(o.address); orders.push(o); }
      }
    }
    orders.sort((a, b) => (b.valueUsd ?? -Infinity) - (a.valueUsd ?? -Infinity));

    const failed = failedSources.length === SOURCES.length
      ? ["Limit Orders"]
      : failedSources.map((s) => `${s} limit orders`);
    return { success: true, orders, failed, scanCapped };
  });
}
