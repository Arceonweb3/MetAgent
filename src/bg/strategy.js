/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: a DLMM position's strategy (Spot, Curve,
   Bid-Ask, or a mix of them)
   Meteora's data API lists a position's add-liquidity events with
   their transaction signature and USD value, but not the shape. The
   shape is in the add instruction itself, so each add transaction
   is read from the Solana RPC and its DLMM instruction decoded
   (layouts: Meteora's DLMM IDL, @meteora-ag/dlmm 1.9.14):
     rebalance_liquidity        per side: amount = base + delta · distance from the active bin
                                (delta 0: Spot, < 0: Curve, > 0: Bid-Ask; the SDK's builders)
     add_liquidity_by_strategy(2), _one_side
                                StrategyType: Spot / Curve / BidAsk × OneSide / Balanced / ImBalanced
     add_liquidity_by_weight, add_liquidity(2)
                                weights / shares per bin: compared near vs far from the active bin
   A position whose adds used different shapes (rebalances, top-ups)
   gets a mix, weighted by the USD each add deposited, e.g.
   "Bid-Ask 70% · Spot 30%". DAMM v2 has no strategy shapes.
   ────────────────────────────────────────────────────────────── */

import { KEYS, DLMM_PROGRAM, DLMM_API } from "../shared/protocol.js";
import { base58Decode } from "../shared/solana.js";
import { TIMEOUTS, fetchJson, rpcResult } from "./http.js";
import { createCache, sessionMirror } from "./cache.js";

const SHAPES = ["Spot", "Curve", "Bid-Ask"];
// A side whose farthest bin holds this many times the value of its nearest bin (or less than
// 1 / this) counts as Bid-Ask (Curve); in between it is Spot
const SHAPE_RATIO = 1.25;
const LP_STRATEGY_MAX_ADDS = 12; // the newest add transactions read per position
const MIN_SHARE = 10;                   // a shape below this share (%) of the deposits isn't named
const RPC_CONCURRENCY = 6;              // transactions read at once (all positions together)
const MAINNET_CONCURRENCY = 3;          // gentler burst cap for public mainnet-beta to avoid instant 429s

// Anchor instruction discriminators -> how to read the instruction
const INSTRUCTIONS = new Map([
  ["92,4,176,193,119,185,83,9", "rebalance"],            // rebalance_liquidity
  ["7,3,150,127,148,40,61,200", "byStrategy"],           // add_liquidity_by_strategy
  ["3,221,149,218,111,141,118,213", "byStrategy"],       // add_liquidity_by_strategy2
  ["41,5,238,175,100,225,6,205", "byStrategyOneSide"],   // add_liquidity_by_strategy_one_side
  ["28,140,238,99,231,162,21,149", "byWeight"],          // add_liquidity_by_weight
  ["209,59,63,91,111,200,153,228", "byWeight"],          // add_liquidity_by_weight2
  ["94,155,103,151,70,95,220,165", "oneSideByWeight"],   // add_liquidity_one_side
  ["161,194,103,84,171,71,250,154", "oneSidePrecise"],   // add_liquidity_one_side_precise
  ["33,51,163,201,117,98,125,231", "oneSidePrecise"],    // add_liquidity_one_side_precise2
  ["181,157,89,67,143,182,52,72", "distribution"],       // add_liquidity
  ["228,162,78,28,70,219,116,115", "distribution"],      // add_liquidity2
]);

/* ── Reading instruction data (pure) ─────────────────────────── */

function reader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const take = (n) => {
    if (at + n > bytes.length) throw new RangeError("Instruction data too short");
    const start = at;
    at += n;
    return start;
  };
  return {
    skip: (n) => { take(n); },
    u8: () => view.getUint8(take(1)),
    u16: () => view.getUint16(take(2), true),
    u32: () => view.getUint32(take(4), true),
    i32: () => view.getInt32(take(4), true),
    u64: () => Number(view.getBigUint64(take(8), true)),
  };
}

const ratioShape = (near, far) => {
  if (near <= 0 && far <= 0) return null;
  if (near <= 0) return "Bid-Ask";
  if (far <= 0) return "Curve";
  const r = far / near;
  return r >= SHAPE_RATIO ? "Bid-Ask" : r <= 1 / SHAPE_RATIO ? "Curve" : "Spot";
};

// One side of a rebalance add: value at distance d = base + delta · d, over distances [near, far]
function linearShape(base, delta, near, far) {
  if (!(far > near)) return null; // a single bin has no shape
  return ratioShape(base + delta * near, base + delta * far);
}

// Values by distance from the active bin [{ d, v }]: the nearest third against the farthest third
// (2+ bins: for 2 bins k = 1 compares the nearest bin directly against the farthest bin)
function pointsShape(points) {
  if (points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a.d - b.d);
  const k = Math.max(1, Math.floor(sorted.length / 3));
  const avg = (list) => list.reduce((s, p) => s + p.v, 0) / list.length;
  return ratioShape(avg(sorted.slice(0, k)), avg(sorted.slice(-k)));
}

/**
 * The shapes in one DLMM add instruction's data (bytes, discriminator first), as
 * [{ shape: "Spot"|"Curve"|"Bid-Ask", side: "x"|"y"|"both", activeId }]; [] for any other instruction.
 * x is the ask side (above the active bin), y the bid side. activeId: the active bin the
 * instruction was signed for (its price is the deposit's price); null when it names none.
 */
export function decodeDlmmAdd(bytes) {
  if (!bytes || bytes.length < 8) return [];
  const kind = INSTRUCTIONS.get(Array.from(bytes.subarray(0, 8)).join(","));
  if (!kind) return [];
  const r = reader(bytes);
  r.skip(8);
  const out = [];
  /** @type {number | null} */
  let activeId = null;
  const push = (shape, side) => { if (shape) out.push({ shape, side, activeId }); };

  if (kind === "rebalance") {
    activeId = r.i32();    // active_id
    r.u16();               // max_active_bin_slippage
    r.skip(2);             // should_claim_fee, should_claim_reward
    r.skip(32);            // min_withdraw_x, max_deposit_x, min_withdraw_y, max_deposit_y
    r.skip(1 + 31);        // shrink_mode, padding
    const removes = r.u32();
    for (let i = 0; i < removes; i++) {
      if (r.u8()) r.i32(); // min_bin_id: Option<i32>
      if (r.u8()) r.i32(); // max_bin_id
      r.u16();             // bps
      r.skip(16);
    }
    const adds = r.u32();
    for (let i = 0; i < adds; i++) {
      const minD = r.i32();
      const maxD = r.i32();
      let x0 = r.u64();
      let y0 = r.u64();
      let dx = r.u64();
      let dy = r.u64();
      const flag = r.u8();
      const favorX = r.u8() !== 0;
      r.skip(16);
      // bit_flag holds the signs (SDK buildBitFlagAndNegateStrategyParameters)
      if (flag & 1) x0 = -x0;
      if (flag & 2) y0 = -y0;
      if (flag & 4) dx = -dx;
      if (flag & 8) dy = -dy;
      // Bid side: delta ids up to 0 (-1 when the active bin goes to X), distance = -delta id
      const bidEnd = Math.min(maxD, favorX ? -1 : 0);
      if (minD <= bidEnd && (y0 !== 0 || dy !== 0)) push(linearShape(y0, dy, -bidEnd, -minD), "y");
      // Ask side: from 0 (1 when the active bin goes to Y), distance = delta id
      const askStart = Math.max(minD, favorX ? 0 : 1);
      if (askStart <= maxD && (x0 !== 0 || dx !== 0)) push(linearShape(x0, dx, askStart, maxD), "x");
    }
    return out;
  }

  if (kind === "byStrategy" || kind === "byStrategyOneSide") {
    let amountX = 0;
    let amountY = 0;
    if (kind === "byStrategy") {
      amountX = r.u64();
      amountY = r.u64();
    } else {
      r.u64();
    }
    activeId = r.i32(); // active_id
    r.i32(); // max_active_bin_slippage
    const minBin = r.i32();
    const maxBin = r.i32();
    const type = r.u8();
    if (type > 8 || maxBin <= minBin) return [];
    push(SHAPES[type % 3], amountX > 0 && amountY === 0 ? "x" : amountY > 0 && amountX === 0 ? "y" : "both");
    return out;
  }

  if (kind === "byWeight" || kind === "oneSideByWeight") {
    let amountX = 0;
    let amountY = 0;
    if (kind === "byWeight") {
      amountX = r.u64();
      amountY = r.u64();
    } else {
      r.u64(); // amount (single-sided X or Y)
    }
    const active = r.i32();
    activeId = active;
    r.i32(); // max_active_bin_slippage
    const n = r.u32();
    const bid = [];
    const ask = [];
    for (let i = 0; i < n; i++) {
      const bin = r.i32();
      const weight = r.u16();
      if (bin <= active) bid.push({ d: active - bin, v: weight });
      if (bin >= active) ask.push({ d: bin - active, v: weight });
    }
    if (kind === "oneSideByWeight" || amountY > 0) push(pointsShape(bid), "y");
    if (kind === "oneSideByWeight" || amountX > 0) push(pointsShape(ask), "x");
    return out;
  }

  if (kind === "oneSidePrecise") {
    // CompressedBinDepositAmount { bin_id: i32, amount: u32 }; no active_id in params, so emit
    // ask-side (d from lowest bin) and bid-side (d from highest bin) — combineShapes weights by usdX/usdY.
    const n = r.u32();
    const bins = [];
    for (let i = 0; i < n; i++) {
      const bin = r.i32();
      const amount = r.u32();
      if (amount > 0) bins.push({ bin, amount });
    }
    if (bins.length >= 2) {
      let minBin = bins[0].bin;
      let maxBin = bins[0].bin;
      for (const b of bins) {
        if (b.bin < minBin) minBin = b.bin;
        if (b.bin > maxBin) maxBin = b.bin;
      }
      push(pointsShape(bins.map((b) => ({ d: b.bin - minBin, v: b.amount }))), "x");
      push(pointsShape(bins.map((b) => ({ d: maxBin - b.bin, v: b.amount }))), "y");
    }
    return out;
  }

  // add_liquidity(2): shares of amount_x / amount_y per bin, no active bin given: the Y bins end
  // where the X bins start
  r.u64();
  r.u64();
  const n = r.u32();
  const bins = [];
  for (let i = 0; i < n; i++) bins.push({ bin: r.i32(), x: r.u16(), y: r.u16() });
  const yBins = bins.filter((b) => b.y > 0);
  const xBins = bins.filter((b) => b.x > 0);
  if (yBins.length) {
    const top = Math.max(...yBins.map((b) => b.bin));
    push(pointsShape(yBins.map((b) => ({ d: top - b.bin, v: b.y }))), "y");
  }
  if (xBins.length) {
    const bottom = Math.min(...xBins.map((b) => b.bin));
    push(pointsShape(xBins.map((b) => ({ d: b.bin - bottom, v: b.x }))), "x");
  }
  return out;
}

/**
 * The shapes a transaction (getTransaction, `json` or `jsonParsed`) added to `position`: every DLMM
 * add instruction, top-level or inner (bots and routers call DLMM through their own program),
 * that names the position. Supports both compact compiled `json` instructions (with ALT loadedAddresses)
 * and `jsonParsed` instructions.
 */
export function shapesInTransaction(tx, position) {
  const rawKeys = tx?.transaction?.message?.accountKeys || [];
  const loaded = tx?.meta?.loadedAddresses;
  const accountKeys = [
    ...rawKeys.map((k) => (typeof k === "string" ? k : k?.pubkey || "")),
    ...(Array.isArray(loaded?.writable) ? loaded.writable : []),
    ...(Array.isArray(loaded?.readonly) ? loaded.readonly : []),
  ];
  const programOf = (ix) => (typeof ix?.programId === "string"
    ? ix.programId
    : Number.isInteger(ix?.programIdIndex) ? accountKeys[ix.programIdIndex] : null);
  const namesPosition = (ix) => Array.isArray(ix?.accounts) && ix.accounts.some((a) =>
    (typeof a === "number" ? accountKeys[a] : a) === position);

  const all = [
    ...(tx?.transaction?.message?.instructions || []),
    ...(tx?.meta?.innerInstructions || []).flatMap((inner) => inner.instructions || []),
  ];
  const out = [];
  for (const ix of all) {
    if (programOf(ix) !== DLMM_PROGRAM || typeof ix.data !== "string") continue;
    if (!namesPosition(ix)) continue;
    try {
      out.push(...decodeDlmmAdd(base58Decode(ix.data)));
    } catch {
      // data shorter than its layout: another program version; skip it
    }
  }
  return out;
}

/**
 * Adds up the shapes of a position's add events, weighted by the USD each side deposited.
 * adds: [{ shapes, usdX, usdY }]. Returns { label, mix: [{ shape, pct }], adds, read } or null.
 */
export function combineShapes(adds, total = adds.length) {
  const usd = new Map();
  let read = 0;
  for (const { shapes, usdX, usdY } of adds) {
    if (!shapes.length) continue;
    read++;
    const bySide = { x: shapes.filter((s) => s.side === "x"), y: shapes.filter((s) => s.side === "y"), both: shapes.filter((s) => s.side === "both") };
    const give = (list, amount) => {
      if (!(amount > 0) || !list.length) return;
      list.forEach((s) => usd.set(s.shape, (usd.get(s.shape) || 0) + amount / list.length));
    };
    // A side without its own shape counts toward the shapes the instruction named for both sides
    const x = bySide.x.length ? bySide.x : bySide.both;
    const y = bySide.y.length ? bySide.y : bySide.both;
    // An add whose USD the API doesn't know still counts ($1 per side used); a single-sided add
    // with known USD on one side must not inject a phantom $1 on the zero-deposit side.
    const unknownUsd = !(usdX > 0) && !(usdY > 0);
    give(x, usdX > 0 ? usdX : unknownUsd ? 1 : 0);
    give(y, usdY > 0 ? usdY : unknownUsd ? 1 : 0);
  }
  const sum = [...usd.values()].reduce((a, b) => a + b, 0);
  if (!sum) return null;
  const mix = [...usd].map(([shape, v]) => ({ shape, pct: Math.round((v / sum) * 100) }))
    .filter((m) => m.pct >= MIN_SHARE)
    .sort((a, b) => b.pct - a.pct);
  return { label: mix.map((m) => m.shape).join(" + "), mix, adds: total, read };
}

/* ── Requests ────────────────────────────────────────────────── */

// Shapes per (transaction, position): a transaction never changes. Kept in storage.session too,
// with the strategies of closed positions, because Chrome stops the idle worker.
const saveMirror = () => mirror.save();
const txShapes = createCache({ max: 2000, onChange: saveMirror });
// A result missing a transaction that failed to load (retry) isn't kept: the next ask reads it again
const strategies = createCache({ ttl: (s) => (s?.retry ? 0 : s?.closed ? Infinity : 5 * 60 * 1000), max: 1000, onChange: saveMirror });
const mirror = sessionMirror(KEYS.lpStrategies, {
  txShapes: { cache: txShapes, rows: 1500 },
  strategies: { cache: strategies, rows: 800 },
});

// At most RPC_CONCURRENCY transactions are asked for at once, across all positions (and at most
// MAINNET_CONCURRENCY concurrently on mainnet-beta so wave 0 doesn't trip its burst 429 limit).
// Priority-ordered with a microtask drain so wave 0 (opening / largest deposit of every position
// on the page) runs before wave 1..11 of position 1: even if mainnet-beta rate-limits on older
// histories, every card gets its strategy and entryBin instead of position 1 eating the whole quota.
let running = 0;
let runningMainnet = 0;
let waiterSeq = 0;
let draining = false;
/** @type {Array<{ priority: number, seq: number, mainnet: boolean, resolve: (v?: any) => void }>} */
const waiting = [];
function drain() {
  draining = false;
  while (running < RPC_CONCURRENCY && waiting.length) {
    let best = -1;
    for (let i = 0; i < waiting.length; i++) {
      const w = waiting[i];
      if (w.mainnet && runningMainnet >= MAINNET_CONCURRENCY) continue;
      if (best < 0 || w.priority < waiting[best].priority ||
        (w.priority === waiting[best].priority && w.seq < waiting[best].seq)) {
        best = i;
      }
    }
    if (best < 0) break;
    const next = waiting.splice(best, 1)[0];
    running++;
    if (next.mainnet) runningMainnet++;
    next.resolve();
  }
}
async function limited(fn, priority = 0, mainnet = false) {
  await new Promise((resolve) => {
    waiting.push({ priority, seq: waiterSeq++, mainnet, resolve });
    if (!draining) {
      draining = true;
      Promise.resolve().then(drain);
    }
  });
  try {
    return await fn();
  } finally {
    running--;
    if (mainnet) runningMainnet--;
    drain();
  }
}

// PublicNode keeps only ~3 days of transaction history: ask mainnet-beta first past 3 days,
// and skip PublicNode altogether past 5 days so a mainnet-beta 429 never floods PublicNode with doomed calls.
const PUBLICNODE_HISTORY_SEC = 3 * 86400;
const MAINNET_ONLY_AGE_SEC = 5 * 86400;

function eventTimestampSec(e) {
  const raw = Number(e?.blockTime ?? e?.block_time ?? e?.timestamp);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
}

function readShapes(signature, position, { preferMainnet = false, mainnetOnly = false, priority = 0 } = {}) {
  // "3|": includes add_liquidity_one_side / one_side_precise / by_weight2 + 2-bin shapes
  return txShapes.load(`3|${signature}|${position}`, async () => {
    const tx = await limited(() => rpcResult(
      "getTransaction",
      [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }],
      { preferMainnet, mainnetOnly }
    ), priority, preferMainnet || mainnetOnly);
    if (!tx) throw new Error("Transaction unavailable"); // not kept: asked again next time
    return shapesInTransaction(tx, position);
  });
}

