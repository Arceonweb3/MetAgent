// The scan controller's rules for results (src/scan/controller.js): which payload may replace the
// one on screen. Rendering is replaced by a recorder; each test loads its own copy.
import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, CORE } from "./load.js";

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const OTHER = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SOL = "So11111111111111111111111111111111111111112";

const pair = (i) => ({
  chainId: "solana", dexId: "meteora", labels: ["DLMM"], pairAddress: `Pool${i}`,
  baseToken: { address: MINT, symbol: "TKN" }, quoteToken: { address: SOL, symbol: "SOL" },
  priceUsd: "1", volume: { h24: 100 }, liquidity: { usd: 1000 },
  _meteoraData: { isExact: true, verifiedType: "DLMM", tvl: 1000, fee24h: 1, baseFeePct: 1 },
});
// A background payload (PoolsPayload) with `pools` shown pools
const payload = (seq, pools, extra = {}) => ({
  tokenMint: MINT, tokenSymbol: "TKN", allPairs: Array.from({ length: pools }, (_, i) => pair(i)),
  benchmarkPrice: 1, marketCap: 1, rugTelemetry: {}, partial: false, seq, ...extra,
});

function setup() {
  const M = loadMetAgent([...CORE, "src/widget/status.js", "src/scan/controller.js"]);
  const shown = []; // pool counts in the order they were rendered
  M.renderPoolsView = () => shown.push(M.state.cachedAllPools.length);
  M.renderNoPools = () => shown.push(0);
  M.setStatus = () => {};
  M.startAutoPoll = () => {};
  M.state.currentMint = MINT;
  const result = (...args) => M.normalizePoolsPayload(payload(...args));
  const push = (data, requestedAddr = MINT) => M.receivePoolsPush({ type: M.MSG.POOLS_ENRICHED, requestedAddr, data });
  return { M, shown, result, push };
}

test("a payload older than the one on screen, or the same one again, is dropped (seq)", () => {
  const { M, shown, result } = setup();
  M.applyPoolsResult(result(10, 2), MINT);
  M.applyPoolsResult(result(9, 3), MINT); // arrived late on another channel
  M.applyPoolsResult(result(10, 3), MINT); // the same payload again (a poll answered from the 1.2s cache)
  assert.deepEqual(shown, [2]);
  assert.equal(M.state.lastPayloadSeq, 10);

  M.applyPoolsResult(result(11, 0), MINT);
  assert.deepEqual(shown, [2, 0], "a newer result with no pools shows the no-pools view");
  assert.equal(M.state.currentTokenSymbol, "TKN");
});

test("a pool DexScreener hasn't listed shimmers for a limited time; a listed one never does", () => {
  const { M } = setup();
  M.state.dexListingWaitUntil = Date.now() + 5000;
  assert.equal(M.poolWaitsForDexListing({ awaitingDexListing: false }), false);
  assert.equal(M.poolWaitsForDexListing({ awaitingDexListing: true }), true);

  M.state.dexListingWaitUntil = Date.now() - 1;
  assert.equal(M.poolWaitsForDexListing({ awaitingDexListing: true }), false, "the wait is over: show the dash");
});

test("only a pool built from the Meteora search is waiting for a DexScreener listing", () => {
  const { M } = setup();
  assert.equal(M.normalizePair(pair(1), MINT, 1).awaitingDexListing, false);
  assert.equal(M.normalizePair({ ...pair(1), _fromMeteoraSearch: true }, MINT, 1).awaitingDexListing, true);
});

test("pushes: only for the token on screen, and an incomplete one never replaces more pools", () => {
  const { shown, push } = setup();
  push(payload(5, 3));
  push(payload(6, 4), OTHER);
  push(payload(7, 1, { partial: true }));
  assert.deepEqual(shown, [3]);
  push(payload(8, 4, { partial: true }));
  assert.deepEqual(shown, [3, 4], "an incomplete result with more pools is still an improvement");
});

test("a push under the open filter window waits until it closes; a token switch drops it", () => {
  const { M, shown, push } = setup();
  M.state.isFilterMenuOpen = true;
  push(payload(5, 2));
  assert.deepEqual(shown, [], "not redrawn under the filter window");

  M.state.isFilterMenuOpen = false;
  M.applyDeferredResult();
  assert.deepEqual(shown, [2]);
  M.applyDeferredResult();
  assert.deepEqual(shown, [2], "applied once");

  M.state.isFilterMenuOpen = true;
  push(payload(6, 3));
  M.state.currentMint = OTHER; // the user opened another token meanwhile
  M.state.isFilterMenuOpen = false;
  M.applyDeferredResult();
  assert.deepEqual(shown, [2]);
});

