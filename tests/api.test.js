const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, CORE } = require("./load");

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const FAKE_USDC = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

const M = loadMetAgent(CORE);

test("isValidSolanaAddress accepts Base58 mints", () => {
  assert.equal(M.isValidSolanaAddress(MINT), true);
  assert.equal(M.isValidSolanaAddress(USDC), true);
});

test("isValidSolanaAddress rejects non-Base58 characters (0, O, I, l)", () => {
  assert.equal(M.isValidSolanaAddress("0GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr"), false);
  assert.equal(M.isValidSolanaAddress("OGCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr"), false);
  assert.equal(M.isValidSolanaAddress("lGCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr"), false);
});

test("isValidSolanaAddress rejects system programs, short strings and EVM addresses", () => {
  assert.equal(M.isValidSolanaAddress("11111111111111111111111111111111"), false);
  assert.equal(M.isValidSolanaAddress("abc"), false);
  assert.equal(M.isValidSolanaAddress("0x52908400098527886E0F7030069857D2E4169EE7"), false);
});

test("extractAddressesFromURL finds the mint on supported sites", () => {
  const cases = [
    `https://dexscreener.com/solana/${MINT}`,
    `https://gmgn.ai/sol/token/${MINT}`,
    `https://axiom.trade/t/${MINT}`,
    `https://pump.fun/coin/${MINT}`,
    `https://jup.ag/swap?inputMint=${MINT}`,
  ];
  for (const url of cases) {
    const Mx = loadMetAgent(CORE, { url });
    assert.deepEqual([...Mx.extractAddressesFromURL()], [MINT], url);
  }
});

test("extractAddressesFromURL accepts lowercased DexScreener pair addresses", () => {
  const pair = "5mxppt9pftdyk624qq5lxbw1hfgr4ycqeafudkmtkyvy";
  const Mx = loadMetAgent(CORE, { url: `https://dexscreener.com/solana/${pair}` });
  assert.deepEqual([...Mx.extractAddressesFromURL()], [pair]);
});

test("extractAddressesFromURL ignores non-Solana DexScreener chains", () => {
  for (const path of ["bsc/0x13b86fcf85c9c8f5c36593822d216b8893c25450", "ethereum/0x13b86fcf85c9c8f5c36593822d216b8893c25450", "base"]) {
    const Mx = loadMetAgent(CORE, { url: `https://dexscreener.com/${path}` });
    assert.deepEqual([...Mx.extractAddressesFromURL()], [], path);
  }
});

test("detectOtherChain names the non-Solana DexScreener chain", () => {
  let Mx = loadMetAgent(CORE, { url: "https://dexscreener.com/bsc/0x13b86fcf85c9c8f5c36593822d216b8893c25450" });
  assert.equal(Mx.detectOtherChain(), "bsc");
  Mx = loadMetAgent(CORE, { url: `https://dexscreener.com/solana/${MINT}` });
  assert.equal(Mx.detectOtherChain(), null);
});

test("extractAddressesFromURL ignores Birdeye pages for other chains", () => {
  const Mx = loadMetAgent(CORE, { url: "https://birdeye.so/token/0x52908400098527886E0F7030069857D2E4169EE7?chain=ethereum" });
  assert.deepEqual([...Mx.extractAddressesFromURL()], []);
});

test("classifyPoolType: DLMM, DAMM v2, and DAMM v1 excluded", () => {
  assert.equal(M.classifyPoolType({ labels: ["DLMM"] }), "DLMM");
  assert.equal(M.classifyPoolType({ labels: ["DYN2"] }), "DAMM v2");
  assert.equal(M.classifyPoolType({ labels: ["DYN"] }), null);
  assert.equal(M.classifyPoolType({ labels: [] }), null);
});

test("isTrustedQuotePool checks the quote by address, not by symbol", () => {
  const real = { baseToken: { address: MINT }, quoteToken: { address: USDC, symbol: "USDC" } };
  const spoof = { baseToken: { address: MINT }, quoteToken: { address: FAKE_USDC, symbol: "USDC" } };
  assert.equal(M.isTrustedQuotePool(real, MINT), true);
  assert.equal(M.isTrustedQuotePool(spoof, MINT), false);
});

