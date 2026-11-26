// An open DLMM position's bins (src/bg/bins.js): account decoding, the share math, the one batched
// RPC call; and the bars the card draws from them (src/cards/wallet.js).
import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, CORE } from "./load.js";

// Values made inside the sandbox are another realm's objects: copied into this one to compare
const same = (actual, expected, message) => assert.deepEqual(structuredClone(actual), expected, message);

// A real pool and one of its bin arrays (index 114), checked on mainnet on 19 Nov 2026
const LIVE_POOL = "7qZPiJ2Lvwh9DV9gUBH2EwConBE3RUrAvGRjpN8vTjtT";
const LIVE_ARRAY_114 = "9swRAxS1KvFX8WNbUiNkNAfFB32pSnAG82HhLVU4sz3m";
const POSITION = "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u";

const DISC = {
  position: [117, 176, 212, 199, 245, 180, 133, 182],
  binArray: [92, 142, 92, 220, 5, 148, 70, 181],
  lbPair: [33, 11, 49, 98, 181, 101, 177, 13],
};

function u128(buf, at, value) {
  buf.writeBigUInt64LE(BigInt(value) & ((1n << 64n) - 1n), at);
  buf.writeBigUInt64LE(BigInt(value) >> 64n, at + 8);
}

// A PositionV2 account: shares[i] for bin lower + i
function positionBytes(M, pool, lower, shares, { disc = DISC.position } = {}) {
  const extra = Math.max(0, shares.length - 70);
  const buf = Buffer.alloc(8120 + extra * 112);
  Buffer.from(disc).copy(buf, 0);
  Buffer.from(M.solana.base58Decode(pool)).copy(buf, 8);
  shares.forEach((s, i) => u128(buf, i < 70 ? 72 + i * 16 : 8120 + (i - 70) * 112, s));
  buf.writeInt32LE(lower, 7912);
  buf.writeInt32LE(lower + shares.length - 1, 7916);
  return buf;
}

// A BinArray account: bins (by bin id) -> { x, y, supply }
function binArrayBytes(M, pool, index, bins) {
  const buf = Buffer.alloc(56 + 70 * 144);
  Buffer.from(DISC.binArray).copy(buf, 0);
  buf.writeBigInt64LE(BigInt(index), 8);
  Buffer.from(M.solana.base58Decode(pool)).copy(buf, 24);
  for (const [id, b] of Object.entries(bins)) {
    const at = 56 + (Number(id) - index * 70) * 144;
    buf.writeBigUInt64LE(BigInt(b.x), at);
    buf.writeBigUInt64LE(BigInt(b.y), at + 8);
    u128(buf, at + 32, b.supply);
  }
  return buf;
}

function lbPairBytes(activeId, binStep) {
  const buf = Buffer.alloc(904);
  Buffer.from(DISC.lbPair).copy(buf, 0);
  buf.writeInt32LE(activeId, 76);
  buf.writeUInt16LE(binStep, 80);
  return buf;
}

test("bin array index rounds toward −∞, like the program", () => {
  const { bg } = loadBackground();
  same([0, 69, 70, 139, -1, -70, -71].map(bg.binArrayIndex), [0, 0, 1, 1, -1, -1, -2]);
});

test("base64 decoding matches Node's", () => {
  const { bg } = loadBackground();
  for (const n of [0, 1, 2, 3, 4, 100, 8121]) {
    const bytes = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) % 256));
    assert.deepEqual(Buffer.from(bg.base64Bytes(bytes.toString("base64"))), bytes);
  }
  assert.equal(bg.base64Bytes("a$b"), null);
});

test("a position decodes its shares, past 70 bins too, and refuses another account or pool", () => {
  const M = loadBackground();
  const shares = Array.from({ length: 75 }, (_, i) => (BigInt(i + 1) << 70n) + 5n);
  const bytes = positionBytes(M, LIVE_POOL, -10, shares);
  const pos = M.bg.decodePosition(new Uint8Array(bytes), M.solana.base58Decode(LIVE_POOL));
  assert.equal(pos.lower, -10);
  assert.equal(pos.upper, 64);
  same(pos.shares, shares);

  assert.equal(M.bg.decodePosition(new Uint8Array(bytes), M.solana.base58Decode(POSITION)), null, "another pool");
  assert.equal(M.bg.decodePosition(new Uint8Array(positionBytes(M, LIVE_POOL, 0, [1n], { disc: DISC.binArray }))), null, "another account type");
  assert.equal(M.bg.decodePosition(new Uint8Array(bytes.subarray(0, 8120 + 4 * 112))), null, "cut short");
});