const CANDLE_SEC = 300;               // 5m candles
const CANDLE_LOOKBACK_SEC = 6 * 3600; // how far back the last trade before an opening is looked for

/**
 * The pool's price at `at` (unix s) from Meteora's 5-minute candles [{ timestamp, open, high, low,
 * close }] (pure): { price, exact } or null. exact: nothing traded in the candle holding `at`
 * (the price is the close before it), or that candle stayed within half a bin. Otherwise the
 * candle's open, not exact (the price moved during those 5 minutes).
 */
export function priceAtFromCandles(rows, at, binStep) {
  const ok = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const list = (Array.isArray(rows) ? rows : [])
    .filter((c) => Number.isFinite(c?.timestamp) && ok(c.open) && ok(c.close) && ok(c.high) && ok(c.low))
    .sort((a, b) => a.timestamp - b.timestamp);
  const during = list.find((c) => c.timestamp <= at && at < c.timestamp + CANDLE_SEC);
  const before = list.filter((c) => c.timestamp + CANDLE_SEC <= at).pop();
  if (during) {
    const flat = during.high / during.low - 1 <= binStep / 10000 / 2;
    return flat ? { price: during.close, exact: true } : { price: during.open, exact: false };
  }
  return before ? { price: before.close, exact: true } : null;
}

