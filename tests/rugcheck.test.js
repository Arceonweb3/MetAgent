const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, CORE } = require("./load");

const M = loadMetAgent(CORE);

test("parseMintAccountRpc extracts freezeAuthority, mintAuthority and Token-2022 transferFeeBps", () => {
  const splClean = M.parseMintAccountRpc({
    owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    data: {
      parsed: {
        info: {
          decimals: 6,
          freezeAuthority: null,
          mintAuthority: null,
        },
      },
    },
  });
  assert.equal(splClean.exists, true);
  assert.equal(splClean.freezeAuthority, null);
  assert.equal(splClean.mintAuthority, null);
  assert.equal(splClean.isToken2022, false);
  assert.equal(splClean.transferFeePct, 0);

  const token2022Trap = M.parseMintAccountRpc({
    owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    data: {
      parsed: {
        info: {
          freezeAuthority: "4x9KFreezeAuthorityPubkey111111111111111111",
          mintAuthority: "9m2LMintAuthorityPubkey1111111111111111111",
          extensions: [
            {
              extension: "transferFeeConfig",
              state: {
                newerTransferFee: { transferFeeBasisPoints: 1250 },
                olderTransferFee: { transferFeeBasisPoints: 500 },
              },
            },
          ],
        },
      },
    },
  });
  assert.equal(token2022Trap.isToken2022, true);
  assert.equal(token2022Trap.transferFeeBps, 1250);
  assert.equal(token2022Trap.transferFeePct, 12.5);
  assert.equal(token2022Trap.freezeAuthority, "4x9KFreezeAuthorityPubkey111111111111111111");
});

test("computeCandleVolCv distinguishes robotic wash-trading from organic volume", () => {
  // Too few candles -> null
  assert.equal(M.computeCandleVolCv([{ volume: 100 }, { volume: 200 }]), null);

  // Near-uniform robotic volume -> CV ~ 0.04 (< 0.35 wash-trading signature)
  const washCandles = [100, 102, 98, 105, 96, 101, 99, 103].map((volume) => ({ volume }));
  const washCv = M.computeCandleVolCv(washCandles);
  assert.ok(washCv !== null && washCv < 0.35, `expected wash CV < 0.35, got ${washCv}`);

  // Organic bursty trading -> CV > 0.35
  const organicCandles = [220, 1450, 380, 95, 2900, 610, 410, 1820].map((volume) => ({ volume }));
  const organicCv = M.computeCandleVolCv(organicCandles);
  assert.ok(organicCv !== null && organicCv >= 0.35, `expected organic CV >= 0.35, got ${organicCv}`);
});

test("evaluateTokenRugRisk passes clean mature token as safe", () => {
  const res = M.evaluateTokenRugRisk({
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: 850,
    fdvUsd: 120000,
    poolAgeHours: 3.5,
    volCv5m: 0.92,
    hasTrustedQuote: true,
  });
  assert.equal(res.status, "safe");
  assert.equal(res.hardFlags.length, 0);
  assert.equal(res.cautionFlags.length, 0);
});

test("evaluateTokenRugRisk does NOT penalize active mintAuthority (LST / emission profile)", () => {
  const res = M.evaluateTokenRugRisk({
    mint: "oreoU2P8bN6jkk3jbaiVxYnG1dCXcYxwhwyK9jSybcp",
    mintMeta: {
      exists: true,
      freezeAuthority: null,
      mintAuthority: "MintAuth11111111111111111111111111111111111",
      transferFeePct: 0,
      isToken2022: false,
    },
    holders: 5000,
    fdvUsd: 25000000,
    poolAgeHours: 48,
    volCv5m: 0.74,
    hasTrustedQuote: true,
  });
  assert.equal(res.status, "safe");
  assert.equal(res.hardFlags.length, 0);
  assert.deepEqual(Array.from(res.infoFlags, (f) => f.code), ["mint_authority"]);
});

test("evaluateTokenRugRisk hard-flags unknown freezeAuthority but whitelists USDC and regulated issuers", () => {
  const evil = M.evaluateTokenRugRisk({
    mint: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    mintMeta: {
      exists: true,
      freezeAuthority: "EvilFreeze111111111111111111111111111111111",
      mintAuthority: null,
      transferFeePct: 0,
      isToken2022: false,
    },
    holders: 400,
    fdvUsd: 90000,
    poolAgeHours: 5,
    volCv5m: 0.8,
    hasTrustedQuote: true,
  });
  assert.equal(evil.status, "danger");
  assert.deepEqual(Array.from(evil.hardFlags, (f) => f.code), ["freeze_authority"]);

  const usdc = M.evaluateTokenRugRisk({
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    mintMeta: {
      exists: true,
      freezeAuthority: "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
      mintAuthority: "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG",
      transferFeePct: 0,
      isToken2022: false,
    },
    holders: 5000000,
    fdvUsd: 8000000000,
    poolAgeHours: 1000,
    volCv5m: 0.65,
    hasTrustedQuote: true,
  });
  assert.equal(usdc.status, "safe");

  const xStock = M.evaluateTokenRugRisk({
    mint: "XStockTokenMint1111111111111111111111111111",
    mintMeta: {
      exists: true,
      freezeAuthority: "2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a",
      mintAuthority: null,
      transferFeePct: 0,
      isToken2022: true,
    },
    holders: 350,
    fdvUsd: 500000,
    poolAgeHours: 72,
    volCv5m: 0.7,
    hasTrustedQuote: true,
  });
  assert.equal(xStock.status, "safe");
});

