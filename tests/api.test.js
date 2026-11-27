import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, CORE } from "./load.js";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";
const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const FAKE_USDC = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

const M = loadMetAgent(CORE);
const bg = loadBackground().bg;

test("isValidSolanaAddress accepts Base58 mints", () => {
  assert.equal(M.isValidSolanaAddress(MINT), true);
  assert.equal(M.isValidSolanaAddress(USDC), true);
});

test("isValidSolanaAddress rejects non-Base58 characters (0, O, I, l)", () => {
  assert.equal(M.isValidSolanaAddress("0GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr"), false);
  assert.equal(M.isValidSolanaAddress("OGCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr"), false);
  assert.equal(M.isValidSolanaAddress("lGCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr"), false);
});

test("isValidSolanaAddress rejects system programs, short strings and foreign-chain addresses", () => {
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
    `https://fomo.family/tokens/solana/${MINT}?r=BundleUponYou`,
    `https://titan.exchange/pro?type=1&${MINT}`,
  ];
  for (const url of cases) {
    const Mx = loadMetAgent(CORE, { url });
    assert.deepEqual([...Mx.extractAddressesFromURL()], [MINT], url);
  }
});

test("extractAddressesFromURL reads Titan pair keys (input-output)", () => {
  const SOL = "So11111111111111111111111111111111111111112";
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  for (const key of [`${MINT}-${SOL}`, `${SOL}-${MINT}`, `${USDC}-${MINT}`, `${MINT}-${USDC}`]) {
    const Mx = loadMetAgent(CORE, { url: `https://titan.exchange/pro?type=1&${key}` });
    assert.equal(Mx.extractAddressesFromURL()[0], MINT, key);
  }
  // Default Titan page USDC-SOL: SOL is ignored, so USDC is what gets scanned
  const Mx = loadMetAgent(CORE, { url: `https://titan.exchange/pro?type=1&${USDC}-${SOL}` });
  assert.deepEqual([...Mx.extractAddressesFromURL()], [USDC]);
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

test("detectAddressKindFromURL classifies mint, pair, and ambiguous URLs accurately", () => {
  for (const url of [
    `https://birdeye.so/token/${MINT}?chain=solana`,
    `https://gmgn.ai/sol/token/${MINT}`,
    `https://pump.fun/coin/${MINT}`,
    `https://solscan.io/token/${MINT}`,
    `https://jup.ag/swap?inputMint=${MINT}`,
    `https://raydium.io/swap/?inputMint=sol&outputMint=${MINT}`,
    `https://fomo.family/tokens/solana/${MINT}?r=BundleUponYou`,
    `https://titan.exchange/pro?type=1&${MINT}`,
  ]) {
    const Mx = loadMetAgent(CORE, { url });
    assert.equal(Mx.detectAddressKindFromURL(MINT), "mint", url);
  }

  // DexTools pair-explorer URLs always hold a pair address
  const MxDexTools = loadMetAgent(CORE, { url: `https://www.dextools.io/app/en/solana/pair-explorer/${MINT}` });
  assert.equal(MxDexTools.detectAddressKindFromURL(MINT), "pair");

  // Lowercased DexScreener pair containing non-Base58 'l' or '0' is guaranteed to be a pair
  const lowerPair = "5mxppt9pftdyk624qq5lxbw1hfgr4ycqeafudkmtkyvy";
  const MxPair = loadMetAgent(CORE, { url: `https://dexscreener.com/solana/${lowerPair}` });
  assert.equal(MxPair.detectAddressKindFromURL(lowerPair), "pair");

  // Valid Base58 on DexScreener or Axiom can be either a pair or a mint
  const MxUnknown = loadMetAgent(CORE, { url: `https://dexscreener.com/solana/${MINT}` });
  assert.equal(MxUnknown.detectAddressKindFromURL(MINT), "unknown");
  const MxAxiom = loadMetAgent(CORE, { url: `https://axiom.trade/t/${MINT}` });
  assert.equal(MxAxiom.detectAddressKindFromURL(MINT), "unknown");
});

test("normalizePoolsPayload normalizes a payload and excludes DAMM v1", () => {
  const payload = {
    tokenMint: MINT,
    tokenSymbol: "TKN",
    tokenName: "Token",
    benchmarkPrice: 1.0,
    marketCap: 250_000,
    stale: true,
    partial: false,
    allPairs: [
      { ...pair(), chainId: "solana", dexId: "dlmm" },
      { ...pair({ pairAddress: "V1PooL1111111111111111111111111111111111111", labels: ["DYN"] }), chainId: "solana", dexId: "meteora" },
    ],
    rugTelemetry: {
      mintMeta: { exists: true, rpcFailed: false, freezeAuthority: null, mintAuthority: null, transferFeeBps: 0, transferFeePct: 0, isToken2022: false },
      holders: 500,
      fdvUsd: 250_000,
      createdAtMs: Date.now() - 86_400_000,
    },
  };
  const out = M.normalizePoolsPayload(payload);
  assert.equal(out.pools.length, 1);
  assert.equal(out.pools[0].type, "DLMM");
  assert.equal(out.stale, true);
  assert.equal(out.rugCheck?.status, "safe");
});

test("extractAddressesFromURL ignores Birdeye pages for other chains", () => {
  const Mx = loadMetAgent(CORE, { url: "https://birdeye.so/token/0x52908400098527886E0F7030069857D2E4169EE7?chain=ethereum" });
  assert.deepEqual([...Mx.extractAddressesFromURL()], []);
});

test("extractAddressesFromURL finds nothing on a known site's wallet, profile or other-chain page", () => {
  const WALLET = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
  // A foreign-chain address without zeros: its "x…" part looks like base58 to a generic URL scan
  const FOREIGN = "0x9d1E9d4a7Bf3eAc5c8F2e7dB8a6cF3e1B2a4c5D6";
  for (const url of [
    `https://gmgn.ai/sol/address/${WALLET}`,
    `https://gmgn.ai/bsc/token/${FOREIGN}`,
    `https://birdeye.so/token/${FOREIGN}?chain=ethereum`,
    `https://birdeye.so/profile/${WALLET}`,
    `https://solscan.io/account/${WALLET}`,
    `https://axiom.trade/portfolio?wallet=${WALLET}`,
    `https://www.dextools.io/app/en/ether/pair-explorer/${FOREIGN}`,
  ]) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], [], url);
  }
});