function pair(overrides = {}) {
  return {
    pairAddress: "PooL1111111111111111111111111111111111111111",
    labels: ["DLMM"],
    baseToken: { address: MINT, symbol: "TKN" },
    quoteToken: { address: USDC, symbol: "USDC" },
    priceUsd: "1.00",
    volume: { h24: 10_000 },
    liquidity: { usd: 5_000 },
    _meteoraData: { fee24h: 50, tvl: 5_000, binStep: 80, baseFeePct: 0.5 },
    ...overrides,
  };
}

test("normalizePair computes fee/TVL yield and APR", () => {
  const p = M.normalizePair(pair(), MINT, 1.0);
  assert.equal(p.type, "DLMM");
  assert.equal(p.fee24hPct, 1); // 50 / 5000 * 100
  assert.equal(p.apr, 365);
  assert.equal(p.binStep, 80);
  assert.equal(p.isTrustedQuote, true);
  assert.equal(p.meteoraUrl.startsWith(`https://app.meteora.ag/dlmm/${p.address}`), true);
});

test("normalizePair price-gap levels: none <= 10%, warning > 10%, critical > 20%", () => {
  assert.equal(M.PRICE_GAP_WARN_PCT, 10);
  assert.equal(M.PRICE_GAP_CRITICAL_PCT, 20);
  assert.equal(M.normalizePair(pair({ priceUsd: "1.05" }), MINT, 1.0).priceWarning, "none");
  assert.equal(M.normalizePair(pair({ priceUsd: "1.10" }), MINT, 1.0).priceWarning, "none");
  assert.equal(M.normalizePair(pair({ priceUsd: "1.15" }), MINT, 1.0).priceWarning, "mild");
  assert.equal(M.normalizePair(pair({ priceUsd: "0.85" }), MINT, 1.0).priceWarning, "mild");
  assert.equal(M.normalizePair(pair({ priceUsd: "1.25" }), MINT, 1.0).priceWarning, "severe");
  assert.equal(M.normalizePair(pair({ priceUsd: "0.70" }), MINT, 1.0).priceWarning, "severe");
});

test("tokenUsdPrice ignores zero prices and pairs where the token is the quote side", () => {
  assert.equal(M.tokenUsdPrice(pair({ priceUsd: "0.5" }), MINT), 0.5);
  assert.equal(M.tokenUsdPrice(pair({ priceUsd: "0" }), MINT), null);
  assert.equal(M.tokenUsdPrice(pair({ priceUsd: null }), MINT), null);
  const flipped = pair({ baseToken: { address: USDC, symbol: "USDC" }, quoteToken: { address: MINT, symbol: "TKN" }, priceUsd: "1.00" });
  assert.equal(M.tokenUsdPrice(flipped, MINT), null);
  assert.equal(M.normalizePair(pair({ priceUsd: "0" }), MINT, 1.0).priceWarning, "none");
});

test("getFilteredAndSortedPools filters by type and sorts by the chosen metric", () => {
  const Mx = loadMetAgent(CORE);
  Mx.state.cachedAllPools = [
    { type: "DLMM", volume24h: 100, fee24h: 9, tvl: 10, priceWarning: "none", isTrustedQuote: true },
    { type: "DAMM v2", volume24h: 500, fee24h: 1, tvl: 50, priceWarning: "none", isTrustedQuote: true },
    { type: "DLMM", volume24h: 300, fee24h: 5, tvl: 0.5, priceWarning: "severe", isTrustedQuote: true },
  ];
  const fs = Mx.state.filterState;

  assert.equal(fs.onlyTrustedQuotes, true, "trusted-quote filter is on by default");
  assert.equal(Mx.isFilterActive(), false, "the defaults do not count as an active filter");
  assert.deepEqual(Array.from(Mx.getFilteredAndSortedPools(), (p) => p.volume24h), [500, 300, 100]);

  fs.poolType = "dlmm";
  assert.deepEqual(Array.from(Mx.getFilteredAndSortedPools(), (p) => p.volume24h), [300, 100]);

  fs.sortBy = "fees";
  assert.deepEqual(Array.from(Mx.getFilteredAndSortedPools(), (p) => p.fee24h), [9, 5]);

  fs.hideGapped = true;
  fs.onlyWithTvl = true;
  assert.deepEqual(Array.from(Mx.getFilteredAndSortedPools(), (p) => p.fee24h), [9]);
});