async function priceAtOpen({ pool, createdAt, binStep }) {
  const url = `${DLMM_API}/pools/${pool}/ohlcv?timeframe=5m&start_time=${createdAt - CANDLE_LOOKBACK_SEC}&end_time=${createdAt + CANDLE_SEC}`;
  const meta = { failed: false };
  const data = await fetchJson(url, { timeout: TIMEOUTS.walletLp, meta });
  if (meta.failed) throw new Error("Candle lookup failed");
  return priceAtFromCandles(Array.isArray(data) ? data : data?.data, createdAt, binStep);
}

async function fetchHistoricalAdds(position) {
  const url = `${DLMM_API}/positions/${position}/historical?event_type=add&order_direction=desc`;
  const data = await fetchJson(url, { timeout: TIMEOUTS.walletLp });
  if (!Array.isArray(data?.events)) throw new Error("No events");
  return data.events.filter((e) => e?.eventType === "add" && typeof e.signature === "string");
}

/** @param {string} position @param {boolean} closed @param {any} price @param {any[] | null} [prefetchedEvents] */
async function strategyOf(position, closed, price, prefetchedEvents = null) {
  const events = prefetchedEvents ?? await fetchHistoricalAdds(position);
  const newest = events.slice(0, LP_STRATEGY_MAX_ADDS);
  const nowSec = Math.floor(Date.now() / 1000);
  // If we have no events or more than LP_STRATEGY_MAX_ADDS events, the oldest deposit isn't among
  // `newest` so entryBin is guaranteed null — launch the candle lookup in parallel with the RPC calls.
  let priceFailed = false;
  const eagerCandles = price && (events.length === 0 || events.length > newest.length)
    ? priceAtOpen(price).catch(() => { priceFailed = true; return null; })
    : null;
  // Assign wave priorities across positions: wave 0 is the opening deposit (when all adds fit in
  // LP_STRATEGY_MAX_ADDS, so one RPC yields both strategy and entryBin) or the largest deposit;
  // remaining waves follow descending deposit USD so every position decodes before any 429 limit.
  const hasOpening = events.length > 0 && events.length <= newest.length;
  const openingIdx = hasOpening ? newest.length - 1 : -1;
  const ranked = newest
    .map((e, i) => ({ i, usd: (Number(e.amountXUsd) || 0) + (Number(e.amountYUsd) || 0) }))
    .sort((a, b) => (a.i === openingIdx ? -1 : b.i === openingIdx ? 1 : b.usd - a.usd || a.i - b.i));
  const priorityOf = new Array(newest.length);
  ranked.forEach((item, rank) => { priorityOf[item.i] = rank; });

  let failed = 0;
  const adds = await Promise.all(newest.map(async (e, i) => {
    const ts = eventTimestampSec(e);
    const age = ts != null ? nowSec - ts : null;
    const preferMainnet = age != null && age > PUBLICNODE_HISTORY_SEC;
    const mainnetOnly = age != null && age > MAINNET_ONLY_AGE_SEC;
    return {
      shapes: await readShapes(e.signature, position, { preferMainnet, mainnetOnly, priority: priorityOf[i] }).catch(() => { failed++; return []; }),
      usdX: Number(e.amountXUsd) || 0,
      usdY: Number(e.amountYUsd) || 0,
    };
  }));
  // The price the position was opened at: the active bin of its first deposit, known only when
  // that deposit is among those read (events are newest first)
  const first = events.length && events.length <= newest.length ? adds[adds.length - 1] : null;
  const entryBin = first?.shapes.find((sh) => Number.isInteger(sh.activeId))?.activeId ?? null;
  // Without it, the pool's price at the opening, when the view asks (no X was deposited, so the
  // deposits name no price)
  const atOpen = eagerCandles
    ? await eagerCandles
    : (entryBin == null && price
        ? await priceAtOpen(price).catch(() => { priceFailed = true; return null; })
        : null);
  const entryPrice = atOpen?.price ?? null;
  const entryExact = atOpen ? atOpen.exact : null;
  const result = combineShapes(adds, events.length);
  // retry: a transaction or candle request failed to load (rate limit, timeout), so don't cache permanently
  const retry = failed > 0 || priceFailed;
  // Kept for good only when the position is closed and every required read succeeded
  const final = closed && !retry;
  const entry = { entryBin, entryPrice, entryExact };
  return result ? { ...result, ...entry, closed: final, retry } : { label: null, mix: [], adds: events.length, read: 0, ...entry, closed: final, retry };
}

