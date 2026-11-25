// Unit tests for EVM address/PoolId validation, BigInt math, pure-JS ABI codecs,
// unified chain registry (Solana + 5 EVM chains), and chain-aware pool helpers.
import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent } from "./load.js";

const M = loadMetAgent(["src/shared/evm.js", "src/shared/chains.js", "src/shared/pools.js"]);

const SAMPLE_ADDR = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const SAMPLE_POOL_ID = "0x" + "ab".repeat(32);
const SAMPLE_SOL = "So11111111111111111111111111111111111111112";

test("EVM address and Uniswap V4 PoolId validators", () => {
  assert.equal(M.isEvmAddress(SAMPLE_ADDR), true);
  assert.equal(M.isEvmAddress("0x0000000000000000000000000000000000000000"), false);
  assert.equal(M.isEvmAddress("0x0000000000000000000000000000000000000000", { allowZero: true }), true);
  assert.equal(M.isEvmAddress("0x1234"), false);
  assert.equal(M.isEvmAddress(SAMPLE_SOL), false);
  assert.equal(M.isEvmAddress(SAMPLE_POOL_ID), false);

  assert.equal(M.isV4PoolId(SAMPLE_POOL_ID), true);
  assert.equal(M.isV4PoolId(SAMPLE_ADDR), false);

  assert.equal(M.isPoolIdentifier(SAMPLE_ADDR), true);
  assert.equal(M.isPoolIdentifier(SAMPLE_POOL_ID), true);
  assert.equal(M.isPoolIdentifier("not-hex"), false);
  assert.equal(M.evm.normalizeAddr("  0xABCD  "), "0xabcd");
});

test("chain-aware isAddressLike rejects 0x addresses on Solana and accepts them on EVM", () => {
  assert.equal(M.isSolanaAddressLike(SAMPLE_SOL), true);
  assert.equal(M.isSolanaAddressLike(SAMPLE_ADDR), false, "0x EVM address must not match Solana");
  assert.equal(M.isAddressLike(SAMPLE_SOL, "solana"), true);
  assert.equal(M.isAddressLike(SAMPLE_ADDR, "solana"), false);
  assert.equal(M.isAddressLike(SAMPLE_ADDR, "base"), true);
  assert.equal(M.isAddressLike(SAMPLE_POOL_ID, "base"), true);
  assert.equal(M.isAddressLike(SAMPLE_SOL, "base"), false);
  assert.equal(M.isAddressLike(SAMPLE_ADDR), true);
  assert.equal(M.isAddressLike(SAMPLE_SOL), true);
  assert.equal(M.isAddressLike("bad"), false);

  assert.equal(M.isValidTokenAddr(SAMPLE_SOL, "solana"), true);
  assert.equal(M.isValidTokenAddr(SAMPLE_ADDR, "solana"), false);
  assert.equal(M.isValidTokenAddr(SAMPLE_ADDR, "base"), true);
  assert.equal(M.isValidTokenAddr(SAMPLE_POOL_ID, "base"), false);
});

test("BigInt rawToDecimal and percentOfRaw preserve 18-decimal precision", () => {
  assert.equal(M.rawToDecimal("1000000000000000000", 18), "1");
  assert.equal(M.rawToDecimal("123456789012345678", 18), "0.123456789012345678");
  assert.equal(M.rawToDecimal("5000000", 6), "5");
  assert.equal(M.rawToDecimal("0", 18), "0");

  assert.equal(M.percentOfRaw("1000000000000000000", "50"), "500000000000000000");
  assert.equal(M.percentOfRaw("1000000", "12.5"), "125000");
  assert.equal(M.percentOfRaw("1000000", "0"), "0");
  assert.equal(M.percentOfRaw("1000000", "100"), "1000000");
});

