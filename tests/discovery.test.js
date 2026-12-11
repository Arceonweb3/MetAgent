import test from "node:test";
import assert from "node:assert/strict";
import { parseTopPools, enrichDiscoveryPools, logoUrl } from "../src/bg/discovery.js";

const POOL_A = "FJs4LNWrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const POOL_B = "3fffAVYrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const ANT = "ANTBTZQ1EUuTxUs3tfeampxdqTWPHmwyJmcWj4xoAyNe";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";

const pool = (address, dex, base, quote, attrs = {}) => ({
  attributes: { address, name: "X / Y", reserve_in_usd: "1000", volume_usd: { h24: "5000" }, price_change_percentage: { h24: "1.5" }, pool_created_at: "2026-12-11T08:00:00Z", ...attrs },
  relationships: { dex: { data: { id: dex } }, base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: `solana_${quote}` } } },
});

test("parseTopPools reads a DLMM pool with symbols from `included`", () => {
  const [p] = parseTopPools({
    data: [pool(POOL_A, "meteora", ANT, USDC, { reserve_in_usd: "592844.1", volume_usd: { h24: "19526782" }, price_change_percentage: { h24: "-1.82" } })],
    included: [{ attributes: { address: ANT, symbol: "ANT" } }, { attributes: { address: USDC, symbol: "USDC" } }],
  });
  assert.equal(p.type, "DLMM");
  assert.equal(p.baseSymbol, "ANT");
  assert.equal(p.quoteSymbol, "USDC");
  assert.equal(p.baseMint, ANT);
  assert.equal(p.quoteMint, USDC);
  assert.equal(p.volume24h, 19526782);
  assert.equal(p.tvl, 592844.1);
  assert.ok(Math.abs(p.volTvl - 19526782 / 592844.1) < 1e-9);
  assert.equal(p.priceChange24h, -1.82);
  assert.equal(p.createdAt, Date.parse("2026-12-11T08:00:00Z"));
  assert.match(p.meteoraUrl, new RegExp(`^https://app\\.meteora\\.ag/dlmm/${POOL_A}\\?referral_code=`));
});

test("parseTopPools: DAMM v2 with TVL 0 gets no TVL and no Vol/TVL; symbols fall back to the name", () => {
  const [p] = parseTopPools({ data: [pool(POOL_B, "meteora-damm-v2", ANT, SOL, { name: "Ei / SOL", reserve_in_usd: "0" })] });
  assert.equal(p.type, "DAMM v2");
  assert.equal(p.tvl, null);
  assert.equal(p.volTvl, null);
  assert.equal(p.baseSymbol, "Ei");
  assert.equal(p.quoteSymbol, "SOL");
  assert.equal(p.meteoraUrl, `https://app.meteora.ag/dammv2/${POOL_B}`);
});

test("parseTopPools skips other dexes, missing addresses and duplicates; keeps the answer's order", () => {
  const list = parseTopPools({
    data: [
      pool(POOL_B, "meteora-damm-v2", ANT, SOL),
      pool(POOL_A, "raydium", ANT, SOL),
      pool("", "meteora", ANT, SOL),
      pool(POOL_A, "meteora", ANT, USDC),
      pool(POOL_B, "meteora", ANT, SOL),
    ],
  });
  assert.deepEqual(list.map((p) => [p.address, p.type]), [[POOL_B, "DAMM v2"], [POOL_A, "DLMM"]]);
});

test("parseTopPools: missing numbers become null, a malformed answer an empty list", () => {
  const [p] = parseTopPools({ data: [pool(POOL_A, "meteora", ANT, USDC, { price_change_percentage: undefined, pool_created_at: "soon", reserve_in_usd: "abc" })] });
  assert.equal(p.priceChange24h, null);
  assert.equal(p.createdAt, null);
  assert.equal(p.tvl, null);
  for (const bad of [null, undefined, {}, { data: "x" }, "oops"]) assert.deepEqual(parseTopPools(bad), []);
});

