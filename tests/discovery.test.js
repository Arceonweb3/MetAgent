// Discovery (DC6): Meteora's DLMM and DAMM v2 pool lists ranked by 24h Fee/TVL (src/bg/discovery.js)
import test from "node:test";
import assert from "node:assert/strict";
import { rankLpPools, LP_POOLS_QUERY } from "../src/bg/discovery.js";
import { meteoraPoolUrl } from "../src/shared/pools.js";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const addr = (c) => c.repeat(43).slice(0, 43);

/** One entry of Meteora's `pools` list, as the live API sends it */
const lp = (c, { tvl = 50_000, vol = 200_000, fees = 5_000, ratio = 10, token = {}, ...extra } = {}) => ({
  address: addr(c),
  name: `T${c}-SOL`,
  token_x: { address: addr(c.toLowerCase()), symbol: `T${c}`, holders: 5000, freeze_authority_disabled: true, is_verified: false, market_cap: 2_000_000, ...token },
  token_y: { address: SOL, symbol: "SOL", holders: 3_800_000, freeze_authority_disabled: true, is_verified: true, market_cap: 3e10 },
  tvl,
  created_at: NOW - 30 * 86_400_000,
  volume: { "24h": vol },
  fees: { "24h": fees },
  fee_tvl_ratio: { "24h": ratio },
  is_blacklisted: false,
  ...extra,
});
const list = (...data) => ({ total: data.length, pages: 1, current_page: 1, page_size: 20, data });

test("the request asks Meteora for the highest 24h Fee/TVL first, 20 pools, above both floors", () => {
  const q = new URLSearchParams(LP_POOLS_QUERY.split("?")[1]);
  assert.ok(LP_POOLS_QUERY.startsWith("pools?"));
  assert.equal(q.get("sort_by"), "fee_tvl_ratio_24h:desc");
  assert.equal(q.get("page_size"), "20");
  assert.equal(q.get("filter_by"), "tvl>=10000 && volume_24h>=10000");
});

test("rankLpPools reads a pool: base side first, Meteora numbers, Fee/TVL in percent, link to Meteora", () => {
  const [p] = rankLpPools({ dlmm: list(lp("A", { ratio: 31.76 })) }, { now: NOW });
  assert.equal(p.type, "DLMM");
  assert.equal(p.baseSymbol, "TA");
  assert.equal(p.quoteSymbol, "SOL");
  assert.equal(p.baseMint, addr("a"));
  assert.equal(p.quoteMint, SOL);
  assert.equal(p.tvl, 50_000);
  assert.equal(p.tvlSource, "meteora");
  assert.equal(p.volume24h, 200_000);
  assert.equal(p.volTvl, 4);
  assert.equal(p.fees24h, 5_000);
  assert.equal(p.feeTvl24h, 31.76);
  assert.equal(p.fdvUsd, 2_000_000);
  assert.equal(p.priceChange24h, null);
  assert.equal(p.createdAt, NOW - 30 * 86_400_000);
  assert.equal(p.baseLogo, null);
  assert.equal(p.meteoraUrl, meteoraPoolUrl("DLMM", addr("A")));
  assert.ok(p.meteoraUrl.startsWith(`https://app.meteora.ag/dlmm/${addr("A")}`));
  assert.equal(p.risk, "low");
});

test("rankLpPools: SOL as token_x still ends up as the quote", () => {
  const raw = lp("B");
  [raw.token_x, raw.token_y] = [raw.token_y, raw.token_x];
  const [p] = rankLpPools({ damm: list(raw) }, { now: NOW });
  assert.equal(p.type, "DAMM v2");
  assert.equal(`${p.baseSymbol} / ${p.quoteSymbol}`, "TB / SOL");
  assert.equal(p.meteoraUrl.includes(addr("B")), true);
});

test("rankLpPools merges both lists by Fee/TVL; ties keep DLMM first; at most 20", () => {
  const ranked = rankLpPools({
    dlmm: list(lp("A", { ratio: 5 }), lp("B", { ratio: 20 })),
    damm: list(lp("C", { ratio: 20 }), lp("D", { ratio: 30 })),
  }, { now: NOW });
  assert.deepEqual(ranked.map((p) => p.baseSymbol), ["TD", "TB", "TC", "TA"]);
  const many = Array.from({ length: 25 }, (_, i) => lp(String.fromCharCode(65 + i), { ratio: i }));
  const top = rankLpPools({ dlmm: list(...many) }, { now: NOW });
  assert.equal(top.length, 20);
  assert.equal(top[0].feeTvl24h, 24);
  assert.equal(top[19].feeTvl24h, 5);
});

test("rankLpPools leaves out tiny, blacklisted, duplicate and malformed pools", () => {
  const ranked = rankLpPools({
    dlmm: list(
      lp("A", { tvl: 9_999 }),
      lp("B", { vol: 9_999 }),
      lp("C", { tvl: 10_000, vol: 10_000 }),        // exactly the floors: kept
      lp("D", { is_blacklisted: true }),
      lp("E", { fee_tvl_ratio: {} }),
      lp("F", { ratio: -1 }),
      lp("G", { tvl: "50000" }),                    // text is not a number
      null, "x", { address: "" },
      lp("H", { fees: null }),                       // no fees: kept, shown "—"
    ),
    damm: list(lp("C", { ratio: 99 })),             // same address again: the first one wins
  }, { now: NOW });
  assert.deepEqual(ranked.map((p) => p.baseSymbol), ["TC", "TH"]);
  assert.equal(ranked[0].type, "DLMM");
  assert.equal(ranked[1].fees24h, null);
});

test("rankLpPools: a failed or malformed side gives no pools, never an error", () => {
  for (const bad of [null, undefined, {}, { data: "x" }, "oops"]) {
    assert.deepEqual(rankLpPools({ dlmm: bad, damm: bad }, { now: NOW }), []);
  }
  assert.equal(rankLpPools({ dlmm: null, damm: list(lp("A")) }, { now: NOW }).length, 1);
  assert.deepEqual(rankLpPools(), []);
});

test("rankLpPools: active freeze authority is high risk, few holders a caution", () => {
  const one = (token) => rankLpPools({ dlmm: list(lp("A", { token })) }, { now: NOW })[0];
  const frozen = one({ freeze_authority_disabled: false });
  assert.equal(frozen.risk, "high");
  assert.ok(frozen.riskReasons.some((r) => /freeze/i.test(r)));
  const few = one({ holders: 12 });
  assert.equal(few.risk, "caution");
  assert.ok(few.riskReasons.length > 0);
});

test("rankLpPools: a pair of two quote tokens (SOL / USDC) needs no token check", () => {
  const raw = lp("A", { token: { address: USDC, symbol: "USDC", holders: 1, freeze_authority_disabled: false } });
  const [p] = rankLpPools({ dlmm: list(raw) }, { now: NOW });
  assert.equal(`${p.baseSymbol} / ${p.quoteSymbol}`, "SOL / USDC");
  assert.equal(p.risk, "low");
  assert.deepEqual(p.riskReasons, []);
});

test("rankLpPools: a Meteora-verified token with a freeze authority (tokenized stock) gets no warning", () => {
  const one = (token) => rankLpPools({ dlmm: list(lp("A", { token })) }, { now: NOW })[0];
  assert.equal(one({ is_verified: true, freeze_authority_disabled: false, holders: 12 }).risk, "low");
  assert.equal(one({ is_verified: false, freeze_authority_disabled: false }).risk, "high");
  assert.equal(one({ is_verified: true, freeze_authority_disabled: true, holders: 12 }).risk, "caution");
});