test("a bin's part is shares / supply of its amounts, X valued at the bin's price", () => {
  const M = loadBackground();
  const pool = LIVE_POOL;
  const position = M.bg.decodePosition(new Uint8Array(positionBytes(M, pool, 69, [1n, 2n, 0n])));
  const arrays = new Map([
    [0, M.bg.decodeBinArray(new Uint8Array(binArrayBytes(M, pool, 0, { 69: { x: 0, y: 1000, supply: 4 } })))],
    [1, M.bg.decodeBinArray(new Uint8Array(binArrayBytes(M, pool, 1, { 70: { x: 600, y: 300, supply: 6 }, 71: { x: 5, y: 0, supply: 0 } })))],
  ]);
  const out = M.bg.positionBins(position, { activeId: 70, binStep: 100 }, arrays);
  same(out.bins[0], [0, 250]);
  assert.equal(out.bins[1][1], 100);
  assert.ok(Math.abs(out.bins[1][0] - 200 * 1.01 ** 70) < 1e-6);
  same(out.bins[2], [0, 0], "no shares, or an empty bin");
  same([out.lowerBinId, out.upperBinId, out.activeBinId], [69, 71, 70]);
  assert.equal(M.bg.positionBins(position, { activeId: 70, binStep: 100 }, new Map([[0, arrays.get(0)]])), null, "a bin array missing");
});

test("bin array addresses are the program's (a live one)", async () => {
  const M = loadBackground();
  let asked = null;
  M.bg.rpc = async (method, [list]) => {
    asked = list;
    return { value: list.map(() => null) };
  };
  await M.bg.lpBins([{ address: POSITION, pool: LIVE_POOL, lowerBinId: 7980, upperBinId: 8000 }]);
  same(asked, [POSITION, LIVE_POOL, LIVE_ARRAY_114]);
});

test("lpBins: one call for every position, a cache, and null (not kept) when the RPC fails", async () => {
  const M = loadBackground();
  const pool = LIVE_POOL;
  const accounts = new Map();
  const put = (address, buf) => accounts.set(address, { data: [buf.toString("base64"), "base64"] });
  put(POSITION, positionBytes(M, pool, 8019, [10n, 10n, 10n]));
  put(pool, lbPairBytes(8020, 10));
  put(LIVE_ARRAY_114, binArrayBytes(M, pool, 114, { 8019: { x: 0, y: 50, supply: 10 }, 8020: { x: 5, y: 5, supply: 10 }, 8021: { x: 50, y: 0, supply: 10 } }));
  let calls = 0;
  M.bg.rpc = async (method, [list, opts]) => {
    calls++;
    assert.equal(method, "getMultipleAccounts");
    assert.equal(opts.encoding, "base64");
    return { value: list.map((a) => accounts.get(a) ?? null) };
  };
  const ask = () => M.bg.lpBins([{ address: POSITION, pool, lowerBinId: 8019, upperBinId: 8021 }]);
  const first = (await ask())[POSITION];
  assert.equal(calls, 1);
  assert.equal(first.activeBinId, 8020);
  same(first.bins.map(([x, y]) => [x > 0, y > 0]), [[false, true], [true, true], [true, false]]);
  await ask();
  assert.equal(calls, 1, "served from the cache");

  // Every RPC down: null, and asked again next time (not kept)
  const other = loadBackground();
  let downCalls = 0;
  other.bg.rpc = async () => { downCalls++; return null; };
  const again = () => other.bg.lpBins([{ address: POSITION, pool, lowerBinId: 8019, upperBinId: 8021 }]);
  same(await again(), { [POSITION]: null });
  await again();
  assert.equal(downCalls, 2);
});