/**
 * Strategies of DLMM positions -> { [address]: result or null }.
 * positions: [{ address, closed, price }]; price { pool, createdAt, binStep } asks for the pool's price
 * at the opening when the first add can't name the entry.
 * result: { label: "Spot" | "Spot + Bid-Ask" | null, mix: [{ shape, pct }], adds, read, entryBin,
 * entryPrice, entryExact, retry }.
 * retry: some transactions failed to load; worth asking again (the result isn't cached).
 * null: the position's events couldn't be read (asked again next time).
 */
export function lpStrategies(positions) {
  return new Promise((resolve) => mirror.whenReady(resolve)).then(async () => {
    const items = positions.map(({ address, closed, price = null }) => ({
      address,
      closed,
      price,
      // "5|": includes closed/wantPrice + expanded one-side add decoders
      key: `5|${address}|${closed ? 1 : 0}|${price ? 1 : 0}`,
    }));
    // Phase 1: fetch add-event histories for all uncached positions together so Phase 2 enqueues
    // wave 0 (opening / largest add) of every position before any position starts wave 1..11.
    /** @type {Map<string, any[] | Error>} */
    const prefetched = new Map();
    const uncachedAddrs = [...new Set(items.filter((it) => !strategies.has(it.key)).map((it) => it.address))];
    if (uncachedAddrs.length > 1) {
      await Promise.all(uncachedAddrs.map(async (address) => {
        try {
          prefetched.set(address, await fetchHistoricalAdds(address));
        } catch (err) {
          prefetched.set(address, err instanceof Error ? err : new Error("No events"));
        }
      }));
    }
    const entries = await Promise.all(items.map(async ({ address, closed, price, key }) => {
      try {
        const result = await strategies.load(key, () => {
          const got = prefetched.get(address);
          if (got instanceof Error) return Promise.reject(got);
          return strategyOf(address, closed, price, got || null);
        });
        return [address, result];
      } catch {
        return [address, null];
      }
    }));
    return Object.fromEntries(entries);
  });
}