test("ERC-20, V3, and V4 ABI encoding and decoding", () => {
  const balData = M.encodeBalanceOf(SAMPLE_ADDR);
  assert.ok(balData.startsWith("0x70a08231"));
  assert.equal(balData.length, 2 + 8 + 64);

  const idxData = M.encodeTokenOfOwnerByIndex(SAMPLE_ADDR, 3);
  assert.ok(idxData.startsWith(M.SELECTORS.ERC721_TOKEN_OF_OWNER_BY_INDEX));
  assert.equal(M.encodeUint256Arg(M.SELECTORS.V3_POSITIONS, 42).length, 2 + 8 + 64);
  assert.ok(M.encodeGetPool(SAMPLE_ADDR, M.ZERO_ADDRESS, 3000).startsWith(M.SELECTORS.V3_FACTORY_GET_POOL));
  assert.ok(M.encodeV3Ticks(-60).startsWith(M.SELECTORS.V3_TICKS));
  assert.ok(M.encodeV4GetLiquidity(SAMPLE_POOL_ID).startsWith(M.SELECTORS.V4_GET_LIQUIDITY));
  assert.ok(M.encodeV4GetFeeGrowthInside(SAMPLE_POOL_ID, -60, 60).startsWith(M.SELECTORS.V4_GET_FEE_GROWTH_INSIDE));
  assert.ok(M.encodeV4GetPositionInfo(SAMPLE_POOL_ID, SAMPLE_ADDR, -60, 60, 1).startsWith(M.SELECTORS.V4_GET_POSITION_INFO));
  assert.equal(M.padTopicAddress(SAMPLE_ADDR).length, 66);
  assert.ok(M.PROXY_SLOTS.EIP1967_IMPL.startsWith("0x"));
  assert.ok(M.TOPICS.TRANSFER.startsWith("0x"));

  const slot0Data = M.encodeV4GetSlot0(SAMPLE_POOL_ID);
  assert.ok(slot0Data.startsWith("0xc815641c"));
  assert.equal(slot0Data.length, 2 + 8 + 64);

  const word = (n) => (BigInt(n) & ((1n << 256n) - 1n)).toString(16).padStart(64, "0");
  const fakeSlot0 = "0x" + word(1000000n) + word(0n) + word(0n) + word(3000n);
  const decoded = M.decodeV4Slot0(fakeSlot0);
  assert.equal(decoded.lpFeePpm, 3000);
  assert.equal(decoded.feeTierPct, 0.3);

  assert.equal(M.decodeInt24Word(word(-60n)), -60);
  assert.equal(M.decodeAddress("0x" + SAMPLE_ADDR.slice(2).padStart(64, "0")), SAMPLE_ADDR.toLowerCase());
  assert.deepEqual({ ...M.decodeTwoUint256("0x" + word(7) + word(9)) }, { a: 7n, b: 9n });

  const v3Slot = M.decodeV3Slot0("0x" + word(2n ** 96n) + word(-120n));
  assert.equal(v3Slot.tick, -120);
  assert.equal(M.priceFromSqrtPriceX96(2n ** 96n, 18, 18), 1);

  const v3Tick = M.decodeV3TickFeeGrowth("0x" + word(0) + word(0) + word(11) + word(22));
  assert.deepEqual({ ...v3Tick }, { feeGrowthOutside0X128: 11n, feeGrowthOutside1X128: 22n });

  const v3PosHex = "0x" + word(0) + word(0)
    + SAMPLE_ADDR.slice(2).padStart(64, "0")
    + "1".repeat(40).padStart(64, "0")
    + word(3000) + word(-60) + word(60) + word(500) + word(1) + word(2) + word(3) + word(4);
  const v3Pos = M.decodeV3Position(v3PosHex);
  assert.equal(v3Pos.fee, 3000);
  assert.equal(v3Pos.tickLower, -60);
  assert.equal(v3Pos.liquidity, 500n);

  const packed = ((60n & 0xffffffn) << 32n) | (((-60n) & 0xffffffn) << 8n);
  assert.deepEqual({ ...M.unpackV4PositionInfo(packed) }, { tickLower: -60, tickUpper: 60 });
  const v4PosHex = "0x"
    + M.ZERO_ADDRESS.slice(2).padStart(64, "0")
    + SAMPLE_ADDR.slice(2).padStart(64, "0")
    + word(3000) + word(60) + M.ZERO_ADDRESS.slice(2).padStart(64, "0") + word(packed);
  const v4Pos = M.decodeV4PoolAndPositionInfo(v4PosHex);
  assert.equal(v4Pos.tickLower, -60);
  assert.equal(v4Pos.tickUpper, 60);
  assert.equal(v4Pos.poolId, M.computeV4PoolId(M.ZERO_ADDRESS, SAMPLE_ADDR, 3000, 60).poolId);

  const v4State = M.decodeV4StatePositionInfo("0x" + word(100) + word(5) + word(6));
  assert.deepEqual({ ...v4State }, { liquidity: 100n, feeGrowthInside0LastX128: 5n, feeGrowthInside1LastX128: 6n });

  const logArr = M.decodeLogUint256Array("0x" + word(32) + word(2) + word(10) + word(20));
  assert.deepEqual(Array.from(logArr), ["10", "20"]);

  const amts = M.amountsForLiquidity("1000000000000000000", (2n ** 96n).toString(), -100, 100, 18, 18);
  assert.ok(amts.amount0 > 0 && amts.amount1 > 0);

  const strWord = "0x" + word(32) + word(4) + "55534443".padEnd(64, "0");
  assert.equal(M.decodeErc20String(strWord), "USDC");

  const bytes32Word = "0x" + "4d4b52".padEnd(64, "0");
  assert.equal(M.decodeErc20String(bytes32Word), "MKR");

  assert.equal(M.keccak256Bytes(new Uint8Array(0)), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(M.keccak256Hex("0x"), "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
});

test("Multicall3 aggregate3 round-trip encoding & decoding", () => {
  const encoded = M.encodeAggregate3([
    { target: SAMPLE_ADDR, allowFailure: true, callData: M.SELECTORS.V3_FEE },
    { target: SAMPLE_ADDR, allowFailure: true, callData: M.SELECTORS.V3_TICK_SPACING },
  ]);
  assert.ok(encoded.startsWith("0x82ad56cb"));

  const w = (n) => BigInt(n).toString(16).padStart(64, "0");
  const tuple1 = w(1) + w(64) + w(32) + w(3000);
  const tuple2 = w(1) + w(64) + w(32) + w(60);
  const retHex = "0x" + w(32) + w(2) + w(64) + w(192) + tuple1 + tuple2;
  const results = M.decodeAggregate3(retHex);
  assert.equal(results.length, 2);
  assert.equal(results[0].success, true);
  assert.equal(M.decodeUint256(results[0].returnData), 3000n);
  assert.equal(results[1].success, true);
  assert.equal(M.decodeUint256(results[1].returnData), 60n);
});

test("Unified chain registry covers Solana + all 5 Delta chains with clean URL builders", () => {
  assert.deepEqual(Array.from(M.SUPPORTED_CHAIN_SLUGS), ["solana", "robinhood", "base", "bsc", "arc", "elysium"]);
  assert.equal(M.SUPPORTED_CHAIN_SET.size, 6);
  assert.equal(M.EVM_CHAIN_SLUGS.length, 5);
  assert.equal(M.isSolanaChain("sol"), true);
  assert.equal(M.isEvmChain("solana"), false);
  assert.equal(M.isEvmChain("base"), true);
  assert.equal(M.isSupportedChain("solana"), true);
  assert.equal(M.isSupportedChain("ethereum"), false);
  assert.equal(M.EVM_HOST_PERMISSIONS.length, 10);
  assert.equal(M.DEFAULT_ENABLED_CHAINS.solana, true);
  assert.equal(M.DEFAULT_ENABLED_CHAINS.base, true);
  assert.equal(M.isChainEnabled("base", M.sanitizeEnabledChains({ base: false })), false);
  assert.equal(M.isChainEnabled("solana", M.sanitizeEnabledChains({ base: false })), true);
  // The regulated-asset whitelist is keyed by (chain, address): the same address on another
  // chain is a different contract and must not inherit the exemption.
  assert.equal(M.isInstitutionalToken("base", SAMPLE_ADDR), true);
  assert.equal(M.isInstitutionalToken("elysium", SAMPLE_ADDR), false);
  assert.equal(M.isInstitutionalToken(null, SAMPLE_ADDR), false);

  // Solana URLs: referral ONLY on Meteora DLMM
  assert.equal(
    M.poolUrlFor("solana", SAMPLE_SOL, "POOL1", "DLMM"),
    "https://app.meteora.ag/dlmm/POOL1?referral_code=9AY32DUVFD"
  );
  assert.equal(
    M.poolUrlFor("solana", SAMPLE_SOL, "POOL1", "DAMM v2"),
    "https://app.meteora.ag/dammv2/POOL1"
  );
  assert.equal(
    M.createPoolUrlFor("solana", SAMPLE_SOL, "DLMM"),
    `https://app.meteora.ag/create/dlmm/standard?metagent_mint=${SAMPLE_SOL}`
  );
  assert.equal(M.explorerTokenUrl("solana", SAMPLE_SOL), `https://solscan.io/token/${SAMPLE_SOL}`);
  assert.equal(M.explorerAddressUrl("solana", SAMPLE_SOL), `https://solscan.io/account/${SAMPLE_SOL}`);

  // Delta URLs: ZERO referral params on all 5 EVM chains
  assert.equal(
    M.deltaPoolUrl("robinhood", SAMPLE_ADDR, "0x1111111111111111111111111111111111111111", "Uniswap V3"),
    `https://deltaliquidity.app/pools/${SAMPLE_ADDR}?pool=0x1111111111111111111111111111111111111111`
  );
  assert.equal(
    M.poolUrlFor("base", SAMPLE_ADDR, SAMPLE_POOL_ID, "Uniswap V4"),
    `https://deltaliquidity.app/base/pools/${SAMPLE_ADDR}?v4pool=${SAMPLE_POOL_ID}`
  );
  assert.equal(
    M.deltaPoolUrl("bsc", SAMPLE_ADDR, SAMPLE_POOL_ID, "Uniswap V4"),
    `https://deltaliquidity.app/bnb/pools/${SAMPLE_ADDR}?v4pool=${SAMPLE_POOL_ID}`
  );
  assert.equal(
    M.deltaPoolUrl("arc", SAMPLE_ADDR, SAMPLE_POOL_ID, "Uniswap V4"),
    `https://deltaliquidity.app/arc/pools/${SAMPLE_ADDR}?v4pool=${SAMPLE_POOL_ID}`
  );
  assert.equal(
    M.deltaPoolUrl("elysium", SAMPLE_ADDR, SAMPLE_POOL_ID, "Uniswap V4"),
    `https://deltaliquidity.app/elysium/pools/${SAMPLE_ADDR}?v4pool=${SAMPLE_POOL_ID}`
  );
  assert.equal(
    M.createPoolUrlFor("base", SAMPLE_ADDR),
    `https://deltaliquidity.app/base/pools/${SAMPLE_ADDR}?create=1`
  );
  assert.equal(M.explorerTokenUrl("base", SAMPLE_ADDR), `https://basescan.org/token/${SAMPLE_ADDR}`);
  assert.equal(M.explorerAddressUrl("base", SAMPLE_ADDR), `https://basescan.org/address/${SAMPLE_ADDR}`);
  for (const slug of M.EVM_CHAIN_SLUGS) {
    assert.equal(M.poolUrlFor(slug, SAMPLE_ADDR, SAMPLE_POOL_ID, "Uniswap V4").includes("ref"), false);
    assert.equal(M.createPoolUrlFor(slug, SAMPLE_ADDR).includes("ref"), false);
  }
  assert.equal(M.METEORA_APP_ORIGIN, "https://app.meteora.ag");
  assert.equal(M.DELTA_APP_ORIGIN, "https://deltaliquidity.app");
  assert.equal(M.getChain("56")?.slug, "bsc");
  assert.equal(M.getChain("5042")?.slug, "arc");
  assert.equal(M.getChain("99901")?.slug, "elysium");
  assert.equal(M.getChain("arc")?.hasNativeQuote, false);
  assert.equal(M.getChain("elysium")?.nativeSymbol, "HYPE");
  assert.equal(M.CHAINS.solana.badge, "SOL");
  assert.equal(M.CHAINS.robinhood.badge, "RH");
});

test("classifyPoolType & isShownPool dispatch by venue and exclude DAMM v1 and Uniswap V2", () => {
  assert.equal(M.isUniswapDex("uniswap"), true);
  assert.equal(M.isUniswapDex("meteora"), false);
  assert.equal(M.isUniswapV2({ dexId: "uniswap", labels: ["v2"] }), true);
  assert.equal(M.isUniswapV2({ dexId: "uniswap", labels: ["v4"] }), false);
  assert.equal(M.isSupportedDeltaPair({ chainId: "base", dexId: "uniswap", labels: ["v4"] }), true);
  assert.equal(M.isSupportedDeltaPair({ chainId: "solana", dexId: "uniswap", labels: ["v4"] }), false);
  assert.equal(M.classifyPoolType({ chainId: "solana", dexId: "meteora", labels: ["DLMM"] }), "DLMM");
  assert.equal(M.classifyPoolType({ chainId: "solana", dexId: "meteora", labels: ["DYN2"] }), "DAMM v2");
  assert.equal(M.classifyPoolType({ chainId: "solana", dexId: "meteora", labels: ["DYN"] }), null);
  assert.equal(M.classifyPoolType({ chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: SAMPLE_POOL_ID }), "Uniswap V4");
  assert.equal(M.classifyPoolType({ chainId: "base", dexId: "uniswap", labels: ["v3"], pairAddress: SAMPLE_ADDR }), "Uniswap V3");
  assert.equal(M.classifyPoolType({ chainId: "base", dexId: "uniswap", labels: ["v2"], pairAddress: SAMPLE_ADDR }), null);
  assert.equal(M.isShownPool({ chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: SAMPLE_POOL_ID }), true);
  assert.equal(M.isShownPool({ chainId: "base", dexId: "uniswap", labels: ["v2"], pairAddress: SAMPLE_ADDR }), false);
  assert.equal(M.isShownPool({ chainId: "ethereum", dexId: "uniswap", labels: ["v4"], pairAddress: SAMPLE_POOL_ID }), false);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([], "delta")), ["v4", "v3"]);
  assert.deepEqual(Array.from(M.getMissingPoolTypes([{ type: "Uniswap V4" }], "delta")), ["v3"]);
  assert.equal(M.isSameTokenEntry({ mint: SAMPLE_SOL }, SAMPLE_SOL, "solana"), true);
  assert.equal(M.isSameTokenEntry({ mint: SAMPLE_SOL }, SAMPLE_SOL, "base"), false);
  assert.equal(M.isSameTokenEntry({ chain: "base", address: SAMPLE_ADDR }, SAMPLE_ADDR.toLowerCase(), "base"), true);
  assert.equal(M.isSameTokenEntry({ chain: "base", address: SAMPLE_ADDR }, SAMPLE_ADDR, "bsc"), false);
});

