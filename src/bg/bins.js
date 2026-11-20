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

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};

  const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
  const BINS_PER_ARRAY = 70;
  const POSITION = { disc: [117, 176, 212, 199, 245, 180, 133, 182], pair: 8, shares: 72, lower: 7912, upper: 7916, extended: 8120, extStride: 112, baseSize: 8120 };
  const BIN_ARRAY = { disc: [92, 142, 92, 220, 5, 148, 70, 181], index: 8, pair: 24, bins: 56, binSize: 144, size: 56 + 70 * 144 };
  const LB_PAIR = { disc: [33, 11, 49, 98, 181, 101, 177, 13], activeId: 76, binStep: 80, minSize: 84 };
  bg.LP_BINS_MAX_WIDTH = 1400;      // the program's widest position; wider is a misread
  const MAX_ACCOUNTS = 100;         // getMultipleAccounts' limit per call
  const cache = bg.createCache({ ttl: 60_000, max: 200 }); // open positions change: one minute

  // ── Bytes ──
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));
  bg.base64Bytes = function(text) {
    if (typeof text !== "string") return null;
    const clean = text.replace(/=+$/, "");
    const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
    let bits = 0, value = 0, o = 0;
    for (const c of clean) {
      const n = B64_INDEX.get(c);
      if (n === undefined) return null;
      value = (value << 6) | n;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = (value >> bits) & 0xff;
      }
    }
    return out;
  };

  const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const hasDisc = (bytes, disc) => bytes.length >= 8 && disc.every((b, i) => bytes[i] === b);
  const sameKey = (bytes, at, key) => key.length === 32 && key.every((b, i) => bytes[at + i] === b);
  const u64 = (dv, at) => dv.getBigUint64(at, true);
  const u128 = (dv, at) => dv.getBigUint64(at, true) | (dv.getBigUint64(at + 8, true) << 64n);

  // floor(binId / 70), rounding toward −∞ like the program (bin −1 is in array −1)
  bg.binArrayIndex = (binId) => Math.floor(binId / BINS_PER_ARRAY);

  function i64Le(n) {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigInt64(0, BigInt(n), true);
    return out;
  }

  const SEED = new TextEncoder().encode("bin_array");
  const PROGRAM_BYTES = M.solana.base58Decode(DLMM_PROGRAM);
  const arrayAddresses = bg.createCache({ max: 2000 }); // derived addresses never change
  async function binArrayAddress(pool, index) {
    const key = `${pool}:${index}`;
    let address = arrayAddresses.get(key);
    if (!address) {
      address = await M.solana.findProgramAddress([SEED, M.solana.base58Decode(pool), i64Le(index)], PROGRAM_BYTES);
      if (address) arrayAddresses.set(key, address);
    }
    return address;
  }

  // ── Decoders (pure; null when the bytes aren't that account) ──

  // { pool bytes check, lower, upper, shares: BigInt[] } of a PositionV2 account
  bg.decodePosition = function(bytes, poolKey) {
    if (!bytes || bytes.length < POSITION.baseSize || !hasDisc(bytes, POSITION.disc)) return null;
    if (poolKey && !sameKey(bytes, POSITION.pair, poolKey)) return null;
    const dv = view(bytes);
    const lower = dv.getInt32(POSITION.lower, true);
    const upper = dv.getInt32(POSITION.upper, true);
    const width = upper - lower + 1;
    if (width < 1 || width > bg.LP_BINS_MAX_WIDTH) return null;
    const extra = Math.max(0, width - BINS_PER_ARRAY);
    if (bytes.length < POSITION.baseSize + extra * POSITION.extStride) return null;
    const shares = [];
    for (let i = 0; i < width; i++) {
      shares.push(i < BINS_PER_ARRAY
        ? u128(dv, POSITION.shares + i * 16)
        : u128(dv, POSITION.extended + (i - BINS_PER_ARRAY) * POSITION.extStride));
    }
    return { lower, upper, shares };
  };

  // { index, bins: [{ x, y, supply }] × 70 } of a BinArray account
  bg.decodeBinArray = function(bytes, poolKey) {
    if (!bytes || bytes.length < BIN_ARRAY.size || !hasDisc(bytes, BIN_ARRAY.disc)) return null;
    if (poolKey && !sameKey(bytes, BIN_ARRAY.pair, poolKey)) return null;
    const dv = view(bytes);
    const bins = [];
    for (let i = 0; i < BINS_PER_ARRAY; i++) {
      const at = BIN_ARRAY.bins + i * BIN_ARRAY.binSize;
      bins.push({ x: u64(dv, at), y: u64(dv, at + 8), supply: u128(dv, at + 32) });
    }
    return { index: Number(dv.getBigInt64(BIN_ARRAY.index, true)), bins };
  };

  // { activeId, binStep } of an LbPair account
  bg.decodeLbPair = function(bytes) {
    if (!bytes || bytes.length < LB_PAIR.minSize || !hasDisc(bytes, LB_PAIR.disc)) return null;
    const dv = view(bytes);
    const binStep = dv.getUint16(LB_PAIR.binStep, true);
    return binStep > 0 ? { activeId: dv.getInt32(LB_PAIR.activeId, true), binStep } : null;
  };

  /**
   * The position's part of every bin in its range, valued in the pool's Y token: per bin [x, y]
   * where x is its X amount at the bin's own price (raw units, so Y lamports per X lamport) and y its
   * Y amount. Only the proportions matter (bar heights), so token decimals aren't needed.
   * `arrays`: bin-array index -> decoded BinArray. null when a bin array is missing.
   * @returns {?LpBins}
   */
  bg.positionBins = function(position, pair, arrays) {
    const step = 1 + pair.binStep / 10000;
    const bins = [];
    for (let i = 0; i < position.shares.length; i++) {
      const id = position.lower + i;
      const index = bg.binArrayIndex(id);
      const bin = arrays.get(index)?.bins[id - index * BINS_PER_ARRAY];
      if (!bin) return null;
      const share = position.shares[i];
      if (share === 0n || bin.supply === 0n) {
        bins.push([0, 0]);
        continue;
      }
      const x = Number((share * bin.x) / bin.supply);
      const y = Number((share * bin.y) / bin.supply);
      bins.push([x * Math.pow(step, id), y]);
    }
    return { lowerBinId: position.lower, upperBinId: position.upper, activeBinId: pair.activeId, bins };
  };

  // ── Reading ──

  async function readAccounts(addresses) {
    const out = new Map();
    for (let i = 0; i < addresses.length; i += MAX_ACCOUNTS) {
      const chunk = addresses.slice(i, i + MAX_ACCOUNTS);
      const answer = await bg.rpc("getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }]);
      if (!Array.isArray(answer?.value)) return null;
      chunk.forEach((address, k) => {
        const data = answer.value[k]?.data;
        out.set(address, Array.isArray(data) && data[1] === "base64" ? bg.base64Bytes(data[0]) : null);
      });
    }
    return out;
  }

  async function arraysFor(pool, lower, upper) {
    const list = [];
    for (let index = bg.binArrayIndex(lower); index <= bg.binArrayIndex(upper); index++) {
      list.push({ index, address: await binArrayAddress(pool, index) });
    }
    return list;
  }

  /**
   * Bins of open DLMM positions. `positions`: [{ address, pool, lowerBinId, upperBinId }] (the range
   * the data API gave; a range moved since by a rebalance is read in a second call). Resolves
   * { [address]: LpBins | null }; null = couldn't be read (RPC failed, an account didn't match).
   */
  bg.lpBins = async function(positions) {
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
      const poolKey = M.solana.base58Decode(p.pool);
      return { p, poolKey, position: bg.decodePosition(accounts.get(p.address), poolKey), pair: bg.decodeLbPair(accounts.get(p.pool)) };
    });
    const more = [];
    for (const d of decoded) {
      if (!d.position) continue;
      d.arrays = await arraysFor(d.p.pool, d.position.lower, d.position.upper);
      for (const a of d.arrays) if (!accounts.has(a.address)) more.push(a.address);
    }
    if (more.length) {
      const extra = await readAccounts([...new Set(more)]);
      if (extra) for (const [k, v] of extra) accounts.set(k, v);
    }

    for (const d of decoded) {
      let bins = null;
      if (d.position && d.pair && d.arrays.every((a) => accounts.has(a.address))) {
        const arrays = new Map();
        for (const a of d.arrays) {
          const array = bg.decodeBinArray(accounts.get(a.address), d.poolKey);
          if (array && array.index === a.index) arrays.set(a.index, array);
        }
        bins = bg.positionBins(d.position, d.pair, arrays);
      }
      result[d.p.address] = bins;
      // An account that isn't this pool's position stays null for the minute: asking again won't change it.
      // Anything else that failed (a call, a missing bin array) isn't kept, so the next ask reads it again.
      if (bins || (accounts.get(d.p.address) && !d.position)) cache.set(`${d.p.address}:${d.p.pool}`, bins);
    }
    return result;
  };
})();
