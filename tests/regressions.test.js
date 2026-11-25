// Regression tests for filter, UI status, formatters, wallet view, listener teardown, and manifest checks
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadMetAgent, fakeStorage, CORE } from "./load.js";
import { verifyManifestAssets } from "../scripts/build.js";

test("tick-spacing filter keeps DexScreener Uniswap V4 pools when poolType is 'all'", () => {
  const M = loadMetAgent(CORE);
  M.state.currentChain = "base";
  M.state.cachedAllPools = [
    { address: "0xv4", chain: "base", venue: "delta", type: "Uniswap V4", tickSpacing: null, feeTierPct: 0.3, isTrustedQuote: true, volume24h: 100, tvl: 100, priceWarning: "none" },
    { address: "0xv3-60", chain: "base", venue: "delta", type: "Uniswap V3", tickSpacing: 60, feeTierPct: 0.3, isTrustedQuote: true, volume24h: 90, tvl: 100, priceWarning: "none" },
    { address: "0xv3-10", chain: "base", venue: "delta", type: "Uniswap V3", tickSpacing: 10, feeTierPct: 0.05, isTrustedQuote: true, volume24h: 80, tvl: 100, priceWarning: "none" },
  ];
  M.state.filterState = {
    poolType: "all",
    binSteps: ["all"],
    tickSpacings: ["60"],
    baseFees: ["all"],
    minVolume: 0,
    minFeeTvlRatio: 0,
    onlyTrustedQuotes: false,
    onlyWithTvl: false,
    hideGapped: false,
    sortBy: "volume",
    topN: 10,
  };
  const ids = M.getFilteredAndSortedPools().map((p) => p.address);
  assert.deepEqual(Array.from(ids), ["0xv4", "0xv3-60"]);
});

test("showLoading(false) makes #metagent-content visible even when it has no children yet", () => {
  const loading = { style: { display: "" } };
  const content = { style: { display: "" }, firstChild: null };
  const byId = { "metagent-loading": loading, "metagent-content": content };
  const fakeDoc = {
    documentElement: { appendChild() {} },
    getElementById: () => null,
    createElement: () => ({
      attachShadow: () => ({
        getElementById: (id) => byId[id] || null,
        querySelectorAll: () => [],
        appendChild() {},
      }),
      setAttribute() {},
      removeAttribute() {},
      style: { setProperty() {} },
    }),
  };
  const M = loadMetAgent(["src/state.js", "src/ui/shadow.js", "src/widget/status.js"], {
    globals: {
      document: fakeDoc,
      MutationObserver: class { observe() {} disconnect() {} },
    },
  });
  M.shadowHost();
  M.showLoading(true);
  assert.equal(content.style.display, "none");
  assert.equal(loading.style.display, "flex");

  // Still empty (firstChild === null): clearing loading must restore display so subsequent renders are visible
  M.showLoading(false);
  assert.equal(content.style.display, "flex");
  assert.equal(loading.style.display, "none");
});

test("formatMoneyValue preserves minus sign on tiny negative native amounts", () => {
  const M = loadMetAgent(["src/shared/chains.js", "src/formatters.js", "src/cards/wallet.js"]);
  const opts = { unit: "native", chainSlug: "base", chainNativePrices: { base: 1 } };
  assert.equal(M.formatMoneyValue(-0.00001, opts), "-<0.0001 ETH");
  assert.equal(M.formatMoneyValue(-0.00001, { ...opts, signed: true }), "-<0.0001 ETH");
  assert.equal(M.formatMoneyValue(0.00001, opts), "<0.0001 ETH");
  assert.equal(M.formatMoneyValue(0.00001, { ...opts, signed: true }), "+<0.0001 ETH");
});

test("formatFeeRate keeps '—' for zero 24h fee/TVL but renders '0.00%' when allowZero is set", () => {
  const M = loadMetAgent(["src/formatters.js"]);
  assert.equal(M.formatFeeRate(0), "—");
  assert.equal(M.formatFeeRate(0, { allowZero: true }), "0.00%");
  assert.equal(M.formatFeeRate(-0.1, { allowZero: true }), "—");
  assert.equal(M.formatFeeRate(0.3, { allowZero: true }), "0.30%");
});

test("channelStorage registers zero listeners on module load and removes listeners on stopChannelWatchers()", async () => {
  const store = fakeStorage();
  const extApi = { storage: store.storage };
  const M = loadMetAgent(["src/shared/chains.js", "src/shared/pools.js", "src/shared/store.js", "src/notifications/storage.js"], {
    extApi,
  });
  // No listener side effect at module evaluation
  assert.equal(store.storage.onChanged._listeners.length, 0);

  await M.getNotificationSettings();
  await M.getDiscordSettings();
  assert.equal(store.storage.onChanged._listeners.length, 2);

  M.stopChannelWatchers();
  assert.equal(store.storage.onChanged._listeners.length, 0);
});

test("verifyManifestAssets rejects invalid Chromium host_permissions schemes like wss://", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-manifest-"));
  try {
    fs.writeFileSync(path.join(tmp, "manifest.json"), JSON.stringify({
      host_permissions: ["https://discord.com/*", "wss://gateway.discord.gg/*"],
    }));
    assert.throws(() => verifyManifestAssets(tmp), /invalid Chromium host_permissions.*wss:\/\//i);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("poolCardHtml renders 0.00% Fees/TVL for verified 0%-fee Delta pools and '—' when fee tier or TVL is missing", () => {
  const M = loadMetAgent([
    "src/shared/chains.js", "src/shared/pools.js", "src/config.js",
    "src/ui/icons.js", "src/formatters.js", "src/state.js", "src/cards/pool-card.js",
  ]);
  const base = {
    venue: "delta",
    chain: "robinhood",
    type: "Uniswap V4",
    name: "TEXEL / ETH",
    address: "0x5e73f5892ef5cf4d553fe0cc9b109e884c3c2a52635bf6c4f1dceff9637fe932",
    poolUrl: "https://deltaliquidity.app/pools/0x0ddcab9ae04bda0c87ecc1640636fa11e8e613e8",
    volume24h: 387_545,
    tvl: 85_251,
    fee24h: 0,
    fee24hPct: 0,
    feeTierPct: 0,
    tickSpacing: 200,
    priceChange24h: 1.2,
    priceGapPct: 0,
    priceWarning: "none",
    awaitingDexListing: false,
  };
  const zeroFeeHtml = String(M.poolCardHtml(base, true));
  assert.match(zeroFeeHtml, /metagent-yield-color">0\.00%<\/span>/);
  assert.match(zeroFeeHtml, /metagent-tick-color">200<\/span>/);

  const unknownFeeHtml = String(M.poolCardHtml({ ...base, feeTierPct: null, fee24h: null, fee24hPct: null }, false));
  assert.match(unknownFeeHtml, /metagent-yield-color">—<\/span>/);

  const dustTvlHtml = String(M.poolCardHtml({ ...base, tvl: 0.5, fee24hPct: null }, false));
  assert.match(dustTvlHtml, /metagent-yield-color">—<\/span>/);
});