test("computeV4PoolId sorts currencies deterministically and matches decodeV4PoolAndPositionInfo", () => {
  const tokenA = "0x9999999999999999999999999999999999999999";
  const a = M.computeV4PoolId(tokenA, M.ZERO_ADDRESS, 10000, 200);
  const b = M.computeV4PoolId(M.ZERO_ADDRESS, tokenA, 10000, 200);
  assert.equal(a.currency0, M.ZERO_ADDRESS);
  assert.equal(a.currency1, tokenA.toLowerCase());
  assert.equal(a.poolId, b.poolId);
  assert.equal(M.isV4PoolId(a.poolId), true);
});

test("resolveV4TickSpacing cryptographically verifies hookless V4 tickSpacing (incl. wrapped-native alias) and returns null for hooked pools", () => {
  const token = "0x9999999999999999999999999999999999999999";
  const weth = "0x4200000000000000000000000000000000000006";
  const usdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
  const hook = "0x1111111111111111111111111111111111111111";

  // Standard ERC-20 / ERC-20 V4 pool
  const ercPool = M.computeV4PoolId(token, usdc, 3000, 60);
  assert.equal(M.resolveV4TickSpacing(ercPool.poolId, token, usdc, 3000), 60);
  assert.equal(M.resolveV4TickSpacing(ercPool.poolId, usdc, token, 3000), 60, "currency order doesn't matter");

  // Native ETH V4 pool (currency0 = ZERO_ADDRESS) reported by DexScreener as WETH
  const nativePool = M.computeV4PoolId(token, M.ZERO_ADDRESS, 10000, 200);
  assert.equal(M.resolveV4TickSpacing(nativePool.poolId, token, weth, 10000), null, "without native alias, doesn't guess");
  assert.equal(M.resolveV4TickSpacing(nativePool.poolId, token, weth, 10000, { nativeAliases: [weth] }), 200);
  assert.equal(M.resolveV4TickSpacing(nativePool.poolId, weth, token, 10000, { nativeAliases: [weth] }), 200);

  // Hooked V4 pool (hooks != ZERO_ADDRESS): returns null when unknown, resolves exact tickSpacing when hook is known
  const hookedPool = M.computeV4PoolId(token, usdc, 3000, 60, hook);
  assert.equal(M.resolveV4TickSpacing(hookedPool.poolId, token, usdc, 3000), null);
  assert.equal(M.resolveV4TickSpacing(hookedPool.poolId, token, usdc, 3000, { hooks: [hook] }), 60);

  // Known launchpad hook with dynamic-fee flag (0x800000) in PoolKey while slot0 reports 0 lpFee
  const dynamicHookedPool = M.computeV4PoolId(token, M.ZERO_ADDRESS, 0x800000, 200, hook);
  assert.equal(M.resolveV4TickSpacing(dynamicHookedPool.poolId, token, M.ZERO_ADDRESS, 0, { hooks: [hook] }), 200);

  // Real Robinhood Chain launchpad hook (TEXEL Pool #1: 0% LP fee, ts=200)
  const rhHook = M.CHAINS.robinhood.contracts.knownV4Hooks[0];
  assert.equal(
    M.resolveV4TickSpacing(
      "0x5e73f5892ef5cf4d553fe0cc9b109e884c3c2a52635bf6c4f1dceff9637fe932",
      "0x0DdCAb9ae04bDA0c87eCC1640636FA11e8e613E8",
      M.ZERO_ADDRESS,
      0,
      { hooks: [rhHook] }
    ),
    200
  );

  // Custom hookless V4 tick spacings (e.g. fee-proportional 150/495/600/2000, 1..200 sweep, and tens up to 1000)
  assert.equal(M.resolveV4TickSpacing(M.computeV4PoolId(token, usdc, 15000, 150).poolId, token, usdc, 15000), 150);
  assert.equal(M.resolveV4TickSpacing(M.computeV4PoolId(token, usdc, 49510, 495).poolId, token, usdc, 49510), 495);
  assert.equal(M.resolveV4TickSpacing(M.computeV4PoolId(token, usdc, 60001, 600).poolId, token, usdc, 60001), 600);
  assert.equal(M.resolveV4TickSpacing(M.computeV4PoolId(token, usdc, 10000, 173).poolId, token, usdc, 10000), 173);
  assert.equal(M.resolveV4TickSpacing(M.computeV4PoolId(token, usdc, 10000, 730).poolId, token, usdc, 10000), 730);
  assert.equal(M.resolveV4TickSpacing(M.computeV4PoolId(token, usdc, 200000, 2000).poolId, token, usdc, 200000), 2000);

  // Wrong fee or invalid PoolId returns null
  assert.equal(M.resolveV4TickSpacing(ercPool.poolId, token, usdc, 500), null);
  assert.equal(M.resolveV4TickSpacing(token, token, usdc, 3000), null);
});