test("evaluateTokenRugRisk enforces > 7.5% Token-2022 transfer fee trap threshold", () => {
  const moderate = M.evaluateTokenRugRisk({
    mint: "ModTaxTokenMint1111111111111111111111111111",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 7.5, isToken2022: true },
    holders: 300,
    fdvUsd: 50000,
    poolAgeHours: 2.0,
    volCv5m: 0.6,
    hasTrustedQuote: true,
  });
  assert.equal(moderate.status, "safe");
  assert.deepEqual(Array.from(moderate.infoFlags, (f) => f.code), ["transfer_fee_moderate"]);

  const trap = M.evaluateTokenRugRisk({
    mint: "TrapTaxTokenMint111111111111111111111111111",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 8.0, isToken2022: true },
    holders: 300,
    fdvUsd: 50000,
    poolAgeHours: 2.0,
    volCv5m: 0.6,
    hasTrustedQuote: true,
  });
  assert.equal(trap.status, "danger");
  assert.deepEqual(Array.from(trap.hardFlags, (f) => f.code), ["transfer_fee_trap"]);
});

test("evaluateTokenRugRisk supports 24m accelerated age tier and cautions immature tokens", () => {
  // 30 minutes old (0.5h) with 250 holders and $35k FDV -> passes accelerated tier (>= 0.4h)
  const fastTrack = M.evaluateTokenRugRisk({
    mint: "FastTrackToken11111111111111111111111111111",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: 250,
    fdvUsd: 35000,
    poolAgeHours: 0.5,
    volCv5m: 0.9,
    hasTrustedQuote: true,
  });
  assert.equal(fastTrack.status, "safe");
  assert.equal(fastTrack.metrics.isAccelerated, true);

  // 30 minutes old (0.5h) with only 60 holders and $6k FDV -> caution on holders, fdv, and young_pool
  const immature = M.evaluateTokenRugRisk({
    mint: "ImmatureToken111111111111111111111111111111",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: 60,
    fdvUsd: 6000,
    poolAgeHours: 0.5,
    volCv5m: 0.9,
    hasTrustedQuote: true,
  });
  assert.equal(immature.status, "caution");
  assert.deepEqual(Array.from(immature.cautionFlags, (f) => f.code), ["low_holders", "low_fdv", "young_pool"]);
});

test("evaluateTokenRugRisk falls back to Meteora freezeAuthorityDisabledHint when RPC times out", () => {
  const fallbackDanger = M.evaluateTokenRugRisk({
    mint: "RpcTimeoutDanger111111111111111111111111111",
    mintMeta: { exists: false, rpcFailed: true },
    freezeAuthorityDisabledHint: false,
    holders: 500,
    fdvUsd: 80000,
    poolAgeHours: 3,
    volCv5m: 0.7,
    hasTrustedQuote: true,
  });
  assert.equal(fallbackDanger.status, "danger");
  assert.deepEqual(Array.from(fallbackDanger.hardFlags, (f) => f.code), ["freeze_authority"]);
  assert.deepEqual(Array.from(fallbackDanger.infoFlags, (f) => f.code), ["rpc_unavailable"]);
});

test("isRugGateBlocking enforces Option B pool-hiding gate until dismissed per mint", () => {
  const mintA = "DangerMintA11111111111111111111111111111111";
  const mintB = "DangerMintB11111111111111111111111111111111";

  M.state.currentTokenMint = mintA;
  M.state.cachedRugCheck = { status: "danger", hardFlags: [{ code: "freeze_authority" }] };
  M.state.rugGateDismissedMint = null;
  assert.equal(M.isRugGateBlocking(), true);

  // User clicks "Show Pools Anyway" on mintA
  M.state.rugGateDismissedMint = mintA;
  assert.equal(M.isRugGateBlocking(), false);

  // Navigating to mintB re-engages the protective gate automatically
  M.state.currentTokenMint = mintB;
  assert.equal(M.isRugGateBlocking(), true);

  // Caution tokens are never blocked behind Option B's gate
  M.state.cachedRugCheck = { status: "caution", hardFlags: [], cautionFlags: [{ code: "young_pool" }] };
  assert.equal(M.isRugGateBlocking(), false);
});

test("parseMintAccountRpc rejects non-mint Solana accounts (system wallets and token accounts)", () => {
  const wallet = M.parseMintAccountRpc({
    owner: "11111111111111111111111111111111",
    data: ["", "base64"],
  });
  assert.equal(wallet.exists, false);

  const tokenAccount = M.parseMintAccountRpc({
    owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    data: {
      parsed: {
        type: "account",
        info: { mint: "So11111111111111111111111111111111111111112" },
      },
    },
  });
  assert.equal(tokenAccount.exists, false);
});


