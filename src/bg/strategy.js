// DLMM position strategy decoder (Spot / Curve / Bid-Ask / mix) from add-liquidity transactions
import { KEYS, DLMM_PROGRAM, DLMM_API } from "../shared/protocol.js";
import { base58Decode } from "../shared/solana.js";
import { TIMEOUTS, fetchJson, rpcResult } from "./http.js";
import { createCache, sessionMirror } from "./cache.js";

const SHAPES = ["Spot", "Curve", "Bid-Ask"];
const SHAPE_RATIO = 1.25, LP_STRATEGY_MAX_ADDS = 12, MIN_SHARE = 10, RPC_CONCURRENCY = 6, MAINNET_CONCURRENCY = 3;
const PUBLICNODE_HISTORY_SEC = 3 * 86400, MAINNET_ONLY_AGE_SEC = 5 * 86400, CANDLE_SEC = 300, CANDLE_LOOKBACK_SEC = 6 * 3600;

const INSTRUCTIONS = new Map([
  ["92,4,176,193,119,185,83,9", "rebalance"],
  ["7,3,150,127,148,40,61,200", "byStrategy"],
  ["3,221,149,218,111,141,118,213", "byStrategy"],
  ["41,5,238,175,100,225,6,205", "byStrategyOneSide"],
  ["28,140,238,99,231,162,21,149", "byWeight"],
  ["209,59,63,91,111,200,153,228", "byWeight"],
  ["94,155,103,151,70,95,220,165", "oneSideByWeight"],
  ["161,194,103,84,171,71,250,154", "oneSidePrecise"],
  ["33,51,163,201,117,98,125,231", "oneSidePrecise"],
  ["181,157,89,67,143,182,52,72", "distribution"],
  ["228,162,78,28,70,219,116,115", "distribution"],
]);