test("computeV3FeeGrowthInside and unclaimedFeesFromGrowth handle wrap-around exact BigInt math", () => {
  const Q128 = 1n << 128n;
  const fgIn = M.computeV3FeeGrowthInside(0, -100, 100, 10n * Q128, 2n * Q128, 3n * Q128);
  assert.equal(fgIn, 5n * Q128);
  assert.equal(M.unclaimedFeesFromGrowth(500n, 5n * Q128, 3n * Q128), 1000n);
  const nearMax = (1n << 256n) - Q128;
  assert.equal(M.unclaimedFeesFromGrowth(500n, Q128, nearMax), 1000n);
});

test("analyzeEvmBytecode skips PUSH immediates & CBOR metadata and detects real opcodes/selectors", () => {
  const push32WithFF = "7f" + "ff".repeat(32);
  const cborWithFF = "a264697066735822" + "ff".repeat(34) + "002a";
  const clean = M.analyzeEvmBytecode("0x6080604052" + push32WithFF + "00" + cborWithFF);
  assert.equal(clean.hasCode, true);
  assert.equal(clean.selfdestruct, false);
  assert.equal(clean.isMinimalProxy, false);
  assert.equal(clean.isMintable, false);
  assert.equal(clean.isBlacklisted, false);

  const risky = M.analyzeEvmBytecode("0x638456cb5963f9f92be46369fe0e2d6340c10f19ff");
  assert.equal(risky.selfdestruct, true);
  assert.equal(risky.transferPausable, true);
  assert.equal(risky.isBlacklisted, true);
  assert.equal(risky.taxModifiable, true);
  assert.equal(risky.isMintable, true);

  const proxy = M.analyzeEvmBytecode("0x363d3d373d3d3d363d7311111111111111111111111111111111111111115af43d82803e903d91602b57fd5bf3");
  assert.equal(proxy.isMinimalProxy, true);
});

