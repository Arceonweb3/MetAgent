import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, CORE } from "./load.js";

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const DLMM_POOL = "DLmmPooL11111111111111111111111111111111111";
const DAMM_POOL = "DammPooL11111111111111111111111111111111111";

const M = loadMetAgent(CORE);      // widget side: which alert targets to offer
const bg = loadBackground().bg;    // background: which pool alerts, and the Telegram text

// A pool from a scan result (DexScreener-style pair with `_meteoraData`)
const pair = (pairAddress, labels, meteora = {}) => ({
  chainId: "solana", dexId: "meteora", pairAddress, labels,
  baseToken: { address: MINT, symbol: "TKN" }, quoteToken: { address: SOL, symbol: "SOL" },
  _meteoraData: meteora,
});
const dlmm = (meteora) => pair(DLMM_POOL, ["DLMM"], meteora);
const damm = (meteora) => pair(DAMM_POOL, ["DYN2"], meteora);

test("DLMM alert is not triggered by an existing DAMM v2 pool (regression)", () => {
  const notif = { mint: MINT, poolType: "dlmm" };
  assert.equal(bg.findAlertPool(notif, [damm()]), null);

  const found = bg.findAlertPool(notif, [damm(), dlmm()]);
  assert.equal(found.type, "DLMM");
  assert.equal(found.address, DLMM_POOL);
});

test("DAMM v2 alert is not triggered by an existing DLMM pool", () => {
  const notif = { mint: MINT, poolType: "damm" };
  assert.equal(bg.findAlertPool(notif, [dlmm()]), null);

  const found = bg.findAlertPool(notif, [dlmm(), damm()]);
  assert.equal(found.type, "DAMM v2");
  assert.equal(found.url, `https://app.meteora.ag/dammv2/${DAMM_POOL}`);
});

test("'Both' alert fires on either pool type; legacy 'damm_v2' target still works", () => {
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "all" }, [damm()]).type, "DAMM v2");
  assert.equal(bg.findAlertPool({ mint: MINT }, [dlmm()]).type, "DLMM");
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "damm_v2" }, [damm()]).type, "DAMM v2");
});

test("alerts ignore DAMM v1, rejected, unverified and non-Solana pools", () => {
  const notif = { mint: MINT, poolType: "all" };
  assert.equal(bg.findAlertPool(notif, [pair(DAMM_POOL, ["DYN"])]), null, "DAMM v1");
  assert.equal(bg.findAlertPool(notif, [dlmm({ isRejected: true })]), null, "rejected by the Data API check");
  assert.equal(bg.findAlertPool(notif, [pair(DLMM_POOL, [])]), null, "unlabelled and not verified yet");
  assert.equal(bg.findAlertPool(notif, [{ ...dlmm(), chainId: "ethereum" }]), null, "not Solana");
});

test("alerts ignore pools paired with an untrusted quote (the window hides them and offers Notify me)", () => {
  const SCAM = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const untrusted = { ...dlmm(), quoteToken: { address: SCAM, symbol: "USDC" } };
  const notif = { mint: MINT, poolType: "dlmm" };
  assert.equal(bg.findAlertPool(notif, [untrusted]), null, "a fake USDC quote doesn't alert");
  assert.equal(bg.findAlertPool(notif, [untrusted, dlmm()]).address, DLMM_POOL, "a SOL pool still alerts");

  // The token on the quote side (SOL-first pool) still counts as trusted
  const solFirst = { ...dlmm(), baseToken: { address: SOL, symbol: "SOL" }, quoteToken: { address: MINT, symbol: "TKN" } };
  assert.equal(bg.findAlertPool(notif, [solFirst]).address, DLMM_POOL);
});

test("getMissingPoolTypes decides which alert targets the widget offers", () => {
  assert.deepEqual(Array.from(M.getMissingPoolTypes([])), ["dlmm", "damm"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "DAMM v2" }])), ["dlmm"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "DLMM" }])), ["damm"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "DLMM" }, { type: "DAMM v2" }])), []);
});

test("findAlertPool reads bin step & base fee, and formatAlertPoolParams formats DLMM vs DAMM v2", () => {
  const foundDlmm = bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [dlmm({ binStep: 80, baseFeePct: 1.0 })]);
  assert.equal(foundDlmm.binStep, 80);
  assert.equal(foundDlmm.baseFeePct, 1);
  assert.equal(bg.formatAlertPoolParams(foundDlmm), "Bin Step: 80 · Base Fee: 1%");

  const foundDamm = bg.findAlertPool({ mint: MINT, poolType: "damm" }, [damm({ baseFeePct: 0.25, binStep: 7 })]);
  assert.equal(foundDamm.binStep, null, "DAMM v2 has no bin step");
  assert.equal(foundDamm.baseFeePct, 0.25);
  assert.equal(bg.formatAlertPoolParams(foundDamm), "Base Fee: 0.25%");

  assert.equal(bg.formatAlertPoolParams({ type: "DLMM", binStep: null, baseFeePct: null }), "", "unknown values are left out");
});

test("the Telegram alert escapes token-chosen text and links the pool", () => {
  const pool = bg.findAlertPool({ mint: MINT }, [dlmm({ binStep: 80, baseFeePct: 1, tokenXSymbol: "T_K*N", tokenYSymbol: "SOL" })]);
  const { text, replyMarkup } = bg.buildPoolAlertMessage({ mint: MINT, symbol: "t_kn" }, pool, {});
  const lines = text.split("\n");
  assert.equal(lines[0], "🚨 [Solana] $T\\_KN · new DLMM pool · T\\_K\\*N / SOL");
  assert.equal(lines[1], "⚙️ Bin Step: 80 · Base Fee: 1%");
  assert.equal(lines.at(-1), `\`${MINT}\``);
  assert.equal(replyMarkup.inline_keyboard[0][0].text, "Trade on Meteora");
  assert.equal(replyMarkup.inline_keyboard[0][0].url, `https://app.meteora.ag/dlmm/${DLMM_POOL}?referral_code=9AY32DUVFD`);
});