test("extractAddressesFromURL finds the token on Axiom's /token/ page (regression: B8 dropped it)", () => {
  const url = "https://axiom.trade/token/2T56GBrvcyeWWyhUAzsTFW4AcFag1nr7xyzrtZn7pump?chain=sol&chains=sol,robinhood,eth&pulseChains=sol&trackerChains=sol,robinhood,bnb,base,eth,hype,arc,ink&discoverChains=sol";
  assert.deepEqual([...M.extractAddressesFromURL(url)], ["2T56GBrvcyeWWyhUAzsTFW4AcFag1nr7xyzrtZn7pump"]);
  assert.deepEqual([...M.extractAddressesFromURL(`https://axiom.trade/token/${MINT}?chain=eth`)], [], "another chain");
});

test("real token URLs collected from the live sites (12 Nov 2026) find the token", () => {
  const PUMP = "2T56GBrvcyeWWyhUAzsTFW4AcFag1nr7xyzrtZn7pump";
  const cases = {
    [`https://birdeyeterminal.com/solana/token/${PUMP}`]: [PUMP],            // birdeye.so redirects here
    [`https://birdeyeterminal.com/solana/supercharts/${PUMP}`]: [PUMP],
    [`https://birdeyeterminal.com/solana/token/undefined/${PUMP}?chain=solana`]: [PUMP],
    [`https://gmgn.ai/sol/token/${PUMP}`]: [PUMP],
    [`https://gmgn.ai/sol/token/solscan_${PUMP}?utm_source=solscan`]: [PUMP],
    [`https://axiom.trade/t/${PUMP}/@solscanio?chain=sol&utm_source=solscan`]: [PUMP],
    [`https://pump.fun/coin/${PUMP}?signup=1&referral=Solscan_HQ`]: [PUMP],
    [`https://photon-sol.tinyastro.io/en/r/solscanofficial/${PUMP}?utm_source=solscan`]: [PUMP],
    [`https://www.defined.fi/token/sol/${PUMP}`]: [PUMP],
    [`https://www.dextools.io/app/en/solana/pair-explorer/${PUMP}?utm_source=solscan`]: [PUMP],
    [`https://solscan.io/token/${PUMP}`]: [PUMP],
    [`https://raydium.io/swap/?inputMint=sol&outputMint=${PUMP}`]: [PUMP],
    [`https://raydium.io/swap/?inputMint=${PUMP}&outputMint=${USDC}`]: [PUMP, USDC],
    [`https://jup.ag/?sell=${USDC}&buy=${PUMP}`]: [PUMP, USDC],
    [`https://jup.ag/?sell=${PUMP}&buy=${SOL}`]: [PUMP],
    [`https://titan.exchange/pro?type=1&${USDC}-${PUMP}`]: [PUMP, USDC],
  };
  for (const [url, expected] of Object.entries(cases)) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], expected, url);
  }
  assert.equal(M.detectAddressKindFromURL(PUMP, `https://birdeyeterminal.com/solana/token/${PUMP}`), "mint");
  // A GMGN referral link is a token page too: the scan may take the fast mint path
  assert.equal(M.detectAddressKindFromURL(PUMP, `https://gmgn.ai/sol/token/solscan_${PUMP}?utm_source=solscan`), "mint");
});

