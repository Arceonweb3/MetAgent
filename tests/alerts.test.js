const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, CORE } = require("./load");

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const DLMM_POOL = "DLmmPooL11111111111111111111111111111111111";
const DAMM_POOL = "DammPooL11111111111111111111111111111111111";

const M = loadMetAgent(CORE);

const datapiPool = (address) => ({ address, name: "TKN-SOL", token_x: { address: MINT }, token_y: { address: SOL } });
const dexPair = (pairAddress, labels) => ({
  chainId: "solana", dexId: "meteora", pairAddress, labels,
  baseToken: { address: MINT, symbol: "TKN" }, quoteToken: { address: SOL, symbol: "SOL" },
});

test("DLMM alert is not triggered by an existing DAMM v2 pool (regression)", () => {
  const notif = { mint: MINT, poolType: "dlmm" };
  assert.equal(M.findAlertPool(notif, [], [datapiPool(DAMM_POOL)], [dexPair(DAMM_POOL, ["DYN2"])]), null);

  const found = M.findAlertPool(notif, [datapiPool(DLMM_POOL)], [datapiPool(DAMM_POOL)], []);
  assert.equal(found.type, "DLMM");
  assert.equal(found.address, DLMM_POOL);
});

test("DAMM v2 alert is not triggered by an existing DLMM pool", () => {
  const notif = { mint: MINT, poolType: "damm" };
  assert.equal(M.findAlertPool(notif, [datapiPool(DLMM_POOL)], [], [dexPair(DLMM_POOL, ["DLMM"])]), null);

  const found = M.findAlertPool(notif, [], [], [dexPair(DLMM_POOL, ["DLMM"]), dexPair(DAMM_POOL, ["DYN2"])]);
  assert.equal(found.type, "DAMM v2");
  assert.equal(found.url, `https://app.meteora.ag/dammv2/${DAMM_POOL}`);
});

test("'Both' alert fires on either pool type; legacy 'damm_v2' target still works", () => {
  assert.equal(M.findAlertPool({ mint: MINT, poolType: "all" }, [], [datapiPool(DAMM_POOL)], []).type, "DAMM v2");
  assert.equal(M.findAlertPool({ mint: MINT }, [datapiPool(DLMM_POOL)], [], []).type, "DLMM");
  assert.equal(M.findAlertPool({ mint: MINT, poolType: "damm_v2" }, [], [datapiPool(DAMM_POOL)], []).type, "DAMM v2");
});

test("alerts ignore pools of other tokens and DAMM v1 pairs", () => {
  const other = { ...datapiPool(DLMM_POOL), token_x: { address: SOL }, token_y: { address: "OtherMint1111111111111111111111111111111111" } };
  assert.equal(M.findAlertPool({ mint: MINT, poolType: "all" }, [other], [], [dexPair(DAMM_POOL, ["DYN"])]), null);
});

test("getMissingPoolTypes decides which alert targets the widget offers", () => {
  assert.deepEqual(Array.from(M.getMissingPoolTypes([])), ["dlmm", "damm"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "DAMM v2" }])), ["dlmm"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "DLMM" }])), ["damm"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "DLMM" }, { type: "DAMM v2" }])), []);
});

test("findAlertPool extracts binStep & baseFeePct and formatAlertPoolParams formats DLMM vs DAMM v2", () => {
  const dlmm = {
    ...datapiPool(DLMM_POOL),
    pool_config: { bin_step: 80, base_fee_pct: 1.0 },
  };
  const damm = {
    ...datapiPool(DAMM_POOL),
    pool_config: { base_fee_pct: 0.25 },
  };

  const foundDlmm = M.findAlertPool({ mint: MINT, poolType: "dlmm" }, [dlmm], [], []);
  assert.equal(foundDlmm.binStep, 80);
  assert.equal(foundDlmm.baseFeePct, 1);
  assert.equal(M.formatAlertPoolParams(foundDlmm), "Bin Step: 80 · Base Fee: 1%");

  const foundDamm = M.findAlertPool({ mint: MINT, poolType: "damm" }, [], [damm], []);
  assert.equal(foundDamm.binStep, null);
  assert.equal(foundDamm.baseFeePct, 0.25);
  assert.equal(M.formatAlertPoolParams(foundDamm), "Base Fee: 0.25%");
});
