/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: an open DLMM position's liquidity per bin
   (the bin chart on the wallet view's open cards)
   One getMultipleAccounts call per request reads, for every position:
   the position account (its liquidity shares per bin), its pool (the
   active bin) and the bin arrays its range touches (each bin's
   amounts and share supply). The position's part of a bin is
   shares / supply of the bin's X and Y. Bin-array addresses are
   derived locally from the range the data API gave, so nothing has
   to be read first. Layouts: Meteora's DLMM IDL, @meteora-ag/dlmm
   1.9.14 (checked against 272 live positions, 19 Nov 2026):
     PositionV2  8 disc · lb_pair @8 · liquidity_shares u128[70] @72
                 · lower_bin_id i32 @7912 · upper_bin_id @7916;
                 bins past 70 at @8120, 112 bytes each (share first)
     BinArray    8 disc · index i64 @8 · lb_pair @24 · bins @56,
                 70 × 144 bytes (amount_x u64 @0, amount_y u64 @8,
                 liquidity_supply u128 @32)
     LbPair      active_id i32 @76 · bin_step u16 @80
   A position whose account doesn't match (wrong type, pool or size)
   gets null: the card then shows the plain range bar, never a guess.
   ────────────────────────────────────────────────────────────── */

import { DLMM_PROGRAM, LP_BINS_MAX_WIDTH } from "../shared/protocol.js";
import { base58Decode, findProgramAddress } from "../shared/solana.js";
import { rpc } from "./http.js";
import { createCache } from "./cache.js";

const BINS_PER_ARRAY = 70;
const POSITION = { disc: [117, 176, 212, 199, 245, 180, 133, 182], pair: 8, shares: 72, lower: 7912, upper: 7916, extended: 8120, extStride: 112, baseSize: 8120 };
const BIN_ARRAY = { disc: [92, 142, 92, 220, 5, 148, 70, 181], index: 8, pair: 24, bins: 56, binSize: 144, size: 56 + 70 * 144 };
const LB_PAIR = { disc: [33, 11, 49, 98, 181, 101, 177, 13], activeId: 76, binStep: 80, minSize: 84 };
const MAX_ACCOUNTS = 100;                   // getMultipleAccounts' limit per call
const cache = createCache({ ttl: 60_000, max: 200 }); // open positions change: one minute

// ── Bytes ──
export function base64Bytes(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  try {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const hasDisc = (bytes, disc) => bytes.length >= 8 && disc.every((b, i) => bytes[i] === b);
const sameKey = (bytes, at, key) => key.length === 32 && key.every((b, i) => bytes[at + i] === b);
const u64 = (dv, at) => dv.getBigUint64(at, true);
const u128 = (dv, at) => dv.getBigUint64(at, true) | (dv.getBigUint64(at + 8, true) << 64n);

// floor(binId / 70), rounding toward −∞ like the program (bin −1 is in array −1)
export const binArrayIndex = (binId) => Math.floor(binId / BINS_PER_ARRAY);

function i64Le(n) {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigInt64(0, BigInt(n), true);
  return out;
}

const SEED = new TextEncoder().encode("bin_array");
const PROGRAM_BYTES = base58Decode(DLMM_PROGRAM);
const arrayAddresses = createCache({ max: 2000 }); // derived addresses never change

async function binArrayAddress(pool, index) {
  const key = `${pool}:${index}`;
  let address = arrayAddresses.get(key);
  if (!address) {
    address = await findProgramAddress([SEED, base58Decode(pool), i64Le(index)], PROGRAM_BYTES);
    if (address) arrayAddresses.set(key, address);
  }
  return address;
}

// ── Decoders (pure; null when the bytes aren't that account) ──

// { lower, upper, shares: BigInt[] } of a PositionV2 account
export function decodePosition(bytes, poolKey) {
  if (!bytes || bytes.length < POSITION.baseSize || !hasDisc(bytes, POSITION.disc)) return null;
  if (poolKey && !sameKey(bytes, POSITION.pair, poolKey)) return null;
  const dv = view(bytes);
  const lower = dv.getInt32(POSITION.lower, true);
  const upper = dv.getInt32(POSITION.upper, true);
  const width = upper - lower + 1;
  if (width < 1 || width > LP_BINS_MAX_WIDTH) return null;
  const extra = Math.max(0, width - BINS_PER_ARRAY);
  if (bytes.length < POSITION.baseSize + extra * POSITION.extStride) return null;
  const shares = [];
  for (let i = 0; i < width; i++) {
    shares.push(i < BINS_PER_ARRAY
      ? u128(dv, POSITION.shares + i * 16)
      : u128(dv, POSITION.extended + (i - BINS_PER_ARRAY) * POSITION.extStride));
  }
  return { lower, upper, shares };
}

// { index, bins: [{ x, y, supply }] × 70 } of a BinArray account
export function decodeBinArray(bytes, poolKey) {
  if (!bytes || bytes.length < BIN_ARRAY.size || !hasDisc(bytes, BIN_ARRAY.disc)) return null;
  if (poolKey && !sameKey(bytes, BIN_ARRAY.pair, poolKey)) return null;
  const dv = view(bytes);
  const bins = [];
  for (let i = 0; i < BINS_PER_ARRAY; i++) {
    const at = BIN_ARRAY.bins + i * BIN_ARRAY.binSize;
    bins.push({ x: u64(dv, at), y: u64(dv, at + 8), supply: u128(dv, at + 32) });
  }
  return { index: Number(dv.getBigInt64(BIN_ARRAY.index, true)), bins };
}

// Decodes only the bins of a BinArray that `position` actually holds non-zero shares in
function decodeBinArrayForPosition(bytes, poolKey, expectedIndex, position) {
  if (!bytes || bytes.length < BIN_ARRAY.size || !hasDisc(bytes, BIN_ARRAY.disc)) return null;
  if (poolKey && !sameKey(bytes, BIN_ARRAY.pair, poolKey)) return null;
  const dv = view(bytes);
  const index = Number(dv.getBigInt64(BIN_ARRAY.index, true));
  if (index !== expectedIndex) return null;
  const bins = new Array(BINS_PER_ARRAY);
  const arrayStart = index * BINS_PER_ARRAY;
  const startBin = Math.max(position.lower, arrayStart);
  const endBin = Math.min(position.upper, arrayStart + BINS_PER_ARRAY - 1);
  for (let id = startBin; id <= endBin; id++) {
    if (position.shares[id - position.lower] === 0n) continue;
    const offset = id - arrayStart;
    const at = BIN_ARRAY.bins + offset * BIN_ARRAY.binSize;
    bins[offset] = { x: u64(dv, at), y: u64(dv, at + 8), supply: u128(dv, at + 32) };
  }
  return { index, bins };
}

// { activeId, binStep } of an LbPair account
function decodeLbPair(bytes) {
  if (!bytes || bytes.length < LB_PAIR.minSize || !hasDisc(bytes, LB_PAIR.disc)) return null;
  const dv = view(bytes);
  const binStep = dv.getUint16(LB_PAIR.binStep, true);
  return binStep > 0 ? { activeId: dv.getInt32(LB_PAIR.activeId, true), binStep } : null;
}

/**
 * @typedef {{ lowerBinId: number, upperBinId: number, activeBinId: number, bins: Array<[number, number]> }} LpBins
 */

/**
 * The position's part of every bin in its range, valued in the pool's Y token: per bin [x, y]
 * where x is its X amount at the bin's own price (raw units, so Y lamports per X lamport) and y its
 * Y amount. Only the proportions matter (bar heights), so token decimals aren't needed.
 * `arrays`: bin-array index -> decoded BinArray. null when a bin array is missing or overflows.
 * @returns {LpBins | null}
 */
export function positionBins(position, pair, arrays) {
  const step = 1 + pair.binStep / 10000;
  const bins = [];
  for (let i = 0; i < position.shares.length; i++) {
    const share = position.shares[i];
    if (share === 0n) {
      bins.push([0, 0]);
      continue;
    }
    const id = position.lower + i;
    const index = binArrayIndex(id);
    const bin = arrays.get(index)?.bins[id - index * BINS_PER_ARRAY];
    if (!bin) return null;
    if (bin.supply === 0n) {
      bins.push([0, 0]);
      continue;
    }
    const x = Number((share * bin.x) / bin.supply);
    const y = Number((share * bin.y) / bin.supply);
    const xVal = x > 0 ? x * Math.pow(step, id) : 0;
    if ((x > 0 && !(xVal > 0)) || !Number.isFinite(xVal) || !Number.isFinite(y)) return null;
    bins.push([xVal, y]);
  }
  return { lowerBinId: position.lower, upperBinId: position.upper, activeBinId: pair.activeId, bins };
}

// ── Reading ──

async function readAccounts(addresses) {
  const chunks = [];
  for (let i = 0; i < addresses.length; i += MAX_ACCOUNTS) {
    chunks.push(addresses.slice(i, i + MAX_ACCOUNTS));
  }
  const answers = await Promise.all(chunks.map((chunk) =>
    rpc("getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }])
  ));
  const out = new Map();
  for (let c = 0; c < chunks.length; c++) {
    const answer = answers[c];
    if (!Array.isArray(answer?.value)) return null;
    const chunk = chunks[c];
    chunk.forEach((address, k) => {
      const data = answer.value[k]?.data;
      out.set(address, Array.isArray(data) && data[1] === "base64" ? base64Bytes(data[0]) : null);
    });
  }
  return out;
}

async function arraysFor(pool, lower, upper) {
  const start = binArrayIndex(lower);
  const end = binArrayIndex(upper);
  const indices = Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
  return Promise.all(indices.map(async (index) => ({ index, address: await binArrayAddress(pool, index) })));
}

/**
 * Bins of open DLMM positions. `positions`: [{ address, pool, lowerBinId, upperBinId }] (the range
 * the data API gave; a range moved since by a rebalance is read in a second call). Resolves
 * { [address]: LpBins | null }; null = couldn't be read (RPC failed, an account didn't match).
 */
export async function lpBins(positions) {
  const result = {};
  const wanted = [];
  for (const p of positions) {
    const hit = cache.get(`${p.address}:${p.pool}`);
    if (hit !== undefined) result[p.address] = hit;
    else wanted.push(p);
  }
  if (!wanted.length) return result;

  // The first call: positions, their pools, and the bin arrays of the range the API named
  const plan = await Promise.all(wanted.map(async (p) => ({ ...p, arrays: await arraysFor(p.pool, p.lowerBinId, p.upperBinId) })));
  const first = [...new Set(plan.flatMap((p) => [p.address, p.pool, ...p.arrays.map((a) => a.address)]))];
  const accounts = await readAccounts(first);
  if (!accounts) {
    for (const p of wanted) result[p.address] = null; // RPC down: not cached, asked again later
    return result;
  }

  // Ranges that moved: their missing bin arrays, in one more call
  const decoded = plan.map((p) => {
    const poolKey = base58Decode(p.pool);
    return {
      p,
      poolKey,
      position: decodePosition(accounts.get(p.address), poolKey),
      pair: decodeLbPair(accounts.get(p.pool)),
      /** @type {Array<{ index: number, address: string }>} */
      arrays: [],
    };
  });
  const more = [];
  await Promise.all(decoded.map(async (d) => {
    if (!d.position) return;
    d.arrays = await arraysFor(d.p.pool, d.position.lower, d.position.upper);
    for (const a of d.arrays) if (!accounts.has(a.address)) more.push(a.address);
  }));
  if (more.length) {
    const extra = await readAccounts([...new Set(more)]);
    if (extra) for (const [k, v] of extra) accounts.set(k, v);
  }

  for (const d of decoded) {
    /** @type {LpBins | null} */
    let bins = null;
    if (d.position && d.pair && d.arrays.every((a) => accounts.has(a.address))) {
      const arrays = new Map();
      for (const a of d.arrays) {
        const array = decodeBinArrayForPosition(accounts.get(a.address), d.poolKey, a.index, d.position);
        if (array) arrays.set(a.index, array);
      }
      bins = positionBins(d.position, d.pair, arrays);
    }
    result[d.p.address] = bins;
    // An account that isn't this pool's position stays null for the minute: asking again won't change it.
    // Anything else that failed (a call, a missing bin array) isn't kept, so the next ask reads it again.
    if (bins || (accounts.get(d.p.address) && !d.position)) cache.set(`${d.p.address}:${d.p.pool}`, bins);
  }
  return result;
}

// ── A pool's live liquidity around its price (LP Planner) ──

const liveCache = createCache({ ttl: 10_000, max: 30 }); // bins move with every swap: 10 s

/**
 * @typedef {{ activeId: number, binStep: number, bins: Array<{ id: number, x: number, y: number }> }} LiveBins
 */

/**
 * The bins of the arrays [first, last] that hold any liquidity, by bin id (pure). x, y: raw token
 * amounts (no decimals applied). Arrays missing from `arrays` are skipped, so the range may have holes.
 * @param {Map<number, { bins: Array<{ x: bigint, y: bigint }> }>} arrays index -> decoded BinArray
 * @returns {Array<{ id: number, x: number, y: number }>}
 */
function liquidBins(arrays) {
  const out = [];
  for (const index of [...arrays.keys()].sort((a, b) => a - b)) {
    arrays.get(index)?.bins.forEach((bin, i) => {
      if (bin.x > 0n || bin.y > 0n) out.push({ id: index * BINS_PER_ARRAY + i, x: Number(bin.x), y: Number(bin.y) });
    });
  }
  return out;
}

/**
 * A DLMM pool's active bin, bin step and the liquidity in the bin arrays around it (the active
 * array and `spread` arrays each side: 70 bins each), read in two RPC calls (the pool first,
 * then its arrays). null when the pool account isn't a DLMM pool. Rejects when the RPC failed.
 * @param {string} pool
 * @param {{ spread?: number }} [options]
 * @returns {Promise<LiveBins | null>}
 */
export function poolLiveBins(pool, { spread = 1 } = {}) {
  return liveCache.load(`${pool}:${spread}`, async () => {
    const first = await readAccounts([pool]);
    if (!first) throw new Error("RPC unavailable");
    const pair = decodeLbPair(first.get(pool));
    if (!pair) return null;
    const center = binArrayIndex(pair.activeId);
    const plan = await Promise.all(Array.from({ length: spread * 2 + 1 }, async (_, k) => {
      const index = center - spread + k;
      return { index, address: await binArrayAddress(pool, index) };
    }));
    const accounts = await readAccounts(plan.map((p) => p.address));
    if (!accounts) throw new Error("RPC unavailable");
    const poolKey = base58Decode(pool);
    const arrays = new Map();
    for (const p of plan) {
      const array = decodeBinArray(accounts.get(p.address), poolKey);
      // An array nobody has added to yet doesn't exist on-chain: those bins are empty
      if (array && array.index === p.index) arrays.set(p.index, array);
    }
    return { activeId: pair.activeId, binStep: pair.binStep, bins: liquidBins(arrays) };
  });
}