test("a URL shape no site rule knows still finds the token (fallback): referral prefixes, query forms", () => {
  for (const url of [
    `https://axiom.trade/meme/${MINT}?chain=sol`,
    `https://neo.bullx.io/terminal?chainId=1399811149&address=${MINT}`,
    `https://raydium.io/swap/?inputMint=sol&outputMint=${MINT}`,
    `https://gmgn.ai/sol/token/aBcD1234_${MINT}`,
    `https://photon-sol.tinyastro.io/en/lp/${MINT}?handle=x`,
  ]) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], [MINT], url);
  }
});

test("the fallback skips wallet pages and other chains, including Tron's Solana-like addresses", () => {
  const WALLET = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
  for (const url of [
    `https://neo.bullx.io/terminal?chainId=1&address=${MINT}`,
    `https://gmgn.ai/tron/token/TXL6rJbvmjD46zeN1JssfgxvSo99qC8MRT`,
    `https://axiom.trade/tracker?wallet=${WALLET}`,
    `https://example.com/wallets/${WALLET}`,
    `https://example.com/swap?user=${WALLET}`,
  ]) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], [], url);
  }
});

test("extractAddressesFromURL reads DEXTools Solana pairs, and any address on other sites (toolbar icon)", () => {
  for (const url of [
    `https://www.dextools.io/app/solana/pair-explorer/${MINT}`,
    `https://www.dextools.io/app/en/solana/pair-explorer/${MINT}?t=1`,
    `https://example.com/anything/${MINT}`,
  ]) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], [MINT], url);
  }
});

test("classifyPoolType: DLMM, DAMM v2, and DAMM v1 excluded", () => {
  assert.equal(M.classifyPoolType({ labels: ["DLMM"] }), "DLMM");
  assert.equal(M.classifyPoolType({ labels: ["DYN2"] }), "DAMM v2");
  assert.equal(M.classifyPoolType({ labels: ["DYN"] }), null);
  assert.equal(M.classifyPoolType({ labels: [] }), null);
});