function reader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const take = (n) => {
    if (at + n > bytes.length) throw new RangeError("Instruction data too short");
    return (at += n) - n;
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

const linearShape = (base, delta, near, far) => (far > near ? ratioShape(base + delta * near, base + delta * far) : null);

function pointsShape(points) {
  if (points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a.d - b.d), k = Math.max(1, Math.floor(sorted.length / 3));
  const avg = (list) => list.reduce((s, p) => s + p.v, 0) / list.length;
  return ratioShape(avg(sorted.slice(0, k)), avg(sorted.slice(-k)));
}

export function decodeDlmmAdd(bytes) {
  if (!bytes || bytes.length < 8) return [];
  const kind = INSTRUCTIONS.get(Array.from(bytes.subarray(0, 8)).join(","));
  if (!kind) return [];
  const r = reader(bytes);
  r.skip(8);
  const out = [];
  let activeId = /** @type {number | null} */ (null);
  const push = (shape, side, extra) => { if (shape) out.push({ shape, side, activeId, ...extra }); };

  if (kind === "rebalance") {
    activeId = r.i32(); r.u16(); r.skip(66);
    for (let i = r.u32(); i > 0; i--) { if (r.u8()) r.i32(); if (r.u8()) r.i32(); r.u16(); r.skip(16); }
    for (let i = r.u32(); i > 0; i--) {
      const minD = r.i32(), maxD = r.i32();
      let x0 = r.u64(), y0 = r.u64(), dx = r.u64(), dy = r.u64();
      const flag = r.u8(), favorX = r.u8() !== 0;
      r.skip(16);
      if (flag & 1) x0 = -x0; if (flag & 2) y0 = -y0; if (flag & 4) dx = -dx; if (flag & 8) dy = -dy;
      const bidEnd = Math.min(maxD, favorX ? -1 : 0), askStart = Math.max(minD, favorX ? 0 : 1);
      if (minD <= bidEnd && (y0 || dy)) push(linearShape(y0, dy, -bidEnd, -minD), "y");
      if (askStart <= maxD && (x0 || dx)) push(linearShape(x0, dx, askStart, maxD), "x");
    }
    return out;
  }

  if (kind === "byStrategy" || kind === "byStrategyOneSide") {
    const amountX = kind === "byStrategy" ? r.u64() : (r.u64(), 0);
    const amountY = kind === "byStrategy" ? r.u64() : 0;
    activeId = r.i32(); r.i32();
    const minBin = r.i32(), maxBin = r.i32(), type = r.u8();
    if (type > 8 || maxBin <= minBin) return [];
    push(SHAPES[type % 3], amountX > 0 && amountY === 0 ? "x" : amountY > 0 && amountX === 0 ? "y" : "both");
    return out;
  }

  if (kind === "byWeight" || kind === "oneSideByWeight") {
    const amountX = kind === "byWeight" ? r.u64() : (r.u64(), 0);
    const amountY = kind === "byWeight" ? r.u64() : 0;
    const active = activeId = r.i32();
    r.i32();
    const bid = [], ask = [];
    for (let i = r.u32(); i > 0; i--) {
      const bin = r.i32(), weight = r.u16();
      if (bin <= active) bid.push({ d: active - bin, v: weight });
      if (bin >= active) ask.push({ d: bin - active, v: weight });
    }
    if (kind === "oneSideByWeight" || amountY > 0) push(pointsShape(bid), "y");
    if (kind === "oneSideByWeight" || amountX > 0) push(pointsShape(ask), "x");
    return out;
  }

  if (kind === "oneSidePrecise") {
    const bins = [];
    for (let i = r.u32(); i > 0; i--) { const bin = r.i32(), amount = r.u32(); if (amount > 0) bins.push({ bin, amount }); }
    if (bins.length >= 2) {
      let minBin = bins[0].bin, maxBin = bins[0].bin;
      for (const b of bins) { if (b.bin < minBin) minBin = b.bin; if (b.bin > maxBin) maxBin = b.bin; }
      const askShape = pointsShape(bins.map((b) => ({ d: b.bin - minBin, v: b.amount })));
      const bidShape = pointsShape(bins.map((b) => ({ d: maxBin - b.bin, v: b.amount })));
      const extra = askShape !== bidShape ? { ambiguous: true } : undefined;
      push(askShape, "x", extra);
      push(bidShape, "y", extra);
    }
    return out;
  }

  r.u64(); r.u64();
  const bins = Array.from({ length: r.u32() }, () => ({ bin: r.i32(), x: r.u16(), y: r.u16() }));
  const yBins = bins.filter((b) => b.y > 0), xBins = bins.filter((b) => b.x > 0);
  if (yBins.length) { const top = Math.max(...yBins.map((b) => b.bin)); push(pointsShape(yBins.map((b) => ({ d: top - b.bin, v: b.y }))), "y"); }
  if (xBins.length) { const bottom = Math.min(...xBins.map((b) => b.bin)); push(pointsShape(xBins.map((b) => ({ d: b.bin - bottom, v: b.x }))), "x"); }
  return out;
}

export function shapesInTransaction(tx, position) {
  const loaded = tx?.meta?.loadedAddresses;
  const accountKeys = [
    ...(tx?.transaction?.message?.accountKeys || []).map((k) => (typeof k === "string" ? k : k?.pubkey || "")),
    ...(Array.isArray(loaded?.writable) ? loaded.writable : []),
    ...(Array.isArray(loaded?.readonly) ? loaded.readonly : []),
  ];
  const programOf = (ix) => (typeof ix?.programId === "string" ? ix.programId : Number.isInteger(ix?.programIdIndex) ? accountKeys[ix.programIdIndex] : null);
  const namesPos = (ix) => Array.isArray(ix?.accounts) && ix.accounts.some((a) => (typeof a === "number" ? accountKeys[a] : a) === position);
  const all = [
    ...(tx?.transaction?.message?.instructions || []),
    ...(tx?.meta?.innerInstructions || []).flatMap((inner) => inner.instructions || []),
  ];
  const out = [];
  for (const ix of all) {
    if (programOf(ix) !== DLMM_PROGRAM || typeof ix.data !== "string" || !namesPos(ix)) continue;
    try { out.push(...decodeDlmmAdd(base58Decode(ix.data))); } catch {}
  }
  return out;
}

export function combineShapes(adds, total = adds.length) {
  const usd = new Map();
  let read = 0;
  for (const { shapes, usdX, usdY } of adds) {
    const unknownUsd = !(usdX > 0) && !(usdY > 0), usable = unknownUsd ? shapes.filter((s) => !s.ambiguous) : shapes;
    if (!usable.length) continue;
    read++;
    const bySide = { x: usable.filter((s) => s.side === "x"), y: usable.filter((s) => s.side === "y"), both: usable.filter((s) => s.side === "both") };
    const give = (list, amount) => {
      if (amount > 0 && list.length) list.forEach((s) => usd.set(s.shape, (usd.get(s.shape) || 0) + amount / list.length));
    };
    give(bySide.x.length ? bySide.x : bySide.both, usdX > 0 ? usdX : unknownUsd ? 1 : 0);
    give(bySide.y.length ? bySide.y : bySide.both, usdY > 0 ? usdY : unknownUsd ? 1 : 0);
  }
  const sum = [...usd.values()].reduce((a, b) => a + b, 0);
  if (!sum) return null;
  const mix = [...usd].map(([shape, v]) => ({ shape, pct: Math.round((v / sum) * 100) }))
    .filter((m) => m.pct >= MIN_SHARE).sort((a, b) => b.pct - a.pct);
  return { label: mix.map((m) => m.shape).join(" + "), mix, adds: total, read };
}

const saveMirror = () => mirror.save();
const txShapes = createCache({ max: 2000, onChange: saveMirror });
const strategies = createCache({ ttl: (s) => (s?.retry ? 0 : s?.closed ? Infinity : 5 * 60 * 1000), max: 1000, onChange: saveMirror });
const mirror = sessionMirror(KEYS.lpStrategies, { txShapes: { cache: txShapes, rows: 1500 }, strategies: { cache: strategies, rows: 800 } });

let running = 0, runningMainnet = 0, waiterSeq = 0, draining = false;
/** @type {Array<{ priority: number, seq: number, mainnet: boolean, resolve: (v?: any) => void }>} */
const waiting = [];
function drain() {
  draining = false;
  while (running < RPC_CONCURRENCY && waiting.length) {
    let best = -1;
    for (let i = 0; i < waiting.length; i++) {
      const w = waiting[i];
      if (w.mainnet && runningMainnet >= MAINNET_CONCURRENCY) continue;
      if (best < 0 || w.priority < waiting[best].priority || (w.priority === waiting[best].priority && w.seq < waiting[best].seq)) best = i;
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
    if (!draining) { draining = true; Promise.resolve().then(drain); }
  });
  try { return await fn(); }
  finally { running--; if (mainnet) runningMainnet--; drain(); }
}

function eventTimestampSec(e) {
  const raw = Number(e?.blockTime ?? e?.block_time ?? e?.timestamp);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
}

function readShapes(signature, position, { preferMainnet = false, mainnetOnly = false, priority = 0 } = {}) {
  return txShapes.load(`3|${signature}|${position}`, async () => {
    const tx = await limited(() => rpcResult(
      "getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }], { preferMainnet, mainnetOnly }
    ), priority, preferMainnet || mainnetOnly);
    if (!tx) throw new Error("Transaction unavailable");
    return shapesInTransaction(tx, position);
  });
}

export function priceAtFromCandles(rows, at, binStep) {
  const ok = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const list = (Array.isArray(rows) ? rows : [])
    .filter((c) => Number.isFinite(c?.timestamp) && ok(c.open) && ok(c.close) && ok(c.high) && ok(c.low))
    .sort((a, b) => a.timestamp - b.timestamp);
  const during = list.find((c) => c.timestamp <= at && at < c.timestamp + CANDLE_SEC);
  if (during) {
    const flat = during.high / during.low - 1 <= binStep / 10000 / 2;
    return flat ? { price: during.close, exact: true } : { price: during.open, exact: false };
  }
  const before = list.filter((c) => c.timestamp + CANDLE_SEC <= at).pop();
  return before ? { price: before.close, exact: true } : null;
}

async function priceAtOpen({ pool, createdAt, binStep }) {
  const meta = { failed: false };
  const url = `${DLMM_API}/pools/${pool}/ohlcv?timeframe=5m&start_time=${createdAt - CANDLE_LOOKBACK_SEC}&end_time=${createdAt + CANDLE_SEC}`;
  const data = await fetchJson(url, { timeout: TIMEOUTS.walletLp, meta });
  if (meta.failed) throw new Error("Candle lookup failed");
  return priceAtFromCandles(Array.isArray(data) ? data : data?.data, createdAt, binStep);
}

async function fetchHistoricalAdds(position) {
  const data = await fetchJson(`${DLMM_API}/positions/${position}/historical?event_type=add&order_direction=desc`, { timeout: TIMEOUTS.walletLp });
  if (!Array.isArray(data?.events)) throw new Error("No events");
  return data.events.filter((e) => e?.eventType === "add" && typeof e.signature === "string");
}

/** @param {string} position @param {boolean} closed @param {any} price @param {any[] | null} [prefetchedEvents] */
async function strategyOf(position, closed, price, prefetchedEvents = null) {
  const events = prefetchedEvents ?? await fetchHistoricalAdds(position);
  const newest = events.slice(0, LP_STRATEGY_MAX_ADDS), nowSec = Math.floor(Date.now() / 1000);
  let priceFailed = false, failed = 0;
  const eagerCandles = price && (!events.length || events.length > newest.length)
    ? priceAtOpen(price).catch(() => { priceFailed = true; return null; }) : null;
  const openingIdx = events.length > 0 && events.length <= newest.length ? newest.length - 1 : -1;
  const priorityOf = new Array(newest.length);
  newest.map((e, i) => ({ i, usd: (Number(e.amountXUsd) || 0) + (Number(e.amountYUsd) || 0) }))
    .sort((a, b) => (a.i === openingIdx ? -1 : b.i === openingIdx ? 1 : b.usd - a.usd || a.i - b.i))
    .forEach((item, rank) => { priorityOf[item.i] = rank; });

  const adds = await Promise.all(newest.map(async (e, i) => {
    const ts = eventTimestampSec(e), age = ts != null ? nowSec - ts : null;
    return {
      shapes: await readShapes(e.signature, position, {
        preferMainnet: age != null && age > PUBLICNODE_HISTORY_SEC,
        mainnetOnly: age != null && age > MAINNET_ONLY_AGE_SEC,
        priority: priorityOf[i],
      }).catch(() => { failed++; return []; }),
      usdX: Number(e.amountXUsd) || 0, usdY: Number(e.amountYUsd) || 0,
    };
  }));
  const first = events.length && events.length <= newest.length ? adds[adds.length - 1] : null;
  const entryBin = first?.shapes.find((sh) => Number.isInteger(sh.activeId))?.activeId ?? null;
  const atOpen = eagerCandles ? await eagerCandles
    : (entryBin == null && price ? await priceAtOpen(price).catch(() => { priceFailed = true; return null; }) : null);
  const retry = failed > 0 || priceFailed, final = closed && !retry;
  const result = combineShapes(adds, events.length);
  const base = { entryBin, entryPrice: atOpen?.price ?? null, entryExact: atOpen ? atOpen.exact : null, closed: final, retry };
  return result ? { ...result, ...base } : { label: null, mix: [], adds: events.length, read: 0, ...base };
}

export function lpStrategies(positions) {
  return new Promise((resolve) => mirror.whenReady(resolve)).then(async () => {
    const items = positions.map(({ address, closed, price = null }) => ({
      address, closed, price, key: `5|${address}|${closed ? 1 : 0}|${price ? 1 : 0}`,
    }));
    /** @type {Map<string, any[] | Error>} */
    const prefetched = new Map();
    const uncached = [...new Set(items.filter((it) => !strategies.has(it.key)).map((it) => it.address))];
    if (uncached.length > 1) {
      await Promise.all(uncached.map(async (addr) => {
        try { prefetched.set(addr, await fetchHistoricalAdds(addr)); }
        catch (err) { prefetched.set(addr, err instanceof Error ? err : new Error("No events")); }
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
      } catch { return [address, null]; }
    }));
    return Object.fromEntries(entries);
  });
}