test("decodePositionClosedData and decodeFeesCollectedData decode LadderManager events", () => {
  const w = (n) => BigInt(n).toString(16).padStart(64, "0");
  const closed = M.decodePositionClosedData("0x" + w(2) + w(99) + w(1000) + w(2000));
  assert.deepEqual({ ...closed }, { version: "v4", tokenId: "99", amount0: 1000n, amount1: 2000n });

  const fees = M.decodeFeesCollectedData("0x" + w(1) + w(42) + w(500) + w(750) + w(10) + w(15));
  assert.deepEqual({ ...fees }, { version: "v3", tokenId: "42", userAmt0: 500n, userAmt1: 750n, fee0: 10n, fee1: 15n });
});

test("analyzeEvmBytecode finds the freeze paths an LP can get trapped by, and ignores plain burnFrom", () => {
  // Selectors appear in a dispatcher as PUSH4 (0x63) immediates.
  const push4 = (sel) => "63" + sel;
  const gated = M.analyzeEvmBytecode("0x" + [
    push4("16c38b3c"), // setPaused(bool)
    push4("f26c159f"), // freezeAccount(address)
    push4("c9567bf9"), // openTrading()
    push4("ec28438a"), // setMaxTxAmount(uint256)
    push4("f3bdc228"), // destroyBlackFunds(address)
    push4("3659cfe6"), // upgradeTo(address)
    push4("44337ea1"), // addToBlacklist(address)
    push4("a0712d68"), // mint(uint256)
  ].join(""));
  assert.equal(gated.transferPausable, true);
  assert.equal(gated.canFreezeAccounts, true);
  assert.equal(gated.tradingGated, true);
  assert.equal(gated.hasTransferLimits, true);
  assert.equal(gated.canSeizeFunds, true);
  assert.equal(gated.hasUpgradeFn, true);
  assert.equal(gated.isBlacklisted, true);
  assert.equal(gated.isMintable, true);

  // burnFrom(address,uint256) is standard ERC20Burnable and needs an allowance: not a risk flag.
  const burnable = M.analyzeEvmBytecode("0x" + push4("79cc6790"));
  assert.equal(burnable.canSeizeFunds, false);
  assert.equal(burnable.transferPausable, false);
});