// "DLMM Pro" is its own array element, so the plain "DLMM" checks never matched it: the pool stayed
// unlabelled and Phase 2 asked both datapi hosts about it, getting two 404s (it lives on
// dlmm-pro.datapi.meteora.ag, which MetAgent does not read). It must classify out like DAMM v1 so
// those two requests are never made, while the pool stays hidden as it already was.
test("DLMM Pro is excluded up front, not probed as DLMM or DAMM v2", () => {
  const pro = { chainId: "solana", dexId: "meteora", labels: ["DLMM Pro"] };
  assert.equal(M.isDlmmPro(pro), true);
  assert.equal(M.classifyPoolType(pro), null);
  assert.equal(M.isSupportedMeteoraPair(pro), false, "Phase 2 only enriches supported pairs");
  assert.equal(M.isShownPool(pro), false);
  // A plain DLMM pool is untouched by the new check
  const dlmm = { chainId: "solana", dexId: "meteora", labels: ["DLMM"] };
  assert.equal(M.isDlmmPro(dlmm), false);
  assert.equal(M.isSupportedMeteoraPair(dlmm), true);
  assert.equal(M.classifyPoolType(dlmm), "DLMM");
  // An unlabelled Meteora pool keeps the both-hosts probe: it may still be either type
  const unknown = { chainId: "solana", dexId: "meteora", labels: [] };
  assert.equal(M.isSupportedMeteoraPair(unknown), true);
  assert.equal(M.classifyPoolType(unknown), null);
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

test("tokenUsdPrice handles custom pairs and inverted quote-side pairs on PumpSwap/Pump.fun", () => {
  const CUSTOM_QUOTE = "7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump";
  // Custom pair where watched token is base (e.g. SMOOVE / NIO on PumpSwap)
  const customBasePair = pair({
    baseToken: { address: MINT, symbol: "SMOOVE" },
    quoteToken: { address: CUSTOM_QUOTE, symbol: "NIO" },
    priceUsd: "0.00007835"
  });
  assert.equal(M.tokenUsdPrice(customBasePair, MINT), 0.00007835);

  // Inverted custom pair where watched token is quote (e.g. OTHER / SMOOVE on Pump.fun)
  // 1 OTHER = $2.00 USD, 1 OTHER = 100 SMOOVE => 1 SMOOVE = $2.00 / 100 = $0.02 USD
  const invertedPair = pair({
    baseToken: { address: CUSTOM_QUOTE, symbol: "OTHER" },
    quoteToken: { address: MINT, symbol: "SMOOVE" },
    priceUsd: "2.00",
    priceNative: "100.0"
  });
  assert.equal(M.tokenUsdPrice(invertedPair, MINT), 0.02);

  // Inverted pair with missing/zero priceNative returns null safely
  const invalidInverted = pair({
    baseToken: { address: CUSTOM_QUOTE, symbol: "OTHER" },
    quoteToken: { address: MINT, symbol: "SMOOVE" },
    priceUsd: "2.00",
    priceNative: "0"
  });
  assert.equal(M.tokenUsdPrice(invalidInverted, MINT), null);

  // Dislocated Meteora pool compared against primary PumpSwap benchmark price (~50% price gap)
  const meteoraPool = pair({
    pairAddress: "59AJFCAqLEarzh7k6wpXLTE1KpwsQbAEs2NCtsrCAFQ1",
    baseToken: { address: MINT, symbol: "SMOOVE" },
    quoteToken: { address: SOL, symbol: "SOL" },
    priceUsd: "0.00003992",
    liquidity: { usd: 35.39 }
  });
  const normalized = M.normalizePair(meteoraPool, MINT, 0.00007835);
  assert.equal(normalized.priceWarning, "severe");
  assert.ok(normalized.priceGapPct < -45);

  // Missing priceUsd with priceNative in SOL derived via solPriceUsd
  const missingUsdPair = pair({
    baseToken: { address: MINT, symbol: "SMOOVE" },
    quoteToken: { address: SOL, symbol: "SOL" },
    priceUsd: null,
    priceNative: "0.0005"
  });
  assert.equal(M.tokenUsdPrice(missingUsdPair, MINT, 200), 0.10);
});

test("the filter modal's Reset Defaults only resets the draft, not the applied filters", () => {
  const Mx = loadMetAgent(CORE);
  Mx.state.filterState.poolType = "dlmm";
  Mx.state.filterState.binSteps = ["25"];
  Mx.state.draftFilterState = Mx.cloneFilterState(Mx.state.filterState);

  Mx.resetDraftFilterState();

  assert.equal(Mx.state.draftFilterState.poolType, "all");
  assert.deepEqual(Array.from(Mx.state.draftFilterState.binSteps), ["all"]);
  assert.equal(Mx.state.filterState.poolType, "dlmm", "applied filters change only on Apply");
  assert.deepEqual(Array.from(Mx.state.filterState.binSteps), ["25"]);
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

test("visiblePools drops untrusted-quote pools while 'Verified quotes only' is on, and the cards follow it", () => {
  const Mx = loadMetAgent(CORE);
  Mx.state.cachedAllPools = [
    { type: "DLMM", volume24h: 100, isTrustedQuote: true },
    { type: "DLMM", volume24h: 900, isTrustedQuote: false },
  ];
  assert.deepEqual(Array.from(Mx.visiblePools(), (p) => p.volume24h), [100]);
  assert.deepEqual(Array.from(Mx.getFilteredAndSortedPools(), (p) => p.volume24h), [100]);

  Mx.state.filterState.onlyTrustedQuotes = false;
  assert.deepEqual(Array.from(Mx.visiblePools(), (p) => p.volume24h), [100, 900]);
  assert.deepEqual(Array.from(Mx.getFilteredAndSortedPools(), (p) => p.volume24h), [900, 100]);
  assert.notEqual(Mx.visiblePools(), Mx.state.cachedAllPools, "a copy: sorting it never reorders the state");
});

test("meteoraPoolUsdPrice handles TOKEN-SOL, SOL-TOKEN, and zero-price pools without -100% bugs", () => {
  const SOL = "So11111111111111111111111111111111111111112";
  // TOKEN as token_x, SOL as token_y: current_price = 0.0001 SOL * $100 = $0.01
  const asX = bg.meteoraPoolUsdPrice({
    current_price: 0.0001,
    token_x: { address: MINT, price: 0.01 },
    token_y: { address: SOL, price: 100 },
  }, MINT);
  assert.ok(Math.abs(asX.poolUsdPrice - 0.01) < 1e-9);
  assert.equal(asX.tokenOracleUsd, 0.01);

  // SOL as token_x, TOKEN as token_y: $100 / 10000 = $0.01
  const asY = bg.meteoraPoolUsdPrice({
    current_price: 10_000,
    token_x: { address: SOL, price: 100 },
    token_y: { address: MINT, price: 0.01 },
  }, MINT);
  assert.ok(Math.abs(asY.poolUsdPrice - 0.01) < 1e-9);

  // Unseeded pool (current_price = 0) must return null, never 0
  const zero = bg.meteoraPoolUsdPrice({
    current_price: 0,
    token_x: { address: MINT, price: 0.01 },
    token_y: { address: SOL, price: 100 },
  }, MINT);
  assert.equal(zero.poolUsdPrice, null);
});

test("normalizePair prevents false -100% / +100% price gaps during heavy influx while preserving real dislocations", () => {
  // 1. Stale DexScreener seed swap ($0.00000001 -> would be -100%) overridden by live Meteora current_price ($0.0020)
  const staleSeed = M.normalizePair(
    pair({
      priceUsd: "0.00000001",
      _meteoraData: { fee24h: 50, tvl: 5_000, binStep: 80, baseFeePct: 1.0, poolUsdPrice: 0.002, tokenOracleUsd: 0.002 },
    }),
    MINT,
    0.002
  );
  assert.equal(staleSeed.priceWarning, "none");
  assert.equal(Math.round(staleSeed.priceGapPct), 0);

  // 2. Heavy-influx 2x candle where Meteora live active bin + oracle = $0.0020 while DexScreener cache = $0.0010
  const cacheSkew = M.normalizePair(
    pair({
      priceUsd: "0.0010",
      _meteoraData: { fee24h: 200, tvl: 8_000, binStep: 100, baseFeePct: 1.0, poolUsdPrice: 0.002, tokenOracleUsd: 0.002 },
    }),
    MINT,
    0.001
  );
  assert.equal(cacheSkew.priceWarning, "none");
  assert.equal(Math.round(cacheSkew.priceGapPct), 0);

  // 2b. Same influx, but the pool is only known from the Meteora search: its priceUsd is the pool's own
  // price, not a DexScreener snapshot, so it must not block the oracle correction
  const searchOnly = M.normalizePair(
    pair({
      priceUsd: "0.002",
      _fromMeteoraSearch: true,
      _meteoraData: { fee24h: 200, tvl: 8_000, binStep: 100, baseFeePct: 1.0, poolUsdPrice: 0.002, tokenOracleUsd: 0.002 },
    }),
    MINT,
    0.001
  );
  assert.equal(searchOnly.priceWarning, "none");
  assert.equal(Math.round(searchOnly.priceGapPct), 0);

  // 3. Genuinely depleted / out-of-range pool (TVL = $0 or displaced vs both benchmarks) STILL flags severe!
  const depleted = M.normalizePair(
    pair({
      priceUsd: "0.00024",
      liquidity: { usd: 0 },
      _meteoraData: { fee24h: 166, tvl: 0, binStep: null, baseFeePct: 4.0, poolUsdPrice: 0.00024, tokenOracleUsd: 0.001 },
    }),
    MINT,
    0.001
  );
  assert.equal(depleted.priceWarning, "severe");
  assert.equal(Math.round(depleted.priceGapPct), -76);

  // 4. Depleted pool with residual microscopic dust (< 0.001) and stale DexScreener cache ($494.07)
  const drainedPool = M.normalizePair(
    pair({
      liquidity: { usd: 494.07 },
      _meteoraData: {
        tvl: 0, // normalized from 0.000095068
        fee24h: 169.32,
        feeTvlRatio24h: 178113256.29,
        baseFeePct: 1.0,
      },
    }),
    MINT,
    0.00021
  );
  assert.equal(drainedPool.tvl, 0, "TVL must be 0, not DexScreener stale $494.07");
  assert.equal(drainedPool.fee24hPct, null, "Fee/TVL yield on drained pool must be null, not 178113256%");
});

test("normalizePoolsPayload computes safety rating even when 0 Meteora pools exist", () => {
  // 1. Token trades on Raydium / PumpSwap (0 Meteora pools) -> evaluates full rugCheck + marketCap
  const raydiumOnly = M.normalizePoolsPayload({
    tokenMint: MINT,
    tokenSymbol: "RAYTOK",
    tokenName: "Raydium Token",
    marketCap: 45_000,
    allPairs: [
      {
        chainId: "solana",
        dexId: "raydium",
        pairAddress: "RayPair111111111111111111111111111111111111",
        baseToken: { address: MINT, symbol: "RAYTOK", name: "Raydium Token" },
        quoteToken: { address: USDC, symbol: "USDC" },
        priceUsd: "0.045",
        liquidity: { usd: 12_000 },
        pairCreatedAt: Date.now() - 4 * 3600 * 1000,
      },
    ],
    rugTelemetry: {
      mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
      createdAtMs: Date.now() - 4 * 3600 * 1000,
    },
  });
  assert.equal(raydiumOnly.pools.length, 0);
  assert.ok(raydiumOnly.rugCheck, "expected rugCheck for non-Meteora Solana token");
  assert.equal(raydiumOnly.rugCheck.status, "safe");
  assert.equal(raydiumOnly.marketCap, 45_000);

  // 2. Unmigrated 0-pair token with valid on-chain SPL/Token-2022 mint -> evaluates rugCheck (e.g. freeze trap)
  const unmigratedRisky = M.normalizePoolsPayload({
    tokenMint: MINT,
    tokenSymbol: "PUMP",
    allPairs: [],
    rugTelemetry: {
      mintMeta: {
        exists: true,
        freezeAuthority: "EvilFreeze111111111111111111111111111111111",
        mintAuthority: null,
        transferFeePct: 0,
        isToken2022: false,
      },
    },
  });
  assert.equal(unmigratedRisky.pools.length, 0);
  assert.ok(unmigratedRisky.rugCheck);
  assert.equal(unmigratedRisky.rugCheck.status, "danger");

  // 3. Non-token base58 address (0 pairs + mintMeta.exists === false) -> rugCheck is null (never fake Safe)
  const nonToken = M.normalizePoolsPayload({
    tokenMint: "Wallet11111111111111111111111111111111111111",
    allPairs: [],
    rugTelemetry: {
      mintMeta: { exists: false, rpcFailed: false },
    },
  });
  assert.equal(nonToken.pools.length, 0);
  assert.equal(nonToken.rugCheck, null);
});

test("pool names follow Meteora's on-chain token order (SOL / AAPLCAT), not the watched-token-first sides", () => {
  // Direct pool from the Meteora datapi: background puts the watched token on the base side for the price math
  const pair = {
    chainId: "solana", dexId: "dlmm", labels: ["DLMM"], pairAddress: "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf",
    baseToken: { address: MINT, symbol: "AAPLCAT" }, quoteToken: { address: SOL, symbol: "SOL" },
    priceUsd: "0.001", volume: { h24: 100 }, liquidity: { usd: 500 },
    _meteoraData: { verifiedType: "DLMM", isExact: true, tvl: 500, tokenXSymbol: "SOL", tokenYSymbol: "AAPLCAT" },
  };
  const pool = M.normalizePair(pair, MINT, 0.001);
  assert.equal(pool.name, "SOL / AAPLCAT");
  assert.equal(pool.price, 0.001, "price math still uses the watched-token side");

  // No Meteora data (estimated pool): falls back to DexScreener's sides
  assert.equal(M.normalizePair({ ...pair, _meteoraData: { verifiedType: "DLMM" } }, MINT, 0.001).name, "AAPLCAT / SOL");

  // A pool from the Meteora search (SOL is token_x on-chain) keeps that order on the card and in alerts
  const [{ pair: searched }] = bg.searchPairs({ data: [{
    address: pair.pairAddress, current_price: 1000, tvl: 500,
    token_x: { address: SOL, symbol: "SOL", price: 1 }, token_y: { address: MINT, symbol: "AAPLCAT", price: 0.001 },
  }] }, "DLMM", MINT);
  assert.equal(searched.baseToken.address, MINT, "the watched token is on the base side");
  assert.equal(M.normalizePair(searched, MINT, 0.001).name, "SOL / AAPLCAT");
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [searched]).name, "SOL / AAPLCAT");
  assert.equal(bg.findAlertPool({ mint: MINT }, [pair]).name, "SOL / AAPLCAT");
});

// ── Messaging the background: MetAgent.ask / MetAgent.tell (src/shared/protocol.js) ──
// Promise form only: a fake whose sendMessage ignores any callback, like Firefox's `browser.*`.
function withRuntime(sendMessage) {
  return loadMetAgent(["src/scan/payload.js"], { extApi: { runtime: { id: "test", sendMessage } } });
}

test("fetchPoolsViaBackground sends one FETCH_POOLS and returns the reply's data", async () => {
  const sent = [];
  const A = withRuntime(async (msg, ...rest) => { sent.push([msg, rest.length]); return { success: true, data: { pools: [] } }; });
  assert.deepEqual(JSON.parse(JSON.stringify(await A.fetchPoolsViaBackground(MINT, { addressKind: "mint" }))), { pools: [] });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], 0, "no callback argument");
  assert.equal(sent[0][0].type, A.MSG.FETCH_POOLS);
  assert.equal(sent[0][0].fast, true);
});