const NOW = Date.parse("2026-12-11T12:00:00Z");
const TOKEN = "Tok1111111111111111111111111111111111111111";
const meteora = (tvl, token = {}, extra = {}) => ({
  tvl,
  created_at: NOW - 30 * 86_400_000,
  is_blacklisted: false,
  token_x: { address: SOL, symbol: "SOL", holders: 3_800_000, freeze_authority_disabled: true },
  token_y: { address: TOKEN, symbol: "TOK", holders: 5000, freeze_authority_disabled: true, ...token },
  ...extra,
});
const listed = (address, dex, attrs) => parseTopPools({ data: [pool(address, dex, TOKEN, SOL, { fdv_usd: "2000000", volume_usd: { h24: "100000" }, ...attrs })] })[0];

test("enrichDiscoveryPools: Meteora's TVL replaces CoinGecko's, a healthy token is low risk", async () => {
  const p = listed(POOL_B, "meteora-damm-v2", { reserve_in_usd: "0" });
  const { pools, hiddenEmpty } = await enrichDiscoveryPools([p], { fetchPool: async () => meteora(50_000), now: NOW });
  assert.equal(hiddenEmpty, 0);
  assert.equal(pools[0].tvl, 50_000);
  assert.equal(pools[0].tvlSource, "meteora");
  assert.equal(pools[0].volTvl, 2);
  assert.equal(pools[0].risk, "low");
});

test("enrichDiscoveryPools hides empty pools, drops DLMM pools Meteora doesn't know, keeps failed lookups", async () => {
  const empty = listed(POOL_B, "meteora-damm-v2", {});
  const notDlmm = listed(POOL_A, "meteora", {});
  const failed = listed("Fai1111111111111111111111111111111111111111", "meteora", { reserve_in_usd: "7000" });
  const unknownDamm = listed("Unk1111111111111111111111111111111111111111", "meteora-damm-v2", { reserve_in_usd: "0" });
  const answers = { [empty.address]: meteora(999), [notDlmm.address]: null, [unknownDamm.address]: null };
  const fetchPool = async (type, address) => {
    if (address === failed.address) throw new Error("timeout");
    return answers[address];
  };
  const { pools, hiddenEmpty } = await enrichDiscoveryPools([empty, notDlmm, failed, unknownDamm], { fetchPool, now: NOW });
  assert.equal(hiddenEmpty, 1);
  assert.deepEqual(pools.map((p) => [p.address, p.tvlSource, p.risk]), [[failed.address, "coingecko", null], [unknownDamm.address, null, null]]);
});

test("enrichDiscoveryPools: active freeze authority is high risk, few holders a caution, blacklist high", async () => {
  const p = listed(POOL_B, "meteora-damm-v2", {});
  const run = (info) => enrichDiscoveryPools([p], { fetchPool: async () => info, now: NOW }).then((r) => r.pools[0]);
  const frozen = await run(meteora(20_000, { freeze_authority_disabled: false }));
  assert.equal(frozen.risk, "high");
  assert.ok(frozen.riskReasons.some((r) => /freeze/i.test(r)));
  const few = await run(meteora(20_000, { holders: 12 }));
  assert.equal(few.risk, "caution");
  assert.ok(few.riskReasons.length > 0);
  const banned = await run(meteora(20_000, {}, { is_blacklisted: true }));
  assert.equal(banned.risk, "high");
  assert.equal(banned.riskReasons[0], "Blacklisted by Meteora");
});

test("enrichDiscoveryPools: a pair of two quote tokens (SOL / USDC) needs no token check", async () => {
  const p = parseTopPools({ data: [pool(POOL_A, "meteora", SOL, USDC)] })[0];
  const info = { tvl: 2_000_000, created_at: NOW, token_x: { address: SOL, holders: 1 }, token_y: { address: USDC, holders: 1, freeze_authority_disabled: false } };
  const { pools } = await enrichDiscoveryPools([p], { fetchPool: async () => info, now: NOW });
  assert.equal(pools[0].risk, "low");
  assert.deepEqual(pools[0].riskReasons, []);
});

