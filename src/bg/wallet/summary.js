// Wallet LP summary & unfiltered all-time totals
import { DLMM_API, DLMM_PRO_API, DAMM_API, toFiniteNumber as num, sleep } from "../../shared/protocol.js";
import { mapLimit } from "../http.js";
import { FEE_LIST_SIZE, FEE_LIST_PAGES, PRO_LIST_SIZE, DAMM_FEE_DAYS, DAY, MAX_DAYS, walletConfig, int, str, usdOf, solOf, unfiltered } from "./request.js";
import { fetchAnswer, get, frontier } from "./streams.js";

const FEE_LIST_CONCURRENCY = 4;
const FEES_STILL_LOADING = Symbol("fees_still_loading");

const addUp = (rows, value) => {
  const values = rows.map(value);
  return values.every((v) => v != null) ? values.reduce((a, b) => a + b, 0) : null;
};

const allThree = (a, b, c) => (a == null || b == null || c == null ? null : a + b + c);

async function dlmmProClosedTotals(q) {
  return (q.proTotals ??= (async () => {
    const url = (page) => `${DLMM_PRO_API}/wallets/${q.wallet}/positions/pools?status=closed&page=${page}&page_size=${PRO_LIST_SIZE}`;
    const first = await fetchAnswer(url(1));
    const pages = num(first.pages) ?? 0;
    if (pages > FEE_LIST_PAGES) throw new Error("Too many pools to add up");
    const rest = new Array(Math.max(0, pages - 1));
    await mapLimit(Array.from({ length: rest.length }, (_, i) => i), FEE_LIST_CONCURRENCY, async (i) => { rest[i] = await fetchAnswer(url(i + 2)); });
    const pools = new Map();
    for (const data of [first, ...rest]) for (const item of Array.isArray(data.data) ? data.data : []) pools.set(str(item?.pool_address), item);
    const rows = [...pools.values()];
    return {
      count: rows.reduce((n, r) => n + (int(r.positions_closed) || 0), 0),
      pnlUsd: addUp(rows, (r) => num(r.pnl_usd)),
      pnlSol: addUp(rows, (r) => num(r.pnl_sol)),
      depositUsd: addUp(rows, (r) => num(r.all_time_deposits?.total?.usd)),
      depositSol: addUp(rows, (r) => num(r.all_time_deposits?.total?.sol)),
      feesUsd: addUp(rows, (r) => num(r.all_time_fees?.total?.usd)),
      feesSol: addUp(rows, (r) => num(r.all_time_fees?.total?.sol)),
    };
  })());
}

export function allTimeClosed(q) {
  const w = q.wallet;
  return Promise.all([
    get(q, `${DLMM_API}/portfolio/total?user=${w}`).catch(() => null),
    dlmmProClosedTotals(q).catch(() => null),
    get(q, `${DAMM_API}/wallets/${w}/total`).catch(() => null),
  ]).then(([dlmm, pro, damm]) => ({
    count: allThree(int(dlmm?.totalClosedPositions), pro?.count, int(damm?.total_closed_positions)),
    pnlUsd: allThree(num(dlmm?.totalPnlUsd), pro?.pnlUsd, num(damm?.total_pnl_usd)),
    pnlSol: allThree(num(dlmm?.totalPnlSol), pro?.pnlSol, num(damm?.total_pnl_sol)),
  }));
}

async function dlmmClosedTotals(q) {
  const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${FEE_LIST_SIZE}&days_back=${MAX_DAYS}`;
  const first = await fetchAnswer(url(1));
  const pages = first.hasNext === true ? Math.ceil((num(first.totalCount) || 0) / (num(first.pageSize) || FEE_LIST_SIZE)) : 1;
  if (first.hasNext === true && pages <= 1) throw new Error("No usable total");
  if (pages > FEE_LIST_PAGES) throw new Error("Too many pools to add up");
  const rest = new Array(Math.max(0, pages - 1));
  await mapLimit(Array.from({ length: rest.length }, (_, i) => i), FEE_LIST_CONCURRENCY, async (i) => { rest[i] = await fetchAnswer(url(i + 2)); });
  const pools = new Map();
  for (const data of [first, ...rest]) for (const item of Array.isArray(data.pools) ? data.pools : []) pools.set(str(item?.poolAddress), item);
  const rows = [...pools.values()];
  return {
    count: int(first.totalPositions),
    depositUsd: addUp(rows, (r) => num(r.totalDeposit)),
    depositSol: addUp(rows, (r) => num(r.totalDepositSol)),
    feesUsd: addUp(rows, (r) => num(r.totalFee)),
    feesSol: addUp(rows, (r) => num(r.totalFeeSol)),
  };
}

async function dammClosedTotals(q) {
  const rows = new Map(), startTime = q.startedAt - DAMM_FEE_DAYS * DAY;
  let cursor = null;
  for (let n = 0; n < FEE_LIST_PAGES; n++) {
    let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${FEE_LIST_SIZE}&start_time=${startTime}`;
    if (cursor) url += `&next_cursor=${encodeURIComponent(cursor)}`;
    const data = await fetchAnswer(url);
    const list = Array.isArray(data.data) ? data.data : [];
    list.forEach((row) => rows.set(str(row?.position_address), row));
    cursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
    if (!cursor || !list.length) {
      const all = [...rows.values()];
      return {
        count: all.length,
        depositUsd: addUp(all, (r) => usdOf(r.total_deposits)),
        depositSol: addUp(all, (r) => solOf(r.total_deposits)),
        feesUsd: addUp(all, (r) => usdOf(r.total_claimed_fees)),
        feesSol: addUp(all, (r) => solOf(r.total_claimed_fees)),
      };
    }
  }
  throw new Error("Too many positions to add up");
}