test("fetchPoolsViaBackground rejects on a failed reply, no reply, and a gone extension", async () => {
  await assert.rejects(withRuntime(async () => ({ success: false, error: "Rate limited" })).fetchPoolsViaBackground(MINT), /Rate limited/);
  await assert.rejects(withRuntime(async () => undefined).fetchPoolsViaBackground(MINT), /No response/);
  await assert.rejects(withRuntime(() => { throw new Error("Extension context invalidated."); }).fetchPoolsViaBackground(MINT), /context invalidated/);
});

test("ask rejects after timeoutMs when the background never answers", async () => {
  const A = withRuntime(() => new Promise(() => {}));
  await assert.rejects(A.ask({ type: A.MSG.PING }, { timeoutMs: 20 }), /timed out/);
});

test("tell swallows a missing background instead of leaving an unhandled rejection", async () => {
  const A = withRuntime(async () => { throw new Error("Could not establish connection. Receiving end does not exist."); });
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  A.tell({ type: A.MSG.CHECK_NOW });
  A.tell({ type: A.MSG.PING });
  await new Promise((r) => setTimeout(r, 10));
  process.off("unhandledRejection", onUnhandled);
  assert.deepEqual(unhandled, []);
});

test("quote token sets: every USD stablecoin is trusted; EURC and liquid-staked SOL are trusted but not $1", () => {
  const PYUSD = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
  const USDG = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH";
  const USDS = "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA";
  const EURC = "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr";
  const MSOL = "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So";
  assert.equal(M.TRUSTED_QUOTE_MINTS.size, 11);
  assert.equal(M.TRUSTED_QUOTE_MINTS.has("11111111111111111111111111111111"), false, "the System Program is not a token");
  assert.deepEqual([...M.SOL_MINTS_LOWER], [SOL.toLowerCase()]);
  for (const m of M.STABLE_USD_MINTS_LOWER) assert.ok(M.TRUSTED_QUOTE_MINTS_LOWER.has(m), m);
  for (const m of M.SOL_MINTS_LOWER) assert.ok(M.TRUSTED_QUOTE_MINTS_LOWER.has(m), m);
  for (const m of [USDC, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", PYUSD, USDG, USDS]) {
    assert.ok(M.STABLE_USD_MINTS_LOWER.has(m.toLowerCase()), m);
  }
  for (const m of [EURC, MSOL, SOL]) assert.equal(M.STABLE_USD_MINTS_LOWER.has(m.toLowerCase()), false, m);
  assert.ok(M.SOL_MINTS_LOWER.has(SOL.toLowerCase()));
});

test("a pool quoted in PYUSD / USDG / USDS gets the $1 fallback (EURC doesn't)", () => {
  const quoted = (quote) => ({ baseToken: { address: MINT }, quoteToken: { address: quote }, priceNative: "0.02" });
  for (const stable of ["2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"]) {
    assert.equal(M.tokenUsdPrice(quoted(stable), MINT), 0.02, `DexScreener pair without priceUsd, ${stable}`);
    // Meteora pool whose quote token came without a USD price
    const pool = { current_price: "0.02", token_x: { address: MINT }, token_y: { address: stable } };
    assert.equal(bg.meteoraPoolUsdPrice(pool, MINT).poolUsdPrice, 0.02, `Meteora pool, ${stable}`);
  }
  const EURC = "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr";
  assert.equal(M.tokenUsdPrice(quoted(EURC), MINT), null, "EURC is not a dollar");
  assert.equal(bg.meteoraPoolUsdPrice({ current_price: "0.02", token_x: { address: MINT }, token_y: { address: EURC } }, MINT).poolUsdPrice, null);
});

test("URL parsing regressions: Birdeye non-Solana chain paths, lowercased ignored DexScreener addresses, spoofed hosts and invalid URLs", () => {
  // Birdeye non-Solana chain path (e.g. /tron/token/<base58>) must not match as Solana
  assert.deepEqual([...M.extractAddressesFromURL(`https://birdeye.so/tron/token/${MINT}`)], []);
  assert.deepEqual([...M.extractAddressesFromURL(`https://birdeye.so/solana/token/${MINT}`)], [MINT]);
  assert.deepEqual([...M.extractAddressesFromURL(`https://birdeye.so/token/${MINT}?chain=solana`)], [MINT]);

  // Lowercased ignored addresses on DexScreener (e.g. WSOL or Token Program) must be rejected
  assert.deepEqual([...M.extractAddressesFromURL(`https://dexscreener.com/solana/${SOL.toLowerCase()}`)], []);
  assert.deepEqual([...M.extractAddressesFromURL("https://dexscreener.com/solana/tokenkegqfezyinwajbnbgkpfxcwubvf9ss623vq5da")], []);

  // Malformed URL strings never throw in any URL helper
  assert.deepEqual([...M.extractAddressesFromURL("not a valid url :::")], []);
  assert.equal(M.detectAddressKindFromURL(MINT, "not a valid url :::"), "unknown");
  assert.equal(M.detectOtherChain("not a valid url :::"), null);
  assert.equal(M.extractWalletFromURL("not a valid url :::"), null);

  // Spoofed lookalike hostnames must not trigger site-specific rules
  assert.equal(M.detectOtherChain("https://notdexscreener.com/bsc/0x1234"), null);
  assert.equal(M.extractWalletFromURL(`https://gmgn.ai.evil.com/sol/address/${MINT}`), null);

  // Base58 strings of valid length that do NOT decode to 32 bytes are rejected by isValidSolanaAddress
  assert.equal(M.isValidSolanaAddress("1".repeat(33)), false);
  assert.equal(M.isValidSolanaAddress("z".repeat(44)), false);

  // 88-char Solana tx signatures whose first 44 chars happen to be a valid mint must NOT prefix-match
  const sig = `${MINT}${MINT}`;
  for (const url of [
    `https://dexscreener.com/solana/${sig}`,
    `https://axiom.trade/token/${sig}`,
    `https://neo.bullx.io/terminal/${sig}`,
    `https://photon-sol.tinyastro.io/en/lp/${sig}`,
    `https://solscan.io/token/${sig}`,
    `https://www.defined.fi/sol/${sig}`,
    `https://raydium.io/tx/${sig}`,
  ]) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], [], `tx signature must not prefix-match: ${url}`);
  }
});