test("enrichDiscoveryPools: a Meteora-verified token with a freeze authority (tokenized stock) gets no warning", async () => {
  const p = listed(POOL_B, "meteora-damm-v2", {});
  const run = (info) => enrichDiscoveryPools([p], { fetchPool: async () => info, now: NOW }).then((r) => r.pools[0]);
  const stock = await run(meteora(500_000, { is_verified: true, freeze_authority_disabled: false, holders: 12 }));
  assert.equal(stock.risk, "low");
  assert.deepEqual(stock.riskReasons, []);
  const blocked = await run(meteora(500_000, { is_verified: true, freeze_authority_disabled: false }, { is_blacklisted: true }));
  assert.equal(blocked.risk, "high");
  const unverified = await run(meteora(500_000, { is_verified: false, freeze_authority_disabled: false }));
  assert.equal(unverified.risk, "high");
  const verifiedFew = await run(meteora(500_000, { is_verified: true, freeze_authority_disabled: true, holders: 12 }));
  assert.equal(verifiedFew.risk, "caution");
});

// ── Token logos (DC4) ──

const CG = "https://coin-images.coingecko.com/coins/images/6319";

test("logoUrl keeps CoinGecko image hosts over https and shrinks large/thumb to small", () => {
  assert.equal(logoUrl(`${CG}/large/USDC.png?1769615602`), `${CG}/small/USDC.png?1769615602`);
  assert.equal(logoUrl(`${CG}/thumb/USDC.png`), `${CG}/small/USDC.png`);
  assert.equal(logoUrl(`${CG}/small/USDC.png`), `${CG}/small/USDC.png`);
  assert.equal(logoUrl("https://assets.geckoterminal.com/ggv2u6xxnd2fu7ul4cyw09zt973g"), "https://assets.geckoterminal.com/ggv2u6xxnd2fu7ul4cyw09zt973g");
  assert.equal(logoUrl(`  https://COIN-IMAGES.coingecko.com/coins/images/1/large/a.png  `), "https://coin-images.coingecko.com/coins/images/1/small/a.png");
});

test("logoUrl refuses other hosts, schemes, junk and the 'missing' placeholder", () => {
  for (const bad of [undefined, null, "", "  ", 42, {}, "not a url", "/coins/images/1/large/a.png",
    "http://coin-images.coingecko.com/coins/images/1/large/a.png", "https://evil.example/a.png",
    "https://coin-images.coingecko.com.evil.example/a.png", "javascript:alert(1)", "data:image/png;base64,AAAA",
    "https://assets.geckoterminal.com/images/missing.png", `${CG}/large/missing_large.png`, `${CG}/small/MISSING_SMALL.PNG?1`]) {
    assert.equal(logoUrl(bad), null, String(bad));
  }
  assert.ok(logoUrl("https://assets.geckoterminal.com/a/not-missing.png"));
  assert.ok(logoUrl("https://assets.geckoterminal.com/a/missingno.png"));
});

test("parseTopPools gives each side its logo from `included`, null when absent; enrich keeps them", async () => {
  const list = parseTopPools({
    data: [pool(POOL_A, "meteora", ANT, USDC), pool(POOL_B, "meteora-damm-v2", USDC, SOL)],
    included: [
      null,
      { attributes: { address: ANT, symbol: "ANT", image_url: "https://assets.geckoterminal.com/images/missing.png" } },
      { attributes: { address: USDC, symbol: "USDC", image_url: `${CG}/large/USDC.png` } },
    ],
  });
  assert.deepEqual(list.map((p) => [p.baseLogo, p.quoteLogo]), [[null, `${CG}/small/USDC.png`], [`${CG}/small/USDC.png`, null]]);
  const { pools } = await enrichDiscoveryPools(list, { fetchPool: async () => { throw new Error("down"); }, now: NOW });
  assert.deepEqual(pools.map((p) => [p.baseLogo, p.quoteLogo]), [[null, `${CG}/small/USDC.png`], [`${CG}/small/USDC.png`, null]]);
});
