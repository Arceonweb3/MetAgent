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

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};

  const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
  const DLMM_API = "https://dlmm.datapi.meteora.ag";
  const SHAPES = ["Spot", "Curve", "Bid-Ask"];
  // A side whose farthest bin holds this many times the value of its nearest bin (or less than
  // 1 / this) counts as Bid-Ask (Curve); in between it is Spot
  const SHAPE_RATIO = 1.25;
  bg.LP_STRATEGY_MAX_ADDS = 12;   // the newest add transactions read per position
  const MIN_SHARE = 10;           // a shape below this share (%) of the deposits isn't named
  const RPC_CONCURRENCY = 6;      // transactions read at once (all positions together)

  // Anchor instruction discriminators -> how to read the instruction
  const INSTRUCTIONS = new Map([
    ["92,4,176,193,119,185,83,9", "rebalance"],          // rebalance_liquidity
    ["7,3,150,127,148,40,61,200", "byStrategy"],         // add_liquidity_by_strategy
    ["3,221,149,218,111,141,118,213", "byStrategy"],     // add_liquidity_by_strategy2
    ["41,5,238,175,100,225,6,205", "byStrategyOneSide"], // add_liquidity_by_strategy_one_side
    ["28,140,238,99,231,162,21,149", "byWeight"],        // add_liquidity_by_weight
    ["181,157,89,67,143,182,52,72", "distribution"],     // add_liquidity
    ["228,162,78,28,70,219,116,115", "distribution"],    // add_liquidity2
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
  bg.linearShape = function(base, delta, near, far) {
    if (!(far > near)) return null; // a single bin has no shape
    return ratioShape(base + delta * near, base + delta * far);
  };

  // Values by distance from the active bin [{ d, v }]: the nearest third against the farthest third
  bg.pointsShape = function(points) {
    if (points.length < 3) return null;
    const sorted = [...points].sort((a, b) => a.d - b.d);
    const k = Math.max(1, Math.floor(sorted.length / 3));
    const avg = (list) => list.reduce((s, p) => s + p.v, 0) / list.length;
    return ratioShape(avg(sorted.slice(0, k)), avg(sorted.slice(-k)));
  };

  /**
   * The shapes in one DLMM add instruction's data (bytes, discriminator first), as
   * [{ shape: "Spot"|"Curve"|"Bid-Ask", side: "x"|"y"|"both", activeId }]; [] for any other instruction.
   * x is the ask side (above the active bin), y the bid side. activeId: the active bin the
   * instruction was signed for (its price is the deposit's price); null when it names none.
   */
  bg.decodeDlmmAdd = function(bytes) {
    if (!bytes || bytes.length < 8) return [];
    const kind = INSTRUCTIONS.get(Array.from(bytes.subarray(0, 8)).join(","));
    if (!kind) return [];
    const r = reader(bytes);
    r.skip(8);
    const out = [];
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
        if (minD <= bidEnd && (y0 !== 0 || dy !== 0)) push(bg.linearShape(y0, dy, -bidEnd, -minD), "y");
        // Ask side: from 0 (1 when the active bin goes to Y), distance = delta id
        const askStart = Math.max(minD, favorX ? 0 : 1);
        if (askStart <= maxD && (x0 !== 0 || dx !== 0)) push(bg.linearShape(x0, dx, askStart, maxD), "x");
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

    if (kind === "byWeight") {
      const amountX = r.u64();
      const amountY = r.u64();
      const active = r.i32();
      activeId = active;
      r.i32();
      const n = r.u32();
      const bid = [];
      const ask = [];
      for (let i = 0; i < n; i++) {
        const bin = r.i32();
        const weight = r.u16();
        if (bin <= active) bid.push({ d: active - bin, v: weight });
        if (bin >= active) ask.push({ d: bin - active, v: weight });
      }
      if (amountY > 0) push(bg.pointsShape(bid), "y");
      if (amountX > 0) push(bg.pointsShape(ask), "x");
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
      push(bg.pointsShape(yBins.map((b) => ({ d: top - b.bin, v: b.y }))), "y");
    }
    if (xBins.length) {
      const bottom = Math.min(...xBins.map((b) => b.bin));
      push(bg.pointsShape(xBins.map((b) => ({ d: b.bin - bottom, v: b.x }))), "x");
    }
    return out;
  };

  /**
   * The shapes a transaction (getTransaction, jsonParsed) added to `position`: every DLMM add
   * instruction, top-level or inner (bots and routers call DLMM through their own program),
   * that names the position.
   */
  bg.shapesInTransaction = function(tx, position) {
    const all = [
      ...(tx?.transaction?.message?.instructions || []),
      ...(tx?.meta?.innerInstructions || []).flatMap((inner) => inner.instructions || []),
    ];
    const out = [];
    for (const ix of all) {
      if (ix?.programId !== DLMM_PROGRAM || typeof ix.data !== "string") continue;
      if (!Array.isArray(ix.accounts) || !ix.accounts.includes(position)) continue;
      try {
        out.push(...bg.decodeDlmmAdd(M.solana.base58Decode(ix.data)));
      } catch {
        // data shorter than its layout: another program version; skip it
      }
    }
    return out;
  };

  /**
   * Adds up the shapes of a position's add events, weighted by the USD each side deposited.
   * adds: [{ shapes, usdX, usdY }]. Returns { label, mix: [{ shape, pct }], adds, read } or null.
   */
  bg.combineShapes = function(adds, total = adds.length) {
    const usd = new Map();
    let read = 0;
    for (const { shapes, usdX, usdY } of adds) {
      if (!shapes.length) continue;
      read++;
      const bySide = { x: shapes.filter((s) => s.side === "x"), y: shapes.filter((s) => s.side === "y"), both: shapes.filter((s) => s.side === "both") };
      const give = (list, amount) => list.forEach((s) => usd.set(s.shape, (usd.get(s.shape) || 0) + amount / list.length));
      // A side without its own shape counts toward the shapes the instruction named for both sides
      const x = bySide.x.length ? bySide.x : bySide.both;
      const y = bySide.y.length ? bySide.y : bySide.both;
      // An add whose USD the API doesn't know still counts, as one dollar per side it used
      give(x, usdX > 0 ? usdX : x.length ? 1 : 0);
      give(y, usdY > 0 ? usdY : y.length ? 1 : 0);
    }
    const sum = [...usd.values()].reduce((a, b) => a + b, 0);
    if (!sum) return null;
    const mix = [...usd].map(([shape, v]) => ({ shape, pct: Math.round((v / sum) * 100) }))
      .filter((m) => m.pct >= MIN_SHARE)
      .sort((a, b) => b.pct - a.pct);
    return { label: mix.map((m) => m.shape).join(" + "), mix, adds: total, read };
  };

  /* ── Requests ────────────────────────────────────────────────── */

  // Shapes per (transaction, position): a transaction never changes. Kept in storage.session too,
  // with the strategies of closed positions, because Chrome stops the idle worker.
  const txShapes = bg.createCache({ max: 2000 });
  // A result missing a transaction that failed to load (retry) isn't kept: the next ask reads it again
  const strategies = bg.createCache({ ttl: (s) => (s?.retry ? 0 : s?.closed ? Infinity : 5 * 60 * 1000), max: 1000 });
  const mirror = bg.sessionMirror(M.KEYS.lpStrategies, {
    txShapes: { cache: txShapes, rows: 1500 },
    strategies: { cache: strategies, rows: 800 },
  });

  // At most RPC_CONCURRENCY transactions are asked for at once, across all positions
  let running = 0;
  const waiting = [];
  async function limited(fn) {
    if (running >= RPC_CONCURRENCY) await new Promise((resolve) => waiting.push(resolve));
    running++;
    try {
      return await fn();
    } finally {
      running--;
      waiting.shift()?.();
    }
  }

  function readShapes(signature, position) {
    // "2|": shapes with their activeId (entries cached before it lack it, and are read again)
    return txShapes.load(`2|${signature}|${position}`, async () => {
      const tx = await limited(() => bg.rpcResult("getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]));
      if (!tx) throw new Error("Transaction unavailable"); // not kept: asked again next time
      mirror.save();
      return bg.shapesInTransaction(tx, position);
    });
  }

  const CANDLE_SEC = 300;            // 5m candles
  const CANDLE_LOOKBACK_SEC = 6 * 3600; // how far back the last trade before an opening is looked for

  /**
   * The pool's price at `at` (unix s) from Meteora's 5-minute candles [{ timestamp, open, high, low,
   * close }] (pure): { price, exact } or null. exact: nothing traded in the candle holding `at`
   * (the price is the close before it), or that candle stayed within half a bin. Otherwise the
   * candle's open, not exact (the price moved during those 5 minutes).
   */
  bg.priceAtFromCandles = function(rows, at, binStep) {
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
  };

  async function priceAtOpen({ pool, createdAt, binStep }) {
    const url = `${DLMM_API}/pools/${pool}/ohlcv?timeframe=5m&start_time=${createdAt - CANDLE_LOOKBACK_SEC}&end_time=${createdAt + CANDLE_SEC}`;
    const data = await bg.fetchJson(url, { timeout: bg.TIMEOUTS.walletLp });
    return bg.priceAtFromCandles(Array.isArray(data) ? data : data?.data, createdAt, binStep);
  }

  async function strategyOf(position, closed, price) {
    const url = `${DLMM_API}/positions/${position}/historical?event_type=add&order_direction=desc`;
    const data = await bg.fetchJson(url, { timeout: bg.TIMEOUTS.walletLp });
    if (!Array.isArray(data?.events)) throw new Error("No events");
    const events = data.events.filter((e) => e?.eventType === "add" && typeof e.signature === "string");
    const newest = events.slice(0, bg.LP_STRATEGY_MAX_ADDS);
    let failed = 0;
    const adds = await Promise.all(newest.map(async (e) => ({
      shapes: await readShapes(e.signature, position).catch(() => { failed++; return []; }),
      usdX: Number(e.amountXUsd) || 0,
      usdY: Number(e.amountYUsd) || 0,
    })));
    // Kept for good only when the position is closed and every transaction was read
    const final = closed && failed === 0;
    // The price the position was opened at: the active bin of its first deposit, known only when
    // that deposit is among those read (events are newest first)
    const first = events.length && events.length <= newest.length ? adds[adds.length - 1] : null;
    const entryBin = first?.shapes.find((sh) => Number.isInteger(sh.activeId))?.activeId ?? null;
    // Without it, the pool's price at the opening, when the view asks (no X was deposited, so the
    // deposits name no price)
    const atOpen = entryBin == null && price ? await priceAtOpen(price).catch(() => null) : null;
    const entryPrice = atOpen?.price ?? null;
    const entryExact = atOpen ? atOpen.exact : null;
    const result = bg.combineShapes(adds, events.length);
    // retry: a transaction failed to load (RPC rate limit, timeout), so the label or entry may be missing
    const retry = failed > 0;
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
  bg.lpStrategies = function(positions) {
    return new Promise((resolve) => mirror.whenReady(resolve)).then(async () => {
      const entries = await Promise.all(positions.map(async ({ address, closed, price = null }) => {
        try {
          // "3|": results with entryBin and entryPrice (older ones kept in the session lack them)
          const result = await strategies.load(`3|${address}`, () => strategyOf(address, closed, price));
          mirror.save();
          return [address, result];
        } catch {
          return [address, null];
        }
      }));
      return Object.fromEntries(entries);
    });
  };
})();
