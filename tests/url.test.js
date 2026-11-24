// Unit tests for unified multichain URL extraction (Solana + 5 Delta EVM chains),
// overlapping site routing, wallet pages, detectPageTarget, and chain allowlist.
import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, fakeStorage } from "./load.js";

const M = loadMetAgent([
  "src/shared/solana.js",
  "src/shared/evm.js",
  "src/shared/chains.js",
  "src/shared/pools.js",
  "src/shared/store.js",
  "src/config.js",
  "src/state.js",
  "src/widget/chains-store.js",
  "src/url.js",
]);

const SOL_MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL_WALLET = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const TOK = "0x1234567890abcdef1234567890abcdef12345678";
const V4ID = "0x" + "cd".repeat(32);
const WETH_BASE = "0x4200000000000000000000000000000000000006";

const plain = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

test("extractTokenFromURL recognizes all 10 verified multichain terminals across all 6 supported chains", () => {
  const cases = [
    [`https://dexscreener.com/solana/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://dexscreener.com/robinhood/${TOK}`, TOK, "robinhood"],
    [`https://dexscreener.com/base/${V4ID}`, V4ID, "base"],
    [`https://dexscreener.com/bsc/${TOK}`, TOK, "bsc"],
    [`https://dexscreener.com/arc/${V4ID}`, V4ID, "arc"],
    [`https://dexscreener.com/elysium/${V4ID}`, V4ID, "elysium"],
    [`https://gmgn.ai/sol/token/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://gmgn.ai/base/token/abc123_${TOK}`, TOK, "base"],
    [`https://gmgn.ai/robinhood/token/${TOK}`, TOK, "robinhood"],
    [`https://gmgn.ai/bsc/token/${TOK}`, TOK, "bsc"],
    [`https://gmgn.ai/arc/token/${TOK}`, TOK, "arc"],
    [`https://gmgn.ai/elysium/token/${TOK}`, TOK, "elysium"],
    [`https://axiom.trade/t/${SOL_MINT}?chain=sol`, SOL_MINT, "solana"],
    [`https://axiom.trade/meme/${TOK}?chain=base`, TOK, "base"],
    [`https://axiom.trade/t/${TOK}?chain=robinhood`, TOK, "robinhood"],
    [`https://axiom.trade/t/${TOK}?chain=bnb`, TOK, "bsc"],
    [`https://axiom.trade/token/${TOK}`, TOK, null],
    [`https://fomo.family/tokens/solana/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://fomo.family/tokens/base/${TOK}`, TOK, "base"],
    [`https://fomo.family/tokens/robinhood/${TOK}`, TOK, "robinhood"],
    [`https://fomo.family/tokens/bsc/${TOK}`, TOK, "bsc"],
    [`https://pump.fun/coin/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://pump.fun/coin/${TOK}`, TOK, null],
    [`https://pump.fun/base/coin/${TOK}`, TOK, "base"],
    [`https://pump.fun/bsc/coin/${TOK}`, TOK, "bsc"],
    [`https://www.defined.fi/sol/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://www.defined.fi/base/${TOK}`, TOK, "base"],
    [`https://www.defined.fi/robinhood/${TOK}`, TOK, "robinhood"],
    [`https://www.defined.fi/bsc/${TOK}`, TOK, "bsc"],
    [`https://birdeye.so/token/${SOL_MINT}?chain=solana`, SOL_MINT, "solana"],
    [`https://birdeye.so/token/${TOK}?chain=base`, TOK, "base"],
    [`https://birdeye.so/token/${TOK}?chain=bsc`, TOK, "bsc"],
    [`https://birdeyeterminal.com/robinhood/token/${TOK}`, TOK, "robinhood"],
    [`https://www.dextools.io/app/en/solana/pair-explorer/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://www.dextools.io/app/en/base/pair-explorer/${TOK}`, TOK, "base"],
    [`https://www.dextools.io/app/en/bnb/pair-explorer/${TOK}`, TOK, "bsc"],
    [`https://www.dextools.io/app/robinhood/pair-explorer/${TOK}`, TOK, "robinhood"],
    [`https://neo.bullx.io/terminal?chainId=1399811149&address=${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://neo.bullx.io/terminal?chainId=8453&address=${TOK}`, TOK, "base"],
    [`https://neo.bullx.io/terminal?chainId=56&address=${TOK}`, TOK, "bsc"],
    [`https://bullx.io/terminal?chainId=4663&address=${TOK}`, TOK, "robinhood"],
    [`https://bullx.io/terminal?chainId=5042&address=${TOK}`, TOK, "arc"],
    [`https://bullx.io/terminal?chainId=99901&address=${TOK}`, TOK, "elysium"],
    [`https://photon-sol.tinyastro.io/en/lp/${SOL_MINT}`, SOL_MINT, "solana"],
    [`https://photon-base.tinyastro.io/en/lp/${TOK}`, TOK, "base"],
    [`https://photon-bnb.tinyastro.io/en/lp/${TOK}`, TOK, "bsc"],
    [`https://photon.trade/base/token/${TOK}`, TOK, "base"],
    [`https://photon.trade/bsc/token/${TOK}`, TOK, "bsc"],
  ];

  for (const [href, expectedAddr, expectedChain] of cases) {
    const hit = M.extractTokenFromURL(href);
    assert.ok(hit, `Expected match for ${href}`);
    assert.equal(hit.address, expectedAddr, href);
    assert.equal(hit.chain, expectedChain, href);
  }
});