export function closedFeeTotals(q) {
  if (q.feeTotalsFailed) return Promise.resolve(null);
  if (q.feeTotalsSettled) return Promise.resolve(q.feeTotalsValue);
  q.feeTotals ??= Promise.all([dlmmClosedTotals(q), dlmmProClosedTotals(q), dammClosedTotals(q)]).then(([dlmm, pro, damm]) => {
    const sum3 = (key) => allThree(dlmm[key], pro[key], damm[key]);
    const res = sum3("feesUsd") == null ? null : {
      count: sum3("count"),
      depositUsd: sum3("depositUsd"), depositSol: sum3("depositSol"), feesUsd: sum3("feesUsd"), feesSol: sum3("feesSol"),
    };
    q.feeTotalsSettled = true;
    q.feeTotalsValue = res;
    if (!res) q.feeTotalsFailed = true;
    return res;
  }).catch(() => {
    q.feeTotalsFailed = true; q.feeTotalsSettled = true; q.feeTotalsValue = null;
    return null;
  });
  return q.feeTotals;
}

function countProgress(q) {
  const f = q.filter;
  const total = (q.dlmmListTotal || 0) + (q.proListTotal || 0);
  if (f.status === "open" || f.token || f.exclude?.length || !total) return null;
  return { done: Math.min(q.closedFetched.size + q.proClosedFetched.size, total), total };
}

export async function summaryOf(q, { waitForFees = false } = {}) {
  const list = q.positions, field = (key) => addUp(list, (p) => p[key]);
  const countable = frontier(q) !== -Infinity || q.dlmmListCapped || q.dammCapped;
  const out = {
    status: q.filter.status, complete: !countable && !q.scanCapped, countable, capped: q.scanCapped,
    count: list.length,
    pnlUsd: field("pnlUsd"), pnlSol: field("pnlSol"),
    depositUsd: field("depositUsd"), depositSol: field("depositSol"),
    feesUsd: field("feesUsd"), feesSol: field("feesSol"),
    valueUsd: q.filter.status === "open" ? field("valueUsd") : null,
    valueSol: q.filter.status === "open" ? field("valueSol") : null,
    inRange: list.filter((p) => p.inRange === true).length,
    rangeKnown: list.filter((p) => p.inRange != null).length,
    winsUsd: list.length > 0 && list.every((p) => p.pnlUsd != null) ? list.filter((p) => p.pnlUsd > 0).length : null,
    winsSol: list.length > 0 && list.every((p) => p.pnlSol != null) ? list.filter((p) => p.pnlSol > 0).length : null,
    emptyHidden: q.emptyHidden,
    progress: countProgress(q),
  };
  if (q.filter.status === "closed" && unfiltered(q.filter)) {
    const totalsP = closedFeeTotals(q);
    const feeWait = waitForFees || q.feeTotalsSettled
      ? totalsP
      : Promise.race([totalsP, sleep(walletConfig.feeTotalsWaitMs).then(() => FEES_STILL_LOADING)]);
    const [exact, totals] = await Promise.all([allTimeClosed(q), feeWait]);
    if (exact.count != null) {
      Object.assign(out, exact, { exact: true });
      if (totals === FEES_STILL_LOADING) {
        out.complete = false;
        out.countable = true;
      } else if (totals) {
        Object.assign(out, {
          complete: true, countable: false,
          depositUsd: totals.depositUsd, depositSol: totals.depositSol,
          feesUsd: totals.feesUsd, feesSol: totals.feesSol,
          feesPartial: totals.count == null || totals.count < exact.count,
          winsUsd: null, winsSol: null, progress: null,
        });
      } else if (list.length < exact.count) out.feesPartial = true;
    }
  }
  return out;
}
