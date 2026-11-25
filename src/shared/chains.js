/* ──────────────────────────────────────────────────────────────
   MetAgent — Unified Chain & Venue Registry
   Single source of truth for Solana (Meteora) and all 5 Delta
   Liquidity EVM chains: Robinhood Chain (4663), Base (8453),
   BNB Chain (56), Arc (5042), and Elysium (99901).
   Keep free of DOM and window-only code.
   ────────────────────────────────────────────────────────────── */

import { URL_PARAMS, DLMM_PROGRAM } from "./protocol.js";
import { isPublicKey } from "./solana.js";
import { ZERO_ADDRESS, isEvmAddress } from "./evm.js";

export const METEORA_APP_ORIGIN = "https://app.meteora.ag";
export const DELTA_APP_ORIGIN = "https://deltaliquidity.app";

// Solana mints named in code (Quick Fill quotes, ignore list, institutional freeze whitelist).
export const MINTS = Object.freeze({
  WSOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  USDS: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  EURC: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
});

// Meteora URLs: DLMM links carry the project's Meteora referral code (disclosed in README.md);
// DAMM v2 and create pages carry no referral code.
export function meteoraPoolUrl(type, poolAddr) {
  const addr = encodeURIComponent(poolAddr || "");
  if (type === "DLMM") return `${METEORA_APP_ORIGIN}/dlmm/${addr}?referral_code=9AY32DUVFD`;
  return `${METEORA_APP_ORIGIN}/dammv2/${addr}`;
}

export function meteoraCreatePoolUrl(type, mint) {
  const url = type === "DLMM"
    ? `${METEORA_APP_ORIGIN}/create/dlmm/standard`
    : `${METEORA_APP_ORIGIN}/create/dammv2/standard`;
  return mint ? `${url}?${URL_PARAMS.mint}=${encodeURIComponent(mint)}` : url;
}

// Delta Liquidity URLs: NEVER carry referral parameters (Delta has no referral system).
export function deltaPoolUrl(chainSlug, tokenAddr, poolAddr = "", poolType = "") {
  const chain = getChain(chainSlug);
  const prefix = chain?.venue === "delta" ? (chain.deltaPrefix || "") : "";
  const tok = encodeURIComponent(tokenAddr || "");
  const base = `${DELTA_APP_ORIGIN}${prefix}/pools/${tok}`;
  if (!poolAddr) return base;
  const pool = String(poolAddr).toLowerCase();
  if (poolType === "Uniswap V4" || /^0x[0-9a-f]{64}$/.test(pool)) {
    return `${base}?v4pool=${encodeURIComponent(pool)}`;
  }
  return `${base}?pool=${encodeURIComponent(pool)}`;
}

export function deltaCreatePoolUrl(chainSlug, tokenAddr) {
  const chain = getChain(chainSlug);
  const prefix = chain?.venue === "delta" ? (chain.deltaPrefix || "") : "";
  // Delta's pool list exists only at /pools: a chain-prefixed /base/pools (and every other
  // prefix) 302-redirects there and drops the chain, and ?chain= is ignored. Linking straight to
  // /pools skips a redirect that promised a chain filter the site doesn't offer.
  if (!tokenAddr) return `${DELTA_APP_ORIGIN}/pools`;
  return `${DELTA_APP_ORIGIN}${prefix}/pools/${encodeURIComponent(tokenAddr)}?create=1`;
}