test("the Telegram alert's rug line says when the check didn't run", () => {
  const pool = bg.findAlertPool({ mint: MINT }, [dlmm({ binStep: 80, baseFeePct: 1 })]);
  const line = (rugInput) => bg.buildPoolAlertMessage({ mint: MINT }, pool, rugInput).text.split("\n").find((l) => /Rug Check|HIGH RISK|Caution/.test(l));
  assert.equal(line({}), "❔ Rug Check: not run (on-chain data unavailable)");
  assert.equal(line({ mintMeta: { exists: false, rpcFailed: true } }), "❔ Rug Check: not run (on-chain data unavailable)");
  const clean = { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false };
  assert.equal(line({ mintMeta: clean, holders: 5000, fdvUsd: 1e6, createdAtMs: Date.now() - 48 * 3600e3 }), "🛡️ Rug Check: Safe");
});

// ── Delta EVM alerts ──
const EVM_TOK = "0x1234567890abcdef1234567890abcdef12345678";
const WETH_BASE = "0x4200000000000000000000000000000000000006";
const UNTRUSTED_EVM = "0x9999999999999999999999999999999999999999";
const V4_POOL_ID = "0x" + "bb".repeat(32);
const V3_POOL_ADDR = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";

const evmPair = (overrides = {}) => ({
  chainId: "base",
  dexId: "uniswap",
  labels: ["v4"],
  pairAddress: V4_POOL_ID,
  baseToken: { address: EVM_TOK, symbol: "ALPHA" },
  quoteToken: { address: WETH_BASE, symbol: "WETH" },
  _deltaData: { verifiedType: "Uniswap V4", feeTierPct: 1, tickSpacing: 200 },
  ...overrides,
});

test("Delta alerts match V4/V3 targets on trusted quotes, ignore other chains and untrusted quotes", () => {
  const v4 = evmPair();
  const v3 = evmPair({
    labels: ["v3"],
    pairAddress: V3_POOL_ADDR,
    _deltaData: { verifiedType: "Uniswap V3", feeTierPct: 0.3, tickSpacing: 60 },
  });
  const untrusted = evmPair({ quoteToken: { address: UNTRUSTED_EVM, symbol: "USDC" } });

  assert.equal(bg.findAlertPool({ chain: "base", address: EVM_TOK, poolType: "v3" }, [v4], "base"), null);
  assert.equal(bg.findAlertPool({ chain: "base", address: EVM_TOK, poolType: "v4" }, [untrusted], "base"), null);
  assert.equal(bg.findAlertPool({ chain: "bsc", address: EVM_TOK, poolType: "all" }, [v4], "bsc"), null, "chain mismatch");

  const hitV4 = bg.findAlertPool({ chain: "base", address: EVM_TOK, poolType: "v4" }, [v3, v4], "base");
  assert.equal(hitV4.type, "Uniswap V4");
  assert.equal(hitV4.url, `https://deltaliquidity.app/base/pools/${EVM_TOK}?v4pool=${V4_POOL_ID}`);
  assert.ok(!hitV4.url.includes("referral"), "Delta URLs never carry referral params");
  assert.equal(bg.formatAlertPoolParams(hitV4), "Fee Tier: 1% · Tick Spacing: 200");

  const hitV3 = bg.findAlertPool({ chain: "base", address: EVM_TOK, poolType: "v3" }, [v4, v3], "base");
  assert.equal(hitV3.type, "Uniswap V3");
  assert.equal(hitV3.url, `https://deltaliquidity.app/base/pools/${EVM_TOK}?pool=${V3_POOL_ADDR}`);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([hitV4], "delta")), ["v3"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([], "delta")), ["v4", "v3"]);
});

test("Delta Telegram & Discord alerts format chain prefix, params, rug lines and Open on Delta button", () => {
  const notif = { chain: "base", address: EVM_TOK, symbol: "A_B*C", poolType: "all" };
  const pool = bg.findAlertPool(notif, [evmPair({ baseToken: { address: EVM_TOK, symbol: "A_B*C" } })], "base");

  const dangerRug = { security: { checked: true, isHoneypot: true, buyTaxPct: 0, sellTaxPct: 0 }, fdvUsd: 50000, poolAgeHours: 2 };
  const tg = bg.buildPoolAlertMessage(notif, pool, dangerRug);
  assert.ok(tg.text.startsWith("🚨 [Base] $A\\_B\\*C · new Uniswap V4 pool · A\\_B\\*C / WETH"));
  assert.ok(tg.text.includes("⚙️ Fee Tier: 1% · Tick Spacing: 200"));
  assert.ok(tg.text.includes("🚨 HIGH RISK:"));
  assert.equal(tg.replyMarkup.inline_keyboard[0][0].text, "Open on Delta");

  const dc = bg.buildDiscordAlertMessage(notif, pool, { security: { checked: true, source: "onchain-fallback", bytecodePresent: true }, fdvUsd: 5e6, poolAgeHours: 100 });
  assert.ok(dc.content.includes("[Base]"));
  assert.ok(dc.content.includes("Basic RPC OK"));
  assert.equal(dc.button.label, "Open on Delta");
});
