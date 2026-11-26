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

test("the Telegram alert escapes HTML in token-chosen text, preserves backslashes/markdown safely, and links the pool", () => {
  const pool = bg.findAlertPool({ mint: MINT }, [dlmm({ binStep: 80, baseFeePct: 1, tokenXSymbol: "T_K*N\\<[&>", tokenYSymbol: "SOL" })]);
  const { text, plainText, replyMarkup } = bg.buildPoolAlertMessage({ mint: MINT, symbol: "t_k\\<a&b>" }, pool, {});
  const lines = text.split("\n");
  assert.equal(lines[0], "🚨 $T_K\\&lt;A&amp;B&gt; · new DLMM pool · T_K*N\\&lt;[&amp;&gt; / SOL");
  assert.equal(lines[1], "⚙️ Bin Step: 80 · Base Fee: 1%");
  assert.equal(lines.at(-1), `<code>${MINT}</code>`);
  assert.equal(plainText.split("\n")[0], "🚨 $T_K\\<A&B> · new DLMM pool · T_K*N\\<[&> / SOL");
  assert.equal(plainText.split("\n").at(-1), MINT);
  assert.equal(replyMarkup.inline_keyboard[0][0].url, `https://app.meteora.ag/dlmm/${DLMM_POOL}?referral_code=9AY32DUVFD`);
});

test("findAlertPool picks the highest-TVL matching pool instead of the first dust pool", () => {
  const DUST_POOL = "DustPooL11111111111111111111111111111111111";
  const REAL_POOL = DLMM_POOL;
  const dust = { ...pair(DUST_POOL, ["DLMM"], { tvl: 2 }), liquidity: { usd: 2 }, volume: { h24: 1 } };
  const deep = { ...pair(REAL_POOL, ["DLMM"], { tvl: 85_000 }), liquidity: { usd: 85_000 }, volume: { h24: 50_000 } };
  const found = bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [dust, deep]);
  assert.equal(found.address, REAL_POOL);
});

test("the Telegram alert's rug line says when the check didn't run", () => {
  const pool = bg.findAlertPool({ mint: MINT }, [dlmm({ binStep: 80, baseFeePct: 1 })]);
  const line = (rugInput) => bg.buildPoolAlertMessage({ mint: MINT }, pool, rugInput).text.split("\n").find((l) => /Rug Check|HIGH RISK|Caution/.test(l));
  assert.equal(line({}), "❔ Rug Check: not run (on-chain data unavailable)");
  assert.equal(line({ mintMeta: { exists: false, rpcFailed: true } }), "❔ Rug Check: not run (on-chain data unavailable)");
  const clean = { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false };
  assert.equal(line({ mintMeta: clean, holders: 5000, fdvUsd: 1e6, createdAtMs: Date.now() - 48 * 3600e3 }), "🛡️ Rug Check: Safe");
});

test("alerts skip blacklisted Meteora pools and pick a clean matching pool instead", () => {
  const notif = { mint: MINT, poolType: "dlmm" };
  const blacklisted = { ...pair("B1ack1istedPooL1111111111111111111111111111", ["DLMM"], { isBlacklisted: true, tvl: 50_000 }), liquidity: { usd: 50_000 } };
  assert.equal(bg.findAlertPool(notif, [blacklisted]), null, "a blacklisted pool alone does not trigger an alert");
  const clean = { ...dlmm({ isBlacklisted: false, tvl: 1_000 }), liquidity: { usd: 1_000 } };
  assert.equal(bg.findAlertPool(notif, [blacklisted, clean]).address, DLMM_POOL, "clean pool still alerts");
});
