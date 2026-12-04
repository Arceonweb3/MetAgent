// LP Planner data (src/bg/lpplanner.js + the #7/#8 clients in src/bg/coingecko.js + poolLiveBins in
// src/bg/bins.js), checked against real answers saved on 4 Dec 2026 in tests/fixtures/coingecko/:
//   jup-sol-ohlcv-token.json  JUP/SOL DLMM pool C8Gr6…, 72 hourly + 30 daily candles in SOL per JUP
//   jup-sol-trades.json       its 24 newest trades
//   meteora-jup-sol.json      Meteora's Data API answer for the same pool (fields the planner reads)
//   young-dog-sol-hour-token.json  a DAMM v2 pool 1 hour old: a single candle
// The numbers in the asserts can be checked by hand from those files.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadBackground } from "./load.js";

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/coingecko", name), "utf8"));
const same = (actual, expected, message) => assert.deepEqual(structuredClone(actual), expected, message);
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} not within ${tolerance} of ${expected}`);

const POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SOL = "So11111111111111111111111111111111111111112";
const YOUNG = "Rc1kaoEQDG6yQ9ZGbs9DmTTTK4Voz21FrVR4RmnEu5N";
const PROXY = "metagent-proxy.metagent.workers.dev";

const OHLCV = fixture("jup-sol-ohlcv-token.json");
const TRADES = fixture("jup-sol-trades.json");
const METEORA = fixture("meteora-jup-sol.json");
const YOUNG_HOUR = fixture("young-dog-sol-hour-token.json");

// ── Parsing (pure) ──

test("hourly candles come back oldest first, in SOL per JUP", () => {
  const { bg } = loadBackground();
  const h = bg.parseOhlcv(OHLCV.hour, "hour", "token");
  assert.equal(h.candles.length, 72);
  assert.equal(h.seconds, 3600);
  same([h.base, h.quote, h.currency], [JUP, SOL, "token"]);
  // CoinGecko sends newest first: the fixture's last row is the oldest candle
  same(h.candles[0], { t: 1796133600, open: 0.0033357407, high: 0.0033357407, low: 0.003325459, close: 0.0033257387, volume: 339.93978 });
  assert.equal(h.candles[71].t, 1796389200);
  assert.equal(h.candles[71].close, 0.0034609089);
  assert.ok(h.candles.every((c, i) => i === 0 || c.t - h.candles[i - 1].t === 3600), "72 hours in a row, no gaps in this sample");
  const d = bg.parseOhlcv(OHLCV.day, "day", "token");
  same([d.candles.length, d.seconds, d.candles[0].t, d.candles[29].t], [30, 86400, 1793836800, 1796342400]);
});

test("bad candle rows are dropped and a repeated time keeps the last row", () => {
  const { bg } = loadBackground();
  const answer = { data: { attributes: { ohlcv_list: [
    [300, 1, 2, 0.5, 1.5, 10],
    [200, 1, 2, 0.5, 1.5, -4],   // negative volume → 0
    [200, 1, 3, 0.5, 2, 7],      // same time again: this one wins
    [100, 0, 2, 0.5, 1.5, 10],   // zero price
    [150, 1, 0.4, 0.5, 1, 10],   // high below low
    ["x", 1, 2, 0.5, 1.5, 10],   // no time
    [400, 1, 2, null, 1.5, 10],  // missing low
  ] } }, meta: {} };
  const out = bg.parseOhlcv(answer, "hour", "usd");
  same(out.candles, [
    { t: 200, open: 1, high: 3, low: 0.5, close: 2, volume: 7 },
    { t: 300, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
  ]);
  same([out.base, out.quote], [null, null]);
  assert.equal(bg.parseOhlcv({ data: {} }, "hour", "usd"), null);
});

test("trades come back newest first, sized in USD, anomalous ones dropped", () => {
  const { bg } = loadBackground();
  const trades = bg.parseTrades(TRADES);
  assert.equal(trades.length, 24);
  same(trades[0], {
    t: 1796389960, side: "sell", usd: 0.067815263515086608134579421948589827481225436033028720146732842778284,
    fromMint: JUP, toMint: SOL, fromAmount: 0.297651, toAmount: 0.001030143,
  });
  assert.ok(trades.every((x, i) => i === 0 || x.t <= trades[i - 1].t), "newest first");
  assert.ok(trades.every((x) => x.side === "buy" || x.side === "sell"));
  // A sell of JUP is JUP → SOL; a buy is SOL → JUP
  assert.ok(trades.every((x) => (x.side === "sell" ? x.fromMint === JUP : x.toMint === JUP)));

  const marked = structuredClone(TRADES);
  marked.data[0].attributes.is_anomalous = true;
  marked.data[1].attributes.volume_in_usd = null;
  assert.equal(bg.parseTrades(marked).length, 22);
  assert.equal(bg.parseTrades({}), null);
});

// ── Turning prices the pool's way (pure) ──

test("JUP is the pool's X token, so CoinGecko's candles are used as they come", () => {
  const { bg } = loadBackground();
  const h = bg.plannerHistory(bg.parseOhlcv(OHLCV.hour, "hour", "token"), "hour", JUP, SOL);
  same([h.flipped, h.volumeMint, h.count, h.need, h.enough], [false, SOL, 72, 24, true]);
  // CoinGecko's last close and Meteora's own price for the same pool agree within 0.2%
  near(h.candles[71].close / METEORA.current_price, 1, 0.002, "close vs Meteora price");
});

test("when CoinGecko's base token is the pool's Y, every price is inverted and high/low swap", () => {
  const { bg } = loadBackground();
  const h = bg.plannerHistory(bg.parseOhlcv(OHLCV.hour, "hour", "token"), "hour", SOL, JUP);
  const raw = OHLCV.hour.data.attributes.ohlcv_list[0]; // the newest candle: [t, o, h, l, c, v]
  const c = h.candles[71];
  same([h.flipped, h.volumeMint], [true, SOL], "volume stays in CoinGecko's quote token, which is X here");
  near(c.close, 1 / raw[4], 1e-9, "close"); // ≈ 288.94 JUP per SOL
  near(c.high, 1 / raw[3], 1e-9, "high = 1 / low");
  near(c.low, 1 / raw[2], 1e-9, "low = 1 / high");
  assert.equal(c.volume, raw[5]);
});

test("candles in USD, or of other tokens, are not used as a bin price", () => {
  const { bg } = loadBackground();
  const hour = bg.parseOhlcv(OHLCV.hour, "hour", "token");
  assert.equal(bg.orientCandles({ ...hour, currency: "usd" }, JUP, SOL), null);
  assert.equal(bg.orientCandles(hour, JUP, YOUNG), null);
  assert.equal(bg.plannerHistory(null, "hour", JUP, SOL), null);
});

test("a pool one hour old has 'not enough history'", () => {
  const { bg } = loadBackground();
  const ohlcv = bg.parseOhlcv(YOUNG_HOUR, "hour", "token");
  const h = bg.plannerHistory(ohlcv, "hour", "3gupK1DZetavWQQtBQVaD3pBC8JuoNm78jX7c7huH4Z1", SOL);
  same([h.count, h.need, h.enough], [1, 24, false]);
  // 23 hourly candles are still too few; 24 are enough. A week of days is the bar for daily candles.
  const rows = (n, step) => ({ ...ohlcv, candles: Array.from({ length: n }, (_, i) => ({ ...ohlcv.candles[0], t: i * step })) });
  assert.equal(bg.plannerHistory(rows(23, 3600), "hour", ohlcv.base, SOL).enough, false);
  assert.equal(bg.plannerHistory(rows(24, 3600), "hour", ohlcv.base, SOL).enough, true);
  same([6, 7].map((n) => bg.plannerHistory(rows(n, 86400), "day", ohlcv.base, SOL).enough), [false, true]);
});

test("bin price: bin 156 at bin step 80 is Meteora's JUP/SOL price", () => {
  const { bg } = loadBackground();
  // 1.008^156 × 10^(6 − 9) = 0.0034661… SOL per JUP (JUP has 6 decimals, SOL 9)
  near(bg.binPrice(156, 80, 6, 9), METEORA.current_price, 1e-12, "bin 156");
  near(bg.binPrice(157, 80, 6, 9) / bg.binPrice(156, 80, 6, 9), 1.008, 1e-12, "one bin up = +0.8%");
  same([bg.binPrice(156, 80, null, 9), bg.binPrice(156, 0, 6, 9), bg.binPrice(1.5, 80, 6, 9)], [null, null, null]);
});

// ── Combining the sources (pure) ──

const liveBins = { activeId: 156, binStep: 80, bins: [{ id: 155, x: 0, y: 5e9 }, { id: 156, x: 1e6, y: 1e9 }, { id: 157, x: 3e6, y: 0 }] };

test("all sources: fee and bin step from Meteora, price from the active bin, candles and trades from CoinGecko", () => {
  const { bg } = loadBackground();
  const out = bg.combinePlannerData({
    type: "DLMM", address: POOL, meteora: METEORA,
    hour: bg.parseOhlcv(OHLCV.hour, "hour", "token"), day: bg.parseOhlcv(OHLCV.day, "day", "token"),
    trades: bg.parseTrades(TRADES), bins: liveBins,
  });
  same(out.missing, []);
  same(out.tokenX, { mint: JUP, symbol: "JUP", decimals: 6 });
  same(out.tokenY, { mint: SOL, symbol: "SOL", decimals: 9 });
  same([out.baseFeePct, out.binStep, out.activeBinId], [0.15, 80, 156]);
  near(out.price, 0.003466115, 1e-9, "price from bin 156");
  same([out.hour.count, out.hour.enough, out.day.count, out.day.enough, out.trades.length], [72, true, 30, true, 24]);
  assert.equal(out.liveBins.length, 3);
});

test("a failed source is listed in missing and the rest still come back", () => {
  const { bg } = loadBackground();
  const out = bg.combinePlannerData({
    type: "DLMM", address: POOL, meteora: METEORA,
    hour: undefined, day: bg.parseOhlcv(OHLCV.day, "day", "token"), trades: undefined, bins: undefined,
  });
  same(out.missing, ["hour", "trades", "bins"]);
  same([out.hour, out.trades, out.liveBins, out.activeBinId], [null, null, null, null]);
  same([out.baseFeePct, out.binStep, out.price], [0.15, 80, METEORA.current_price], "Meteora's bin step and price stand in");
  assert.equal(out.day.count, 30);

  const noMeteora = bg.combinePlannerData({ type: "DAMM v2", address: YOUNG, meteora: null, hour: bg.parseOhlcv(YOUNG_HOUR, "hour", "token") });
  same(noMeteora.missing, ["meteora", "day", "trades"], "DAMM v2 has no bins to miss");
  assert.equal(noMeteora.hour, null, "without Meteora's tokens, the candles can't be turned the pool's way");
});

// ── Live bins from RPC ──

// A real pool and its bin array 114 (bins 7980–8049), from tests/bins.test.js
const LIVE_POOL = "7qZPiJ2Lvwh9DV9gUBH2EwConBE3RUrAvGRjpN8vTjtT";
const LIVE_ARRAY_114 = "9swRAxS1KvFX8WNbUiNkNAfFB32pSnAG82HhLVU4sz3m";

function lbPairBytes(activeId, binStep) {
  const buf = Buffer.alloc(904);
  Buffer.from([33, 11, 49, 98, 181, 101, 177, 13]).copy(buf, 0);
  buf.writeInt32LE(activeId, 76);
  buf.writeUInt16LE(binStep, 80);
  return buf;
}

function binArrayBytes(M, pool, index, bins) {
  const buf = Buffer.alloc(56 + 70 * 144);
  Buffer.from([92, 142, 92, 220, 5, 148, 70, 181]).copy(buf, 0);
  buf.writeBigInt64LE(BigInt(index), 8);
  Buffer.from(M.solana.base58Decode(pool)).copy(buf, 24);
  for (const [id, b] of Object.entries(bins)) {
    const at = 56 + (Number(id) - index * 70) * 144;
    buf.writeBigUInt64LE(BigInt(b.x), at);
    buf.writeBigUInt64LE(BigInt(b.y), at + 8);
  }
  return buf;
}

function rpcWith(M, accounts) {
  const asked = [];
  M.bg.rpc = async (method, [list]) => {
    asked.push(list);
    return { value: list.map((a) => (accounts.has(a) ? { data: [accounts.get(a).toString("base64"), "base64"] } : null)) };
  };
  return asked;
}

test("live bins: the pool account, then the bin arrays around the active bin; only bins holding liquidity", async () => {
  const M = loadBackground();
  const accounts = new Map([
    [LIVE_POOL, lbPairBytes(8020, 10)],
    [LIVE_ARRAY_114, binArrayBytes(M, LIVE_POOL, 114, { 8019: { x: 0, y: 50 }, 8020: { x: 5, y: 5 }, 8021: { x: 50, y: 0 } })],
  ]);
  const asked = rpcWith(M, accounts);
  const out = await M.bg.poolLiveBins(LIVE_POOL, { spread: 0 });
  same(asked, [[LIVE_POOL], [LIVE_ARRAY_114]]);
  same(out, { activeId: 8020, binStep: 10, bins: [{ id: 8019, x: 0, y: 50 }, { id: 8020, x: 5, y: 5 }, { id: 8021, x: 50, y: 0 }] });
  await M.bg.poolLiveBins(LIVE_POOL, { spread: 0 });
  assert.equal(asked.length, 2, "kept 10 s");
});

test("live bins: null for an account that isn't a DLMM pool, a rejection when the RPC is down", async () => {
  const M = loadBackground();
  rpcWith(M, new Map([[LIVE_POOL, Buffer.alloc(904)]]));
  assert.equal(await M.bg.poolLiveBins(LIVE_POOL), null);
  const other = loadBackground();
  other.bg.rpc = async () => null;
  await assert.rejects(other.bg.poolLiveBins(LIVE_POOL));
});

// ── Through the proxy (fake network) ──

function fakeFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, headers: init.headers || {} });
    const key = Object.keys(routes).find((part) => url.includes(part));
    const route = key ? routes[key] : { status: 404, json: {} };
    const { status = 200, json } = typeof route === "function" ? route(url) : route;
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => structuredClone(json) };
  };
  return { fetch, calls };
}

test("candles are asked for in the pool's token, 1,000 at a time, with the install ID, and kept 5 minutes", async () => {
  let clock = Date.UTC(2026, 11, 4, 12);
  const net = fakeFetch({ [`${PROXY}/v1/pool/${POOL}/ohlcv/hour`]: { json: OHLCV.hour } });
  const { bg } = loadBackground({ fetch: net.fetch, now: () => clock });
  const first = await bg.poolOhlcv(POOL, "hour");
  assert.equal(first.candles.length, 72);
  assert.equal(net.calls.length, 1);
  assert.ok(net.calls[0].url.endsWith(`/v1/pool/${POOL}/ohlcv/hour?limit=1000&currency=token`), net.calls[0].url);
  assert.match(net.calls[0].headers["X-MetAgent-Install"], /^[0-9a-f-]{36}$/);
  clock += 4 * 60_000;
  await bg.poolOhlcv(POOL, "hour");
  assert.equal(net.calls.length, 1, "4 minutes later: from the cache");
  clock += 61_000;
  await bg.poolOhlcv(POOL, "hour");
  assert.equal(net.calls.length, 2, "past 5 minutes: asked again");
  await assert.rejects(bg.poolOhlcv(POOL, "week"));
});

test("a failed candle request rejects, is not kept, and never pushes the pool scans onto DexScreener", async () => {
  let failing = true;
  const net = fakeFetch({
    "/ohlcv/": () => (failing ? { status: 500, json: {} } : { json: OHLCV.day }),
    "/trades": { status: 404, json: {} },
  });
  const { bg } = loadBackground({ fetch: net.fetch });
  await assert.rejects(bg.poolOhlcv(POOL, "day"));
  assert.equal(await bg.poolTrades(POOL), null, "404: CoinGecko doesn't know the pool");
  failing = false;
  const again = await bg.poolOhlcv(POOL, "day");
  assert.equal(again.candles.length, 30, "asked again right away: the failure wasn't kept and CoinGecko isn't being skipped");
});

test("lpPlannerData loads every source at once and lists what failed", async () => {
  const net = fakeFetch({
    [`${PROXY}/v1/pool/${POOL}/ohlcv/hour`]: { json: OHLCV.hour },
    [`${PROXY}/v1/pool/${POOL}/ohlcv/day`]: { json: OHLCV.day },
    [`${PROXY}/v1/pool/${POOL}/trades`]: { json: TRADES },
    [`dlmm.datapi.meteora.ag/pools/${POOL}`]: { json: METEORA },
  });
  const M = loadBackground({ fetch: net.fetch });
  M.bg.rpc = async () => null; // RPC down
  const out = await M.bg.lpPlannerData("DLMM", POOL);
  same(out.missing, ["bins"]);
  same([out.baseFeePct, out.binStep, out.hour.count, out.day.count, out.trades.length], [0.15, 80, 72, 30, 24]);
  assert.equal(out.price, METEORA.current_price, "no active bin: Meteora's price");
});