test("base-fee filter matches rounded fee tiers consistently with chip grid", () => {
  const prevPools = M.state.cachedAllPools;
  const prevFilter = M.state.filterState;
  try {
    M.state.cachedAllPools = [
      { type: "DLMM", feeTierPct: 0.25000001, volume24h: 1000, tvl: 5000, isTrustedQuote: true },
      { type: "DLMM", feeTierPct: 1, volume24h: 1000, tvl: 5000, isTrustedQuote: true },
    ];
    M.state.filterState = { ...M.defaultFilterState, baseFees: ["0.25"], onlyTrustedQuotes: true };
    const filtered = M.getFilteredAndSortedPools();
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].feeTierPct, 0.25000001);
  } finally {
    M.state.cachedAllPools = prevPools;
    M.state.filterState = prevFilter;
  }
});

test("normalizePoolsPayload forwards solPrice so SOL-only pools without priceUsd still get a USD price", () => {
  const res = M.normalizePoolsPayload({
    tokenMint: MINT,
    benchmarkPrice: 0.2,
    solPrice: 200,
    allPairs: [{
      chainId: "solana",
      dexId: "meteora",
      labels: ["DLMM"],
      pairAddress: "SolOnlyPool11111111111111111111111111111111",
      baseToken: { address: MINT, symbol: "TKN" },
      quoteToken: { address: SOL, symbol: "SOL" },
      priceUsd: null,
      priceNative: "0.001",
      volume: { h24: 1000 },
      liquidity: { usd: 5000 },
    }],
  });
  assert.equal(res.pools.length, 1);
  assert.ok(Math.abs(res.pools[0].price - 0.2) < 1e-9);
  assert.equal(res.pools[0].priceWarning, "none");
});

test("solUsdPriceFromPairs handles SOL-as-base pairs and picks the deepest-liquidity SOL price", () => {
  const thinQuote = { baseToken: { address: MINT }, quoteToken: { address: SOL }, priceUsd: "0.01", priceNative: "0.0001", liquidity: { usd: 500 } }; // $100
  const deepBase = { baseToken: { address: SOL }, quoteToken: { address: USDC }, priceUsd: "180.5", liquidity: { usd: 500_000 } };
  assert.equal(M.solUsdPriceFromPairs([thinQuote, deepBase]), 180.5);
  assert.equal(M.solUsdPriceFromPairs([deepBase]), 180.5);
});