export const CHAINS = Object.freeze({
  solana: Object.freeze({
    id: "solana",
    slug: "solana",
    dexScreenerId: "solana",
    label: "Solana",
    name: "Solana",
    badge: "SOL",
    shortName: "SOL",
    venue: "meteora",
    kind: "sol",
    addressKindCheck: isPublicKey,
    deltaPrefix: null,
    nativeSymbol: "SOL",
    wrappedSymbol: "WSOL",
    wrappedNative: MINTS.WSOL,
    nativeDecimals: 9,
    hasNativeQuote: true,
    usdQuoteSymbol: "USDC",
    maxBins: 69,
    rpcs: Object.freeze([
      "https://solana-rpc.publicnode.com",
      "https://api.mainnet-beta.solana.com",
    ]),
    explorer: "https://solscan.io",
    contracts: Object.freeze({
      dlmmProgram: DLMM_PROGRAM,
    }),
    logsConfig: null,
    trustedQuotes: Object.freeze([
      { address: MINTS.WSOL, symbol: "SOL", name: "Wrapped SOL", kind: "native", decimals: 9 },
      { address: MINTS.USDC, symbol: "USDC", name: "USDC (Circle)", kind: "usd", decimals: 6 },
      { address: MINTS.USDT, symbol: "USDT", name: "USDT (Tether)", kind: "usd", decimals: 6 },
      { address: MINTS.PYUSD, symbol: "PYUSD", name: "PYUSD (PayPal / Paxos)", kind: "usd", decimals: 6 },
      { address: MINTS.USDG, symbol: "USDG", name: "USDG (Global Dollar / Paxos)", kind: "usd", decimals: 6 },
      { address: MINTS.USDS, symbol: "USDS", name: "USDS (Sky)", kind: "usd", decimals: 6 },
      { address: MINTS.EURC, symbol: "EURC", name: "EURC (Circle Euro)", kind: "major", decimals: 6 },
      { address: "jupSoLaHXQiZZTSfEWMTRRfpnygnwq8DgCvDVmgrWhD", symbol: "JupSOL", name: "JupSOL", kind: "major", decimals: 9 },
      { address: "bSo13r4TkiE4KumL71LsHTPpL2EuBYLFx6h9HP3piy1", symbol: "bSOL", name: "bSOL", kind: "major", decimals: 9 },
      { address: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", symbol: "mSOL", name: "mSOL", kind: "major", decimals: 9 },
      { address: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", symbol: "INF", name: "INF", kind: "major", decimals: 9 },
    ]),
    poolUrl: (_tokenAddr, poolAddr, poolType) => meteoraPoolUrl(poolType, poolAddr),
    createPoolUrl: (tokenAddr, poolType = "DLMM") => meteoraCreatePoolUrl(poolType, tokenAddr),
  }),

  robinhood: Object.freeze({
    id: 4663,
    slug: "robinhood",
    dexScreenerId: "robinhood",
    label: "Robinhood",
    name: "Robinhood",
    badge: "RH",
    shortName: "RH",
    venue: "delta",
    kind: "evm",
    addressKindCheck: isEvmAddress,
    deltaPrefix: "", // root deltaliquidity.app/pools/<token>
    nativeSymbol: "ETH",
    wrappedSymbol: "WETH",
    wrappedNative: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
    nativeDecimals: 18,
    hasNativeQuote: true,
    usdQuoteSymbol: "USDG",
    maxBins: 100, // flexible on Robinhood Chain
    rpcs: Object.freeze([
      "https://rpc.mainnet.chain.robinhood.com",
    ]),
    explorer: "https://robinhoodchain.blockscout.com",
    contracts: Object.freeze({
      multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
      v3Factory: "0x1f7d7550B1b028f7571E69A784071F0205FD2EfA",
      v3Positions: "0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3",
      v4PoolManager: "0x8366a39CC670B4001A1121B8F6A443A643e40951",
      v4StateView: "0xF3334192D15450CdD385c8B70e03f9A6bD9E673b",
      v4Posm: "0x58daec3116aae6D93017bAAea7749052E8a04fA7",
      knownV4Hooks: Object.freeze([
        "0xe5e702641ea86f4ae6cc3cdaed2b886f976be044", // Robinhood Chain V4 launchpad hook
      ]),
      ladderManagers: Object.freeze([
        "0x83551a233f6d7b3cb4defbf55abfd887c6811ce4", // V9
        "0xbCb96b15dC2246D242c879316c86e25e846ad5FB", // V8
      ]),
    }),
    // Measured against rpc.mainnet.chain.robinhood.com: eth_getLogs accepts 10M-block spans but
    // rate-limits ("Too Many Requests") above 1 in-flight query, so chunks run strictly sequentially.
    // 10 × 9.9M covers the whole chain since the Delta launch block.
    logsConfig: Object.freeze({
      maxRange: 9_900_000, chunks: 10, fromBlock: 29_958_861,
      concurrency: 1, delayMs: 260, blockTimeSec: 0.17,
    }),
    trustedQuotes: Object.freeze([
      { address: ZERO_ADDRESS, symbol: "ETH", name: "Native ETH", kind: "native", decimals: 18 },
      { address: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73", symbol: "WETH", name: "Wrapped ETH", kind: "native", decimals: 18 },
      { address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", symbol: "USDG", name: "Global Dollar", kind: "usd", decimals: 6 },
    ]),
    poolUrl: (tokenAddr, poolAddr, poolType) => deltaPoolUrl("robinhood", tokenAddr, poolAddr, poolType),
    createPoolUrl: (tokenAddr) => deltaCreatePoolUrl("robinhood", tokenAddr),
  }),

  base: Object.freeze({
    id: 8453,
    slug: "base",
    dexScreenerId: "base",
    label: "Base",
    name: "Base",
    badge: "BASE",
    shortName: "BASE",
    venue: "delta",
    kind: "evm",
    addressKindCheck: isEvmAddress,
    deltaPrefix: "/base", // deltaliquidity.app/base/pools/<token>
    nativeSymbol: "ETH",
    wrappedSymbol: "WETH",
    wrappedNative: "0x4200000000000000000000000000000000000006",
    nativeDecimals: 18,
    hasNativeQuote: true,
    usdQuoteSymbol: "USDC",
    maxBins: 40, // Base ladders cap at 40 bins
    rpcs: Object.freeze([
      "https://base-rpc.publicnode.com",
      "https://mainnet.base.org",
    ]),
    explorer: "https://basescan.org",
    contracts: Object.freeze({
      multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
      v3Factory: "0x33128a8fC17869897dcE68Ed026d694621f6FDfD",
      v3Positions: "0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1",
      v4PoolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
      v4StateView: "0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71",
      v4Posm: "0x7C5f5A4bBd8fD63184577525326123B519429bDc",
      knownV4Hooks: Object.freeze([]),
      ladderManagers: Object.freeze([
        "0x17425c9E2e4F2Ef88736E9Df578C169153444dA4", // V9
        "0x40415bDB5FBe2EB13b60217920cB4B173C910199", // V9 V4 half
      ]),
    }),
    // Measured: base-rpc.publicnode.com caps eth_getLogs at 50,000 blocks and serves 36 queries at
    // 6 in flight without pushback. mainnet.base.org refuses eth_getLogs outright ("request limit
    // reached"), so it only ever acts as the null-fallback evmRpc already handles.
    logsConfig: Object.freeze({
      maxRange: 49_000, chunks: 12, fromBlock: 53_125_657,
      concurrency: 4, delayMs: 0, blockTimeSec: 0.20,
    }),
    trustedQuotes: Object.freeze([
      { address: ZERO_ADDRESS, symbol: "ETH", name: "Native ETH", kind: "native", decimals: 18 },
      { address: "0x4200000000000000000000000000000000000006", symbol: "WETH", name: "Wrapped ETH", kind: "native", decimals: 18 },
      { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", name: "USD Coin", kind: "usd", decimals: 6 },
      { address: "0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA", symbol: "USDbC", name: "USD Base Coin", kind: "usd", decimals: 6 },
      { address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", symbol: "DAI", name: "Dai Stablecoin", kind: "usd", decimals: 18 },
      { address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", symbol: "USDT", name: "Tether USD", kind: "usd", decimals: 6 },
      { address: "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42", symbol: "EURC", name: "Euro Coin", kind: "major", decimals: 6 },
      { address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", symbol: "cbBTC", name: "Coinbase Wrapped BTC", kind: "major", decimals: 8 },
      { address: "0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22", symbol: "cbETH", name: "Coinbase Wrapped Staked ETH", kind: "major", decimals: 18 },
    ]),
    poolUrl: (tokenAddr, poolAddr, poolType) => deltaPoolUrl("base", tokenAddr, poolAddr, poolType),
    createPoolUrl: (tokenAddr) => deltaCreatePoolUrl("base", tokenAddr),
  }),

  bsc: Object.freeze({
    id: 56,
    slug: "bsc",
    dexScreenerId: "bsc",
    label: "BNB Chain",
    name: "BNB Chain",
    badge: "BNB",
    shortName: "BNB",
    venue: "delta",
    kind: "evm",
    addressKindCheck: isEvmAddress,
    deltaPrefix: "/bnb", // deltaliquidity.app/bnb/pools/<token>
    nativeSymbol: "BNB",
    wrappedSymbol: "WBNB",
    wrappedNative: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
    nativeDecimals: 18,
    hasNativeQuote: true,
    usdQuoteSymbol: "USDT",
    maxBins: 40, // BNB Chain ladders cap at 40 bins
    rpcs: Object.freeze([
      "https://bsc-rpc.publicnode.com",
      "https://bsc-dataseed.bnbchain.org",
    ]),
    explorer: "https://bscscan.com",
    contracts: Object.freeze({
      multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
      v3Factory: "0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7",
      v3Positions: "0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613",
      v4PoolManager: "0x28e2Ea090877bF75740558f6BFB36A5ffeE9e9dF",
      v4StateView: "0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4",
      v4Posm: "0x7A4a5c919aE2541AeD11041A1AEeE68f1287f95b",
      knownV4Hooks: Object.freeze([]),
      ladderManagers: Object.freeze([
        "0x17425c9E2e4F2Ef88736E9Df578C169153444dA4", // V9
        "0xc774edbEaf3e190b8fE9B9EBC753b58408949430", // V9 V4 half
      ]),
    }),
    // Measured: bsc-rpc.publicnode.com hard-caps eth_getLogs at 10,000 blocks ("query exceeds max
    // block range 10000") and bsc-dataseed.bnbchain.org refuses every range, so the previous 45,000
    // window made EVERY log query on BNB Chain fail and lost all log-derived positions.
    logsConfig: Object.freeze({
      maxRange: 9_900, chunks: 16, fromBlock: 128_104_795,
      concurrency: 6, delayMs: 0, blockTimeSec: 0.45,
    }),
    trustedQuotes: Object.freeze([
      { address: ZERO_ADDRESS, symbol: "BNB", name: "Native BNB", kind: "native", decimals: 18 },
      { address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", symbol: "WBNB", name: "Wrapped BNB", kind: "native", decimals: 18 },
      { address: "0x55d398326f99059fF775485246999027B3197955", symbol: "USDT", name: "Tether USD", kind: "usd", decimals: 18 },
      { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", symbol: "USDC", name: "USD Coin", kind: "usd", decimals: 18 },
      { address: "0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409", symbol: "FDUSD", name: "First Digital USD", kind: "usd", decimals: 18 },
      { address: "0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d", symbol: "USD1", name: "World Liberty Financial USD", kind: "usd", decimals: 18 },
      { address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c", symbol: "BTCB", name: "BNB-Pegged BTC", kind: "major", decimals: 18 },
      { address: "0x2170Ed0880ac9A755fd29B2688956BD959F933F8", symbol: "ETH", name: "BNB-Pegged ETH", kind: "major", decimals: 18 },
    ]),
    poolUrl: (tokenAddr, poolAddr, poolType) => deltaPoolUrl("bsc", tokenAddr, poolAddr, poolType),
    createPoolUrl: (tokenAddr) => deltaCreatePoolUrl("bsc", tokenAddr),
  }),

  arc: Object.freeze({
    id: 5042,
    slug: "arc",
    dexScreenerId: "arc",
    label: "Arc",
    name: "Arc",
    badge: "ARC",
    shortName: "ARC",
    venue: "delta",
    kind: "evm",
    addressKindCheck: isEvmAddress,
    deltaPrefix: "/arc", // deltaliquidity.app/arc/pools/<token>
    nativeSymbol: "USDC",
    wrappedSymbol: "USDC",
    wrappedNative: null, // Arc gas & quote are USDC (no native ETH quote)
    nativeDecimals: 18,
    hasNativeQuote: false,
    usdQuoteSymbol: "USDC",
    maxBins: 40, // Arc ladders cap at 40 bins
    rpcs: Object.freeze([
      "https://rpc.mainnet.arc.io",
      "https://rpc.drpc.mainnet.arc.io",
      "https://rpc.blockdaemon.mainnet.arc.io",
    ]),
    explorer: "https://explorer.arc.io",
    contracts: Object.freeze({
      multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
      v3Factory: "0xf0db7b58379503491d857db50ac9ece64c653918",
      v3Positions: "0x39654a85a4c05127f5fd6ed22caec077a0fb1377",
      v4PoolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
      v4StateView: "0xf3334192d15450cdd385c8b70e03f9a6bd9e673b",
      v4Posm: "0x6049c9a0e26405c0985f9e3685c87d0ae917f82b",
      knownV4Hooks: Object.freeze([]),
      ladderManagers: Object.freeze([
        "0xc6f0e707574fce5da8b125edd9529dbaf985e62a", // V9
      ]),
    }),
    // Measured: rpc.blockdaemon.mainnet.arc.io accepts 100,000-block eth_getLogs spans (pruned
    // beyond ~600k blocks), rpc.mainnet.arc.io caps at 10,000 and rate-limits above 2 in flight,
    // and rpc.drpc.mainnet.arc.io refuses "ranges over 100 blocks" — so logs prefer blockdaemon.
    logsConfig: Object.freeze({
      maxRange: 99_000, chunks: 6, fromBlock: 21_172_704,
      concurrency: 3, delayMs: 150, blockTimeSec: 0.51,
      rpcs: Object.freeze([
        "https://rpc.blockdaemon.mainnet.arc.io",
        "https://rpc.mainnet.arc.io",
      ]),
    }),
    trustedQuotes: Object.freeze([
      { address: ZERO_ADDRESS, symbol: "USDC", name: "Native USDC", kind: "usd", decimals: 18 },
      { address: "0x3600000000000000000000000000000000000000", symbol: "USDC", name: "USD Coin", kind: "usd", decimals: 6 },
    ]),
    poolUrl: (tokenAddr, poolAddr, poolType) => deltaPoolUrl("arc", tokenAddr, poolAddr, poolType),
    createPoolUrl: (tokenAddr) => deltaCreatePoolUrl("arc", tokenAddr),
  }),

  elysium: Object.freeze({
    id: 99901,
    slug: "elysium",
    dexScreenerId: "elysium",
    label: "Elysium",
    name: "Elysium",
    badge: "ELY",
    shortName: "ELY",
    venue: "delta",
    kind: "evm",
    addressKindCheck: isEvmAddress,
    deltaPrefix: "/elysium", // deltaliquidity.app/elysium/pools/<token>
    nativeSymbol: "HYPE",
    wrappedSymbol: "WHYPE",
    wrappedNative: "0xba876237b0f021a6c6d852d6c26e107997cc5e81",
    nativeDecimals: 18,
    hasNativeQuote: true,
    usdQuoteSymbol: "USDC",
    maxBins: 40, // Elysium ladders cap at 40 bins
    rpcs: Object.freeze([
      "https://rpc.elysium.kinetiq.xyz",
    ]),
    explorer: "https://elysium.kinetiq.xyz",
    contracts: Object.freeze({
      multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
      v3Factory: "0x1707327F626496A7b5b3872e7E4d2879Df7d7a9f",
      v3Positions: "0xF025e0Fe9E331A0eF05c2ad3C4E9C64b625cda6f",
      v4PoolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1",
      v4StateView: "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe",
      v4Posm: "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518",
      knownV4Hooks: Object.freeze([]),
      ladderManagers: Object.freeze([
        "0xbCd49002eF5167086459a3046c37ffEC830283dE", // V9
        "0xb82F12DBc567596Ac144C1AE5B5cAbd8559840da", // V9 V4 half live
      ]),
    }),
    // Measured: rpc.elysium.kinetiq.xyz puts no block-range limit on eth_getLogs (50M spans answer
    // fine) but caps a single answer at 10,000 logs. 2 × 9.9M keeps covering the whole chain as it
    // grows past the point where one chunk would stop reaching `fromBlock`.
    logsConfig: Object.freeze({
      maxRange: 9_900_000, chunks: 2, fromBlock: 2_605_915,
      concurrency: 2, delayMs: 0, blockTimeSec: 0.23,
    }),
    trustedQuotes: Object.freeze([
      { address: ZERO_ADDRESS, symbol: "HYPE", name: "Native HYPE", kind: "native", decimals: 18 },
      { address: "0xba876237b0f021a6c6d852d6c26e107997cc5e81", symbol: "WHYPE", name: "Wrapped HYPE", kind: "native", decimals: 18 },
      { address: "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65", symbol: "USDC", name: "USD Coin", kind: "usd", decimals: 6 },
    ]),
    poolUrl: (tokenAddr, poolAddr, poolType) => deltaPoolUrl("elysium", tokenAddr, poolAddr, poolType),
    createPoolUrl: (tokenAddr) => deltaCreatePoolUrl("elysium", tokenAddr),
  }),
});

export const SUPPORTED_CHAIN_SLUGS = Object.freeze(Object.keys(CHAINS));
export const SUPPORTED_CHAIN_SET = new Set(SUPPORTED_CHAIN_SLUGS);
export const EVM_CHAIN_SLUGS = Object.freeze(SUPPORTED_CHAIN_SLUGS.filter((slug) => CHAINS[slug].kind === "evm"));

// Required EVM host permissions declared in src/manifest.json (GoPlus + 9 EVM RPC origins)
export const EVM_HOST_PERMISSIONS = Object.freeze([
  "https://api.gopluslabs.io/*",
  ...new Set(EVM_CHAIN_SLUGS.flatMap((slug) => CHAINS[slug].rpcs.map((rpc) => `${new URL(rpc).origin}/*`))),
]);

export const DEFAULT_ENABLED_CHAINS = Object.freeze(
  Object.fromEntries(SUPPORTED_CHAIN_SLUGS.map((slug) => [slug, true]))
);

/**
 * Normalizes `metagent_enabled_chains` storage value to a map of `{ [slug]: boolean }` with all 6
 * chains present (missing keys default to true).
 * @param {any} raw
 * @returns {Record<string, boolean>}
 */
export function sanitizeEnabledChains(raw) {
  /** @type {Record<string, boolean>} */
  const out = {};
  if (Array.isArray(raw)) {
    /** @type {Set<string>} */
    const allowed = new Set();
    for (const s of raw) {
      const slug = normalizeChainSlug(s);
      if (slug) allowed.add(slug);
    }
    for (const slug of SUPPORTED_CHAIN_SLUGS) out[slug] = allowed.has(slug);
    return out;
  }
  const obj = raw && typeof raw === "object" ? raw : {};
  for (const slug of SUPPORTED_CHAIN_SLUGS) {
    out[slug] = obj[slug] !== false;
  }
  return out;
}

export function isChainEnabled(chainInput, enabledMap) {
  const slug = normalizeChainSlug(chainInput);
  if (!slug) return false;
  if (!enabledMap || typeof enabledMap !== "object") return true;
  return enabledMap[slug] !== false;
}

// Normalized slug aliases from trading terminals (e.g. GeckoTerminal "robinhood-chain", BullX chainId "56")
const CHAIN_ALIASES = new Map([
  ["solana", "solana"],
  ["sol", "solana"],
  ["robinhood", "robinhood"],
  ["robinhood-chain", "robinhood"],
  ["robinhoodchain", "robinhood"],
  ["rh", "robinhood"],
  ["4663", "robinhood"],
  ["base", "base"],
  ["8453", "base"],
  ["bsc", "bsc"],
  ["bnb", "bsc"],
  ["bnbchain", "bsc"],
  ["bnb-chain", "bsc"],
  ["binance", "bsc"],
  ["56", "bsc"],
  ["arc", "arc"],
  ["arc-mainnet", "arc"],
  ["5042", "arc"],
  ["elysium", "elysium"],
  ["ely", "elysium"],
  ["99901", "elysium"],
]);

/** @returns {typeof CHAINS[keyof typeof CHAINS] | null} */
export function getChain(input) {
  if (!input && input !== 0) return null;
  const slug = CHAIN_ALIASES.get(String(input).trim().toLowerCase());
  return slug ? CHAINS[slug] : null;
}

export function normalizeChainSlug(input) {
  return getChain(input)?.slug ?? null;
}

export function isSupportedChain(input) {
  return getChain(input) !== null;
}

export function isEvmChain(input) {
  return getChain(input)?.kind === "evm";
}

export function isSolanaChain(input) {
  return getChain(input)?.kind === "sol";
}

// Per-chain fast lookup sets (lowercased addresses)
const quoteSets = new Map();
for (const chain of Object.values(CHAINS)) {
  const all = new Set();
  const native = new Set();
  const usd = new Set();
  for (const q of chain.trustedQuotes) {
    const low = q.address.toLowerCase();
    all.add(low);
    if (q.kind === "native") native.add(low);
    if (q.kind === "usd") usd.add(low);
  }
  quoteSets.set(chain.slug, { all, native, usd });
}

export function isTrustedQuoteAddress(chainSlug, address) {
  if (!address) return false;
  const low = String(address).toLowerCase();
  const slug = normalizeChainSlug(chainSlug);
  if (slug) return quoteSets.get(slug).all.has(low);
  for (const s of quoteSets.values()) if (s.all.has(low)) return true;
  return false;
}

export function isNativeQuoteAddress(chainSlug, address) {
  if (!address) return false;
  const low = String(address).toLowerCase();
  const slug = normalizeChainSlug(chainSlug);
  if (slug) return quoteSets.get(slug).native.has(low);
  for (const s of quoteSets.values()) if (s.native.has(low)) return true;
  return false;
}

export function isStableUsdAddress(chainSlug, address) {
  if (!address) return false;
  const low = String(address).toLowerCase();
  const slug = normalizeChainSlug(chainSlug);
  if (slug) return quoteSets.get(slug).usd.has(low);
  for (const s of quoteSets.values()) if (s.usd.has(low)) return true;
  return false;
}

// Institutional / regulated EVM tokens whose compliance pause/blacklist powers should not trigger rug danger
// Regulated / exchange-issued assets whose compliance controls (pause, blacklist, upgrade) are a
// feature of the issuer rather than a rug signal. Keyed by chain: the same address on a different
// chain is a different contract, so a whitelist entry must never carry over to another chain.
const INSTITUTIONAL_TOKENS_LOWER = new Set([
  "robinhood:0x0bd7d308f8e1639fab988df18a8011f41eacad73", // WETH (Robinhood)
  "robinhood:0x5fc5360d0400a0fd4f2af552add042d716f1d168", // USDG (Robinhood)
  "base:0x4200000000000000000000000000000000000006", // WETH (Base)
  "base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", // USDC (Base)
  "base:0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca", // USDbC (Base)
  "base:0x50c5725949a6f0c72e6c4a641f24049a917db0cb", // DAI (Base)
  "base:0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", // USDT (Base)
  "base:0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42", // EURC (Base)
  "base:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf", // cbBTC (Base)
  "base:0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22", // cbETH (Base)
  "bsc:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c", // WBNB (BNB Chain)
  "bsc:0x55d398326f99059ff775485246999027b3197955", // USDT (BNB Chain)
  "bsc:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d", // USDC (BNB Chain)
  "bsc:0xc5f0f7b66764f6ec8c8dff7ba683102295e16409", // FDUSD (BNB Chain)
  "bsc:0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d", // USD1 (BNB Chain)
  "bsc:0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c", // BTCB (BNB Chain)
  "bsc:0x2170ed0880ac9a755fd29b2688956bd959f933f8", // ETH (BNB Chain)
  "arc:0x3600000000000000000000000000000000000000", // USDC (Arc)
  "elysium:0xba876237b0f021a6c6d852d6c26e107997cc5e81", // WHYPE (Elysium)
  "elysium:0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65", // USDC (Elysium)
]);

/**
 * True when `(chain, address)` is a whitelisted regulated asset.
 * @param {string | null | undefined} chainSlug
 * @param {string | null | undefined} address
 */
export function isInstitutionalToken(chainSlug, address) {
  const slug = normalizeChainSlug(chainSlug);
  const addr = String(address || "").toLowerCase();
  return !!slug && !!addr && INSTITUTIONAL_TOKENS_LOWER.has(`${slug}:${addr}`);
}

export function poolUrlFor(chainSlug, tokenAddr, poolAddr = "", poolType = "") {
  const chain = getChain(chainSlug);
  if (!chain) return "";
  return chain.poolUrl(tokenAddr, poolAddr, poolType);
}

export function createPoolUrlFor(chainSlug, tokenAddr, poolType = "DLMM") {
  const chain = getChain(chainSlug);
  if (!chain) return "";
  return chain.createPoolUrl(tokenAddr, poolType);
}

export function explorerTokenUrl(chainSlug, addr) {
  const chain = getChain(chainSlug) || CHAINS.solana;
  return `${chain.explorer}/token/${encodeURIComponent(addr || "")}`;
}

export function explorerAddressUrl(chainSlug, addr) {
  const chain = getChain(chainSlug) || CHAINS.solana;
  const seg = chain.kind === "sol" ? "account" : "address";
  return `${chain.explorer}/${seg}/${encodeURIComponent(addr || "")}`;
}
