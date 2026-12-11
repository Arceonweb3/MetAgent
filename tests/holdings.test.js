// A wallet's free SOL and USDC (src/bg/holdings.js) and the router's check (FETCH_WALLET_HOLDINGS)
import test from "node:test";
import assert from "node:assert/strict";
import { loadBackground } from "./load.js";

const WALLET = "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const usdcAccount = (raw) => ({ lamports: 2039280, data: { parsed: { info: { tokenAmount: { amount: String(raw), decimals: 6 } } } } });

test("walletHoldings: one call for the wallet and both USDC accounts; lamports → SOL, raw → USDC", async () => {
  const M = loadBackground();
  const asked = [];
  M.bg.rpc = async (method, [list, opts]) => {
    asked.push({ method, list: [...list], encoding: opts.encoding });
    return { value: [{ lamports: 12_345_000_000 }, usdcAccount(250_000_000), usdcAccount(1_500_000)] };
  };
  const got = await M.bg.walletHoldings(WALLET);
  assert.deepEqual({ ...got }, { sol: 12.345, usdc: 251.5 }, "both USDC accounts add up");
  assert.equal(asked.length, 1);
  assert.equal(asked[0].method, "getMultipleAccounts");
  assert.equal(asked[0].encoding, "jsonParsed");
  assert.equal(asked[0].list[0], WALLET);
  assert.deepEqual(asked[0].list.slice(1), [...await M.deriveTokenAccounts(WALLET, USDC)], "the normal and Token-2022 USDC accounts");
});

test("walletHoldings: missing accounts are zero; a failed RPC or a bad address is null", async () => {
  const M = loadBackground();
  M.bg.rpc = async () => ({ value: [null, null, null] });
  assert.deepEqual({ ...(await M.bg.walletHoldings(WALLET)) }, { sol: 0, usdc: 0 });
  M.bg.rpc = async () => null;
  assert.equal(await M.bg.walletHoldings(WALLET), null);
  let calls = 0;
  M.bg.rpc = async () => { calls++; return null; };
  assert.equal(await M.bg.walletHoldings("not-a-wallet"), null);
  assert.equal(calls, 0, "no request for a bad address");
});
