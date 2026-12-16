// Open DLMM position liquidity per bin via batched getMultipleAccounts
import { DLMM_PROGRAM, LP_BINS_MAX_WIDTH } from "../shared/protocol.js";
import { base58Decode, findProgramAddress } from "../shared/solana.js";
import { mapLimit, rpc } from "./http.js";
import { createCache } from "./cache.js";

// PublicNode caps getMultipleAccounts at 10 accounts per request.
const BINS_PER_ARRAY = 70, MAX_ACCOUNTS = 10, CHUNK_CONCURRENCY = 4;
const POSITION = { disc: [117, 176, 212, 199, 245, 180, 133, 182], pair: 8, shares: 72, lower: 7912, upper: 7916, extended: 8120, extStride: 112, baseSize: 8120 };
const BIN_ARRAY = { disc: [92, 142, 92, 220, 5, 148, 70, 181], index: 8, pair: 24, bins: 56, binSize: 144, size: 56 + 70 * 144 };
const LB_PAIR = { disc: [33, 11, 49, 98, 181, 101, 177, 13], activeId: 76, binStep: 80, minSize: 84 };
const cache = createCache({ ttl: 60_000, max: 200 });

export function base64Bytes(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  try {
    const bin = atob(text), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const validAcct = (b, spec, pairAt, poolKey) =>
  b && b.length >= 8 && spec.disc.every((v, i) => b[i] === v) &&
  (!poolKey || (poolKey.length === 32 && poolKey.every((v, i) => b[pairAt + i] === v)));
const u64 = (dv, at) => dv.getBigUint64(at, true);
const u128 = (dv, at) => dv.getBigUint64(at, true) | (dv.getBigUint64(at + 8, true) << 64n);
const readBin = (dv, at) => ({ x: u64(dv, at), y: u64(dv, at + 8), supply: u128(dv, at + 32) });

export const binArrayIndex = (binId) => Math.floor(binId / BINS_PER_ARRAY);

function i64Le(n) {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigInt64(0, BigInt(n), true);
  return out;
}

const SEED = new TextEncoder().encode("bin_array"), PROGRAM_BYTES = base58Decode(DLMM_PROGRAM);
const arrayAddresses = createCache({ max: 2000 });

async function binArrayAddress(pool, index) {
  const key = `${pool}:${index}`;
  let address = arrayAddresses.get(key);
  if (!address) {
    address = await findProgramAddress([SEED, base58Decode(pool), i64Le(index)], PROGRAM_BYTES);
    if (address) arrayAddresses.set(key, address);
  }
  return address;
}

export function decodePosition(bytes, poolKey) {
  if (!bytes || bytes.length < POSITION.baseSize || !validAcct(bytes, POSITION, POSITION.pair, poolKey)) return null;
  const dv = view(bytes), lower = dv.getInt32(POSITION.lower, true), upper = dv.getInt32(POSITION.upper, true), width = upper - lower + 1;
  if (width < 1 || width > LP_BINS_MAX_WIDTH || bytes.length < POSITION.baseSize + Math.max(0, width - BINS_PER_ARRAY) * POSITION.extStride) return null;
  const shares = Array.from({ length: width }, (_, i) => u128(dv,
    i < BINS_PER_ARRAY ? POSITION.shares + i * 16 : POSITION.extended + (i - BINS_PER_ARRAY) * POSITION.extStride));
  return { lower, upper, shares };
}

export function decodeBinArray(bytes, poolKey) {
  if (!bytes || bytes.length < BIN_ARRAY.size || !validAcct(bytes, BIN_ARRAY, BIN_ARRAY.pair, poolKey)) return null;
  const dv = view(bytes);
  return {
    index: Number(dv.getBigInt64(BIN_ARRAY.index, true)),
    bins: Array.from({ length: BINS_PER_ARRAY }, (_, i) => readBin(dv, BIN_ARRAY.bins + i * BIN_ARRAY.binSize)),
  };
}

function decodeBinArrayForPosition(bytes, poolKey, expectedIndex, position) {
  if (!bytes || bytes.length < BIN_ARRAY.size || !validAcct(bytes, BIN_ARRAY, BIN_ARRAY.pair, poolKey)) return null;
  const dv = view(bytes), index = Number(dv.getBigInt64(BIN_ARRAY.index, true));
  if (index !== expectedIndex) return null;
  const bins = new Array(BINS_PER_ARRAY), arrayStart = index * BINS_PER_ARRAY;
  const startBin = Math.max(position.lower, arrayStart), endBin = Math.min(position.upper, arrayStart + BINS_PER_ARRAY - 1);
  for (let id = startBin; id <= endBin; id++) {
    if (position.shares[id - position.lower] === 0n) continue;
    const offset = id - arrayStart;
    bins[offset] = readBin(dv, BIN_ARRAY.bins + offset * BIN_ARRAY.binSize);
  }
  return { index, bins };
}

function decodeLbPair(bytes) {
  if (!bytes || bytes.length < LB_PAIR.minSize || !validAcct(bytes, LB_PAIR, 0, null)) return null;
  const dv = view(bytes), binStep = dv.getUint16(LB_PAIR.binStep, true);
  return binStep > 0 ? { activeId: dv.getInt32(LB_PAIR.activeId, true), binStep } : null;
}

/** @typedef {{ lowerBinId: number, upperBinId: number, activeBinId: number, bins: Array<[number, number]> }} LpBins */

/** @returns {LpBins | null} */
export function positionBins(position, pair, arrays) {
  const step = 1 + pair.binStep / 10000, bins = [];
  for (let i = 0; i < position.shares.length; i++) {
    const share = position.shares[i];
    if (share === 0n) { bins.push([0, 0]); continue; }
    const id = position.lower + i, index = binArrayIndex(id);
    const bin = arrays.get(index)?.bins[id - index * BINS_PER_ARRAY];
    if (!bin) return null;
    if (bin.supply === 0n) { bins.push([0, 0]); continue; }
    const x = Number((share * bin.x) / bin.supply), y = Number((share * bin.y) / bin.supply);
    const xVal = x > 0 ? x * Math.pow(step, id) : 0;
    if ((x > 0 && !(xVal > 0)) || !Number.isFinite(xVal) || !Number.isFinite(y)) return null;
    bins.push([xVal, y]);
  }
  return { lowerBinId: position.lower, upperBinId: position.upper, activeBinId: pair.activeId, bins };
}

async function readAccounts(addresses) {
  const chunks = [];
  for (let i = 0; i < addresses.length; i += MAX_ACCOUNTS) chunks.push(addresses.slice(i, i + MAX_ACCOUNTS));
  const answers = new Array(chunks.length);
  await mapLimit(chunks.map((chunk, c) => [chunk, c]), CHUNK_CONCURRENCY, async ([chunk, c]) => {
    answers[c] = await rpc("getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }]).catch(() => null);
  });
  const out = new Map();
  let validChunks = 0;
  chunks.forEach((chunk, c) => {
    const answer = answers[c];
    if (!Array.isArray(answer?.value) || answer.value.length !== chunk.length) return;
    validChunks++;
    chunk.forEach((addr, k) => {
      const data = answer.value[k]?.data;
      out.set(addr, Array.isArray(data) && data[1] === "base64" ? base64Bytes(data[0]) : null);
    });
  });
  return validChunks > 0 || !chunks.length ? out : null;
}

async function arraysFor(pool, lower, upper) {
  const start = binArrayIndex(lower), count = Math.max(0, binArrayIndex(upper) - start + 1);
  return Promise.all(Array.from({ length: count }, async (_, i) => ({ index: start + i, address: await binArrayAddress(pool, start + i) })));
}

/** @type {Map<string, Promise<LpBins | null>>} */
const inFlight = new Map();

/** @param {Array<{ address: string, pool: string, lowerBinId: number, upperBinId: number }>} wanted @returns {Promise<Map<string, LpBins | null>>} */
async function fetchLpBinsBatch(wanted) {
  /** @type {Map<string, LpBins | null>} */
  const batchOut = new Map();
  const plan = await Promise.all(wanted.map(async (p) => ({ ...p, arrays: await arraysFor(p.pool, p.lowerBinId, p.upperBinId) })));
  const accounts = await readAccounts([...new Set(plan.flatMap((p) => [p.address, p.pool, ...p.arrays.map((a) => a.address)]))]);
  if (!accounts) { for (const p of wanted) batchOut.set(`${p.address}:${p.pool}`, null); return batchOut; }

  const decoded = plan.map((p) => {
    const poolKey = base58Decode(p.pool);
    return { p, poolKey, position: decodePosition(accounts.get(p.address), poolKey), pair: decodeLbPair(accounts.get(p.pool)), arrays: /** @type {Array<{ index: number, address: string }>} */ ([]) };
  });
  const more = [];
  await Promise.all(decoded.map(async (d) => {
    if (!d.position) return;
    d.arrays = d.position.lower === d.p.lowerBinId && d.position.upper === d.p.upperBinId
      ? d.p.arrays : await arraysFor(d.p.pool, d.position.lower, d.position.upper);
    for (const a of d.arrays) if (!accounts.has(a.address)) more.push(a.address);
  }));
  if (more.length) { const extra = await readAccounts([...new Set(more)]); if (extra) for (const [k, v] of extra) accounts.set(k, v); }

  for (const d of decoded) {
    const key = `${d.p.address}:${d.p.pool}`;
    /** @type {LpBins | null} */
    let bins = null;
    if (d.position && d.pair && d.arrays.every((a) => accounts.has(a.address))) {
      const arrays = new Map();
      for (const a of d.arrays) {
        const arr = decodeBinArrayForPosition(accounts.get(a.address), d.poolKey, a.index, d.position);
        if (arr) arrays.set(a.index, arr);
      }
      bins = positionBins(d.position, d.pair, arrays);
    }
    batchOut.set(key, bins);
    if (bins || (accounts.get(d.p.address) && !d.position)) cache.set(key, bins);
  }
  return batchOut;
}

export async function lpBins(positions) {
  /** @type {Record<string, LpBins | null>} */
  const result = {};
  const wanted = [], wantedKeys = new Set();
  /** @type {Array<{ address: string, promise: Promise<LpBins | null> }>} */
  const joined = [];
  for (const p of positions) {
    const key = `${p.address}:${p.pool}`, hit = cache.get(key);
    if (hit !== undefined) result[p.address] = hit;
    else if (inFlight.has(key)) joined.push({ address: p.address, promise: /** @type {Promise<LpBins | null>} */ (inFlight.get(key)) });
    else if (!wantedKeys.has(key)) { wantedKeys.add(key); wanted.push(p); }
  }
  if (wanted.length) {
    const batchP = fetchLpBinsBatch(wanted).catch(() => new Map(wanted.map((p) => [`${p.address}:${p.pool}`, null])));
    for (const p of wanted) {
      const key = `${p.address}:${p.pool}`, posP = batchP.then((m) => m.get(key) ?? null);
      inFlight.set(key, posP);
      posP.finally(() => { if (inFlight.get(key) === posP) inFlight.delete(key); });
    }
    const batchOut = await batchP;
    for (const p of wanted) result[p.address] = batchOut.get(`${p.address}:${p.pool}`) ?? null;
  }
  await Promise.all(joined.map(async ({ address, promise }) => { result[address] = await promise; }));
  return result;
}