// ── Live poll timing (startAutoPoll / onWindowFocus) ──
function pollSetup({ focused = true, pools = 3 } = {}) {
  const waits = [];
  const doc = { hidden: false, focused, hasFocus() { return this.focused; } };
  const M = loadMetAgent([...CORE, "src/widget/status.js", "src/scan/controller.js"], {
    globals: { document: doc, setTimeout: (fn, ms) => { waits.push(ms); return waits.length; }, clearTimeout: () => {} },
  });
  M.state.currentMint = MINT;
  M.state.cachedAllPools = Array.from({ length: pools }, () => ({}));
  return { M, doc, waits };
}

test("the focused window polls every 1.5s; a visible window not in use polls 4× slower", () => {
  const a = pollSetup({ focused: true });
  a.M.startAutoPoll();
  const b = pollSetup({ focused: false });
  b.M.startAutoPoll();
  const c = pollSetup({ focused: false, pools: 0 });
  c.M.startAutoPoll();
  assert.deepEqual([a.waits.at(-1), b.waits.at(-1), c.waits.at(-1)], [1500, 6000, 12000]);
});

test("focusing the window brings a slow poll forward to at most one normal interval after the last answer", () => {
  const { M, doc, waits } = pollSetup({ focused: false });
  M.state.lastRefreshAt = Date.now() - 5000;
  M.startAutoPoll();
  assert.equal(waits.at(-1), 6000);
  doc.focused = true;
  M.onWindowFocus();
  assert.equal(waits.at(-1), 0, "last answer 5s old: poll now");
  M.state.lastRefreshAt = Date.now() - 500;
  M.onWindowFocus();
  assert.ok(waits.at(-1) > 900 && waits.at(-1) <= 1000, `last answer 0.5s old: poll ~1s later (got ${waits.at(-1)})`);
});

test("focus does nothing while polling is off (collapsed) or a refresh is in flight", () => {
  const { M, waits } = pollSetup({ focused: true });
  M.onWindowFocus(); // no poll scheduled yet (a refresh in flight looks the same)
  M.state.isCollapsed = true;
  M.onWindowFocus();
  assert.deepEqual(waits, []);
});

test("focus respects active failure backoff and 0-pool partial failures trigger backoff", async () => {
  const { M, doc, waits } = pollSetup({ focused: false, pools: 3 });
  M.state.pollFailures = 2; // focused backoff = 1500 * 4 = 6000ms
  M.state.lastRefreshAt = Date.now() - 1000;
  M.startAutoPoll();
  assert.equal(waits.at(-1), 24000);
  doc.focused = true;
  M.onWindowFocus();
  assert.ok(waits.at(-1) >= 4800 && waits.at(-1) <= 5000, `focus must respect 6s backoff (got ${waits.at(-1)})`);

  // 0-pool page receiving a partial (failed) empty reply backs off instead of resetting pollFailures
  let scheduledFn = null;
  const zeroWaits = [];
  const zDoc = { hidden: false, hasFocus: () => true };
  const Z = loadMetAgent([...CORE, "src/widget/status.js", "src/scan/controller.js"], {
    extApi: { runtime: { id: "test", sendMessage: async () => ({ success: true, data: payload(1, 0, { partial: true }) }) } },
    globals: {
      document: zDoc,
      setTimeout: (fn, ms) => { scheduledFn = fn; zeroWaits.push(ms); return zeroWaits.length; },
      clearTimeout: () => {},
    },
  });
  Z.setStatus = () => {};
  Z.renderPoolsView = () => {};
  Z.renderNoPools = () => {};
  Z.state.currentMint = MINT;
  Z.state.cachedAllPools = [];
  Z.startAutoPoll();
  assert.equal(zeroWaits.at(-1), 3000);
  await scheduledFn();
  assert.equal(Z.state.pollFailures, 1);
  assert.equal(zeroWaits.at(-1), 6000, "backed off from 3s to 6s after partial 0-pool failure");
});