test("lpBins reads a range moved since the API's answer in a second call", async () => {
  const M = loadBackground();
  const pool = LIVE_POOL;
  const accounts = new Map();
  const put = (address, buf) => accounts.set(address, { data: [buf.toString("base64"), "base64"] });
  put(POSITION, positionBytes(M, pool, 8050, [1n])); // the API said 7990–8000 (array 114); now array 115
  put(pool, lbPairBytes(8050, 10));
  const lists = [];
  M.bg.rpc = async (method, [list]) => {
    lists.push(list);
    return { value: list.map((a) => accounts.get(a) ?? null) };
  };
  const address115 = await M.solana.findProgramAddress(
    [new TextEncoder().encode("bin_array"), M.solana.base58Decode(pool), new Uint8Array(new BigInt64Array([115n]).buffer)],
    M.solana.base58Decode("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo"));
  put(address115, binArrayBytes(M, pool, 115, { 8050: { x: 7, y: 7, supply: 1 } }));
  const out = (await M.bg.lpBins([{ address: POSITION, pool, lowerBinId: 7990, upperBinId: 8000 }]))[POSITION];
  assert.equal(lists.length, 2);
  same(lists[1], [address115]);
  assert.equal(out.lowerBinId, 8050);
});

test("bars: wide positions are grouped, heights in % of the tallest, empty bins stay 0", () => {
  const M = loadMetAgent([...CORE, "src/cards/wallet.js"]);
  const bins = (n, f) => ({ lowerBinId: 0, upperBinId: n - 1, activeBinId: 0, bins: Array.from({ length: n }, (_, i) => f(i)) });
  const few = M.walletBinBars(bins(4, (i) => [i, 0]));
  same(few.map((b) => b.h), [0, 33, 67, 100]);
  const wide = M.walletBinBars(bins(475, () => [0, 1]));
  assert.equal(wide.length, 68); // groups of 7
  assert.equal(wide[0].y, 7);
  assert.equal(wide.at(-1).y, 475 - 67 * 7);
  same(M.walletBinBars(bins(2, (i) => (i ? [1000, 0] : [1, 0]))).map((b) => b.h), [4, 100], "a tiny bin stays visible");
  same(M.walletBinBars(bins(2, () => [NaN, -1])).map((b) => b.h), [0, 0], "bad numbers count as nothing");
});

test("positionBins guards 0 * Infinity -> NaN on empty X at extreme bin IDs and rejects non-zero overflow", () => {
  const { bg } = loadBackground();
  const id = 50000;
  const idx = bg.binArrayIndex(id);
  const offset = id - idx * 70;
  const base = { pool: LIVE_POOL, lower: id, upper: id, shares: [1n] };
  const pair = { activeId: id, binStep: 200 }; // 1.02 ** 50000 overflows to Infinity

  const binsZeroX = [];
  binsZeroX[offset] = { x: 0n, y: 123n, supply: 1n };
  const resZeroX = bg.positionBins(base, pair, new Map([[idx, { bins: binsZeroX }]]));
  same(resZeroX.bins, [[0, 123]], "x === 0n produces 0 instead of 0 * Infinity = NaN");

  const binsNonZeroX = [];
  binsNonZeroX[offset] = { x: 10n, y: 0n, supply: 1n };
  assert.equal(bg.positionBins(base, pair, new Map([[idx, { bins: binsNonZeroX }]])), null, "non-finite x * step^id returns null");
});

test("positionBins tolerates missing uninitialized BinArray for zero-share bins and rejects X underflow", () => {
  const M = loadBackground();
  const pool = LIVE_POOL;
  // Bins 69 (array 0, share 1n) and 70 (array 1, share 0n — uninitialized array 1 missing from map)
  const position = M.bg.decodePosition(new Uint8Array(positionBytes(M, pool, 69, [1n, 0n])));
  const array0 = M.bg.decodeBinArray(new Uint8Array(binArrayBytes(M, pool, 0, { 69: { x: 0, y: 400, supply: 2 } })));
  const out = M.bg.positionBins(position, { activeId: 69, binStep: 100 }, new Map([[0, array0]]));
  same(out.bins, [[0, 200], [0, 0]], "missing BinArray for a zero-share bin does not fail the chart");

  // Extreme negative bin ID where step^id underflows to 0 while x > 0: must return null instead of silent 0
  const negId = -50000;
  const negIdx = M.bg.binArrayIndex(negId);
  const negOff = negId - negIdx * 70;
  const negBins = [];
  negBins[negOff] = { x: 10n, y: 0n, supply: 1n };
  assert.equal(
    M.bg.positionBins({ pool, lower: negId, upper: negId, shares: [1n] }, { activeId: negId, binStep: 200 }, new Map([[negIdx, { bins: negBins }]])),
    null,
    "underflowed x * step^id returns null"
  );
});