test("extractTokenFromURL recognizes EVM-native explorers, GeckoTerminal, and Uniswap", () => {
  assert.deepEqual(plain(M.extractTokenFromURL(`https://robinhoodchain.blockscout.com/token/${TOK}`)), { address: TOK, chain: "robinhood", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://basescan.org/token/${TOK}`)), { address: TOK, chain: "base", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://base.blockscout.com/token/${TOK}`)), { address: TOK, chain: "base", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://bscscan.com/token/${TOK}`)), { address: TOK, chain: "bsc", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://explorer.arc.io/token/${TOK}`)), { address: TOK, chain: "arc", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://elysium.kinetiq.xyz/token/${TOK}`)), { address: TOK, chain: "elysium", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://www.geckoterminal.com/robinhood-chain/pools/${TOK}`)), { address: TOK, chain: "robinhood", kind: "pair" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://www.geckoterminal.com/bsc/pools/${TOK}`)), { address: TOK, chain: "bsc", kind: "pair" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://www.geckoterminal.com/solana/tokens/${SOL_MINT}`)), { address: SOL_MINT, chain: "solana", kind: "mint" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://app.uniswap.org/explore/tokens/base/${TOK}`)), { address: TOK, chain: "base", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://app.uniswap.org/explore/tokens/bnb/${TOK}`)), { address: TOK, chain: "bsc", kind: "token" });
  assert.deepEqual(plain(M.extractTokenFromURL(`https://app.uniswap.org/swap?chain=base&inputCurrency=${WETH_BASE}&outputCurrency=${TOK}`)), { address: TOK, chain: "base", kind: "token" });
});

test("ignores unsupported chains, wallets, transactions, and sentinel zero/burn addresses", () => {
  const rejected = [
    `https://dexscreener.com/ethereum/${TOK}`,
    `https://dexscreener.com/arbitrum/${TOK}`,
    `https://gmgn.ai/eth/token/${TOK}`,
    `https://axiom.trade/meme/${TOK}?chain=sol`,
    `https://axiom.trade/meme/${SOL_MINT}?chain=base`,
    `https://neo.bullx.io/terminal?chainId=42161&address=${TOK}`,
    `https://basescan.org/address/${TOK}`,
    `https://bscscan.com/address/${TOK}`,
    `https://explorer.arc.io/address/${TOK}`,
    `https://elysium.kinetiq.xyz/tx/0x${"11".repeat(32)}`,
    `https://basescan.org/tx/0x${"11".repeat(32)}`,
    `https://robinhoodchain.blockscout.com/address/${TOK}`,
    `https://dexscreener.com/base/0x0000000000000000000000000000000000000000`,
    `https://dexscreener.com/base/0x000000000000000000000000000000000000dEaD`,
  ];
  for (const href of rejected) {
    assert.equal(M.extractTokenFromURL(href), null, `Should ignore ${href}`);
  }
  assert.equal(M.isValidTargetAddress(TOK), true);
  assert.equal(M.isValidTargetAddress("0x000000000000000000000000000000000000dEaD"), false);
});

test("detectOtherChain identifies unsupported chains and returns null for all 6 supported chains", () => {
  assert.equal(M.detectOtherChain(`https://dexscreener.com/arbitrum/${TOK}`), "arbitrum");
  assert.equal(M.detectOtherChain(`https://fomo.family/tokens/ethereum/${TOK}`), "ethereum");
  assert.equal(M.detectOtherChain(`https://dexscreener.com/solana/${SOL_MINT}`), null);
  assert.equal(M.detectOtherChain(`https://dexscreener.com/base/${TOK}`), null);
  assert.equal(M.detectOtherChain(`https://dexscreener.com/robinhood/${TOK}`), null);
  assert.equal(M.detectOtherChain(`https://dexscreener.com/bsc/${TOK}`), null);
  assert.equal(M.detectOtherChain(`https://dexscreener.com/arc/${TOK}`), null);
  assert.equal(M.detectOtherChain(`https://dexscreener.com/elysium/${TOK}`), null);
});

test("detectPageTarget classifies Solana + EVM wallets, tokens, unsupported chains, and allowlist", () => {
  assert.deepEqual(plain(M.detectPageTarget(`https://gmgn.ai/sol/address/${SOL_WALLET}`)), {
    type: "wallet", wallet: SOL_WALLET, chain: "solana", chainKind: "sol",
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://basescan.org/address/${TOK}`)), {
    type: "wallet", wallet: TOK, chain: "base", chainKind: "evm",
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://debank.com/profile/${TOK}`)), {
    type: "wallet", wallet: TOK, chain: "all", chainKind: "evm",
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://app.uniswap.org/portfolio/${TOK}?chain=bsc`)), {
    type: "wallet", wallet: TOK, chain: "bsc", chainKind: "evm",
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://dexscreener.com/base/${TOK}`)), {
    type: "token", address: TOK, chain: "base", kind: "unknown", chainKind: "evm",
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://dexscreener.com/arbitrum/${TOK}`)), {
    type: "unsupported", chain: "arbitrum", disabled: false,
  });
  assert.deepEqual(plain(M.detectPageTarget("https://example.com/")), { type: "none" });

  // Chain allowlist: disabled chain behaves like unsupported
  const baseOff = { solana: true, robinhood: true, base: false, bsc: true, arc: true, elysium: true };
  assert.deepEqual(plain(M.detectPageTarget(`https://dexscreener.com/base/${TOK}`, { enabledChains: baseOff })), {
    type: "unsupported", chain: "base", disabled: true,
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://basescan.org/address/${TOK}`, { enabledChains: baseOff })), {
    type: "unsupported", chain: "base", disabled: true,
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://dexscreener.com/solana/${SOL_MINT}`, { enabledChains: baseOff })), {
    type: "token", address: SOL_MINT, chain: "solana", kind: "unknown", chainKind: "sol",
  });

  // All EVM chains off: DeBank & chainless EVM token become unsupported
  const solOnly = { solana: true, robinhood: false, base: false, bsc: false, arc: false, elysium: false };
  assert.deepEqual(plain(M.detectPageTarget(`https://debank.com/profile/${TOK}`, { enabledChains: solOnly })), {
    type: "unsupported", chain: "evm", disabled: true,
  });
  assert.deepEqual(plain(M.detectPageTarget(`https://axiom.trade/token/${TOK}`, { enabledChains: solOnly })), {
    type: "unsupported", chain: "evm", disabled: true,
  });
});

test("enabledChainsStore loads defaults, persists toggles, and watches updates", async () => {
  const api = fakeStorage();
  const Ms = loadMetAgent(
    ["src/shared/chains.js", "src/shared/store.js", "src/state.js", "src/widget/chains-store.js"],
    { extApi: api }
  );
  const loaded = await Ms.loadEnabledChains();
  assert.equal(loaded.solana, true);
  assert.equal(loaded.base, true);
  await Ms.setChainEnabled("base", false);
  assert.equal(Ms.getEnabledChains().base, false);
  assert.equal(api.data.metagent_enabled_chains.base, false);
  await Ms.saveEnabledChains({ solana: false });
  assert.equal(Ms.getEnabledChains().solana, false);
  assert.equal(Ms.getEnabledChains().bsc, true);
  assert.equal(await Ms.requestEvmHostPermissions(), false);
  Ms.stopEnabledChainsWatch();
  assert.ok(Ms.enabledChainsStore);
});