test("analyzeEvmBytecode reads an EIP-1167 clone's hard-coded implementation, and mergeBytecodeAudit audits it", () => {
  const impl = "0x1111111111111111111111111111111111111111";
  const stub = M.analyzeEvmBytecode(
    "0x363d3d373d3d3d363d73" + impl.slice(2) + "5af43d82803e903d91602b57fd5bf3"
  );
  assert.equal(stub.isMinimalProxy, true);
  assert.equal(stub.minimalProxyImpl, impl);
  // The stub itself exposes no token logic — which is exactly why auditing it alone is misleading.
  assert.equal(stub.transferPausable, false);

  const implAudit = M.analyzeEvmBytecode("0x" + "638456cb59" + "6340c10f19");
  const merged = M.mergeBytecodeAudit(stub, implAudit);
  assert.equal(merged.transferPausable, true, "behaviour comes from the implementation");
  assert.equal(merged.isMintable, true);
  assert.equal(merged.isMinimalProxy, true, "shape stays the proxy's");
  assert.equal(merged.minimalProxyImpl, impl);
  // No implementation code: the shell's own audit stands rather than being blanked out.
  assert.equal(M.mergeBytecodeAudit(implAudit, null).transferPausable, true);
});

test("decodeV4InitializeLog recovers the PoolKey a V4 pool id was hashed from", () => {
  const w = (hex) => String(hex).replace(/^0x/, "").toLowerCase().padStart(64, "0");
  // The real Robinhood pool 0x2f509c6e… : ETH/0xaa5751ff…, fee 0, tickSpacing 200, launchpad hook.
  const poolId = "0x2f509c6e2675a1a7945902c64ba4aefaef32b2fbf34245f12078a1d0573db170";
  const token = "0xaa5751ff3fb61e613993b2eb4eab1fce017081fc";
  const hook = "0xe5e702641ea86f4ae6cc3cdaed2b886f976be044";
  const log = {
    topics: [M.TOPICS.V4_INITIALIZE, poolId, "0x" + w(M.ZERO_ADDRESS), "0x" + w(token)],
    data: "0x" + w("0") + w((200).toString(16)) + w(hook) + w("0") + w("0"),
  };
  const key = M.decodeV4InitializeLog(log);
  assert.equal(key.poolId, poolId);
  assert.equal(key.currency0, M.ZERO_ADDRESS);
  assert.equal(key.currency1, token);
  assert.equal(key.fee, 0);
  assert.equal(key.tickSpacing, 200);
  assert.equal(key.hooks, hook);
  assert.equal(key.dynamicFee, false);
  // The PoolKey must hash back to the pool id it came from.
  assert.equal(M.computeV4PoolId(key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks).poolId, poolId);

  // The 0x800000 dynamic-fee flag survives (slot0's lpFee would read 0 instead).
  const dyn = M.decodeV4InitializeLog({
    ...log,
    data: "0x" + w((0x800000).toString(16)) + w((10).toString(16)) + w(hook) + w("0") + w("0"),
  });
  assert.equal(dyn.dynamicFee, true);
  assert.equal(dyn.tickSpacing, 10);

  // Wrong topic, short data and a zero tick spacing are all refused rather than guessed at.
  assert.equal(M.decodeV4InitializeLog({ ...log, topics: [M.TOPICS.TRANSFER, poolId, "0x" + w(0), "0x" + w(token)] }), null);
  assert.equal(M.decodeV4InitializeLog({ ...log, data: "0x" + w("0") }), null);
  assert.equal(M.decodeV4InitializeLog({ ...log, data: "0x" + w("0") + w("0") + w(hook) }), null);
});

test("v4HookPermissions reads a hook's powers out of its address, including who can block a withdrawal", () => {
  // Robinhood's launchpad hook: beforeInitialize + afterSwap + afterSwapReturnsDelta.
  const feeTaker = M.v4HookPermissions("0xe5e702641ea86f4ae6cc3cdaed2b886f976be044");
  assert.equal(feeTaker.takesFees, true, "returns its own swap delta, so the pool fee is not the LP's");
  assert.equal(feeTaker.canBlockRemove, false);
  assert.deepEqual([...feeTaker.names], ["beforeInitialize", "afterSwap", "afterSwapReturnsDelta"]);

  // Robinhood's most-used hook also runs after liquidity is added and removed.
  const remover = M.v4HookPermissions("0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544");
  assert.equal(remover.canBlockRemove, true);
  assert.equal(remover.flags.afterRemoveLiquidity, true);
  assert.equal(M.hookTakesFees("0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544"), true);

  // A hookless pool has no permissions to report.
  assert.equal(M.v4HookPermissions(M.ZERO_ADDRESS), null);
  assert.equal(M.v4HookPermissions(null), null);
  assert.equal(M.hookTakesFees(M.ZERO_ADDRESS), false);
});
