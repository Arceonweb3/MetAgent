import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, CORE } from "./load.js";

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

test("evaluateTokenRugRisk passes clean mature token as safe", () => {
  const res = M.evaluateTokenRugRisk({
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: 850,
    fdvUsd: 120000,
    poolAgeHours: 3.5,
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



test("real PYUSD / USDG mints are trusted quotes and their Paxos freeze authority is whitelisted", () => {
  const PYUSD = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
  const USDG = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH";
  assert.equal(M.TRUSTED_QUOTE_MINTS.has(PYUSD), true);
  assert.equal(M.TRUSTED_QUOTE_MINTS.has(USDG), true);

  const rug = M.evaluateTokenRugRisk({
    mint: "Fake111111111111111111111111111111111111111",
    mintMeta: { exists: true, freezeAuthority: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", transferFeePct: 0 },
  });
  assert.equal(rug.hardFlags.some((f) => f.code === "freeze_authority"), false);
  assert.equal(rug.infoFlags.some((f) => f.code === "freeze_whitelisted"), true);
});

test("xStocks (MSFTx) freeze authority held by Backed is whitelisted", () => {
  const rug = M.evaluateTokenRugRisk({
    mint: "XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX",
    mintMeta: { exists: true, freezeAuthority: "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs", transferFeePct: 0, isToken2022: true },
  });
  assert.equal(rug.hardFlags.some((f) => f.code === "freeze_authority"), false);
  assert.equal(rug.infoFlags.some((f) => f.code === "freeze_whitelisted"), true);
});

test("PreStocks (ANTHROPIC) freeze authority is whitelisted", () => {
  const rug = M.evaluateTokenRugRisk({
    mint: "Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw",
    mintMeta: { exists: true, freezeAuthority: "WV9PJN7XTmTLVwbutCLFxp8TyePee6Xq5mRq6Fti5Wc", transferFeePct: 1, isToken2022: true },
  });
  assert.equal(rug.hardFlags.some((f) => f.code === "freeze_authority"), false);
  assert.equal(rug.infoFlags.some((f) => f.code === "freeze_whitelisted"), true);
});

test("evaluateTokenRugRisk never says safe when the mint account wasn't read", () => {
  const market = { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", holders: 850, fdvUsd: 120000, poolAgeHours: 3.5 };

  const rpcDown = M.evaluateTokenRugRisk({ ...market, mintMeta: { exists: false, rpcFailed: true } });
  assert.equal(rpcDown.status, "unknown");
  assert.equal(rpcDown.metrics.rpcChecked, false);
  assert.deepEqual(Array.from(rpcDown.infoFlags, (f) => f.code), ["rpc_unavailable"]);

  const notRead = M.evaluateTokenRugRisk({ ...market, mintMeta: null });
  assert.equal(notRead.status, "unknown");
  assert.deepEqual(Array.from(notRead.infoFlags, (f) => f.code), ["onchain_unchecked"]);

  // Caution flags still list; the status says the hard checks didn't run
  const young = M.evaluateTokenRugRisk({ ...market, holders: 12, mintMeta: null });
  assert.equal(young.status, "unknown");
  assert.deepEqual(Array.from(young.cautionFlags, (f) => f.code), ["low_holders"]);

  // A hard flag found without the RPC (Meteora's freeze hint) is still danger
  const hinted = M.evaluateTokenRugRisk({ ...market, mintMeta: null, freezeAuthorityDisabledHint: false });
  assert.equal(hinted.status, "danger");
});

test("WSOL is not whitelisted as an institutional freeze-authority stablecoin mint", () => {
  const res = M.evaluateTokenRugRisk({
    mint: "So11111111111111111111111111111111111111112",
    mintMeta: { exists: true, freezeAuthority: "EvilFreeze111111111111111111111111111111111", mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: 500000,
    fdvUsd: 50_000_000_000,
    poolAgeHours: 10000,
    hasTrustedQuote: true,
  });
  assert.equal(res.status, "danger");
  assert.equal(res.hardFlags.some((f) => f.code === "freeze_authority"), true);
});

test("parseMintAccountRpc and evaluateTokenRugRisk handle Token-2022 older/newer transfer fees by epoch", () => {
  const mkMint = (olderBps, olderEpoch, newerBps, newerEpoch) => ({
    owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    data: {
      parsed: {
        type: "mint",
        info: {
          freezeAuthority: null,
          mintAuthority: null,
          extensions: [{
            extension: "transferFeeConfig",
            state: {
              olderTransferFee: { epoch: olderEpoch, transferFeeBasisPoints: olderBps },
              newerTransferFee: { epoch: newerEpoch, transferFeeBasisPoints: newerBps },
            },
          }],
        },
      },
    },
  });

  const market = { mint: "T22Mint111111111111111111111111111111111111", holders: 500, fdvUsd: 100000, poolAgeHours: 5 };

  // 1. Active 50% honeypot that immediately scheduled 0% for epoch 702 (current epoch 700): MUST flag danger
  const honeypotRpc = mkMint(5000, 700, 0, 702);
  assert.equal(M.needsTransferFeeEpoch(honeypotRpc), true);
  const activeTrapMeta = M.parseMintAccountRpc(honeypotRpc, 700);
  assert.equal(activeTrapMeta.transferFeeBps, 5000);
  assert.equal(activeTrapMeta.transferFeePct, 50);
  assert.equal(activeTrapMeta.pendingTransferFeeBps, 0);
  assert.equal(activeTrapMeta.pendingTransferFeePct, 0);
  assert.equal(activeTrapMeta.pendingTransferFeeEpoch, 702);
  const activeTrapRug = M.evaluateTokenRugRisk({ ...market, mintMeta: activeTrapMeta });
  assert.equal(activeTrapRug.status, "danger");
  assert.deepEqual(Array.from(activeTrapRug.hardFlags, (f) => f.code), ["transfer_fee_trap"]);
  assert.match(activeTrapRug.hardFlags[0].detail, /50\.0% now.*0\.0% at epoch 702/);

  // 2. Same mint once epoch 702 arrives: olderTransferFee is historical -> safe 0% (no false scare)
  const settledMeta = M.parseMintAccountRpc(honeypotRpc, 702);
  assert.equal(settledMeta.transferFeeBps, 0);
  assert.equal(settledMeta.transferFeePct, 0);
  assert.equal(settledMeta.pendingTransferFeePct, null);
  const settledRug = M.evaluateTokenRugRisk({ ...market, mintMeta: settledMeta });
  assert.equal(settledRug.status, "safe");
  assert.equal(settledRug.hardFlags.length, 0);

  // 3. Delayed rug: 0% active now, 50% scheduled at epoch 702 -> MUST flag danger
  const delayedRpc = mkMint(0, 700, 5000, 702);
  const delayedMeta = M.parseMintAccountRpc(delayedRpc, 701);
  assert.equal(delayedMeta.transferFeePct, 0);
  assert.equal(delayedMeta.pendingTransferFeePct, 50);
  assert.equal(delayedMeta.pendingTransferFeeEpoch, 702);
  const delayedRug = M.evaluateTokenRugRisk({ ...market, mintMeta: delayedMeta });
  assert.equal(delayedRug.status, "danger");
  assert.match(delayedRug.hardFlags[0].short, /50\.0% Token-2022 tax pending/);
  assert.match(delayedRug.hardFlags[0].detail, /0\.0% now, rising to 50\.0% at epoch 702/);

  // 4. Epoch unknown (e.g. getEpochInfo failed): fail-safe to Math.max(older, newer)
  const fallbackMeta = M.parseMintAccountRpc(honeypotRpc, null);
  assert.equal(fallbackMeta.transferFeeBps, 5000);
  assert.equal(fallbackMeta.pendingTransferFeePct, null);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: fallbackMeta }).status, "danger");

  // 5. Same fee in older & newer: no epoch lookup needed
  assert.equal(M.needsTransferFeeEpoch(mkMint(250, 700, 250, 702)), false);
});

test("evaluateTokenRugRisk ignores empty-string holders/fdv instead of coercing to 0", () => {
  const res = M.evaluateTokenRugRisk({
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: "",
    fdvUsd: "",
    poolAgeHours: 3.5,
  });
  assert.equal(res.status, "safe");
  assert.equal(res.metrics.holders, null);
  assert.equal(res.metrics.fdvUsd, null);
});

test("parseMintAccountRpc and evaluateTokenRugRisk hard-flag Token-2022 permanentDelegate, defaultAccountState frozen, and transferHook", () => {
  const mkT22 = (extensions, freezeAuthority = null) => ({
    owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    data: {
      parsed: {
        type: "mint",
        info: { decimals: 6, freezeAuthority, mintAuthority: null, extensions },
      },
    },
  });
  const market = { mint: "T22RiskMint11111111111111111111111111111111", holders: 500, fdvUsd: 100000, poolAgeHours: 5 };

  // 1. Unknown permanentDelegate -> hard flag
  const permDelMeta = M.parseMintAccountRpc(mkT22([
    { extension: "permanentDelegate", state: { delegate: "EvilDe1egate1111111111111111111111111111111" } },
  ]));
  assert.equal(permDelMeta.permanentDelegate, "EvilDe1egate1111111111111111111111111111111");
  const permDelRug = M.evaluateTokenRugRisk({ ...market, mintMeta: permDelMeta });
  assert.equal(permDelRug.status, "danger");
  assert.deepEqual(Array.from(permDelRug.hardFlags, (f) => f.code), ["permanent_delegate"]);

  // 2. Null permanentDelegate -> safe
  const nullDelMeta = M.parseMintAccountRpc(mkT22([
    { extension: "permanentDelegate", state: { delegate: null } },
  ]));
  assert.equal(nullDelMeta.permanentDelegate, null);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: nullDelMeta }).status, "safe");

  // 3. defaultAccountState: frozen (object form { accountState: "frozen" } and string form "frozen") -> hard flag
  const frozenObjMeta = M.parseMintAccountRpc(mkT22([
    { extension: "defaultAccountState", state: { accountState: "frozen" } },
  ]));
  assert.equal(frozenObjMeta.defaultAccountStateFrozen, true);
  const frozenObjRug = M.evaluateTokenRugRisk({ ...market, mintMeta: frozenObjMeta });
  assert.equal(frozenObjRug.status, "danger");
  assert.deepEqual(Array.from(frozenObjRug.hardFlags, (f) => f.code), ["default_account_frozen"]);

  const frozenStrMeta = M.parseMintAccountRpc(mkT22([
    { extension: "defaultAccountState", state: "frozen" },
  ]));
  assert.equal(frozenStrMeta.defaultAccountStateFrozen, true);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: frozenStrMeta }).status, "danger");

  // 4. defaultAccountState: initialized -> safe
  const initMeta = M.parseMintAccountRpc(mkT22([
    { extension: "defaultAccountState", state: { accountState: "initialized" } },
  ]));
  assert.equal(initMeta.defaultAccountStateFrozen, false);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: initMeta }).status, "safe");

  // 5. transferHook with non-null programId -> hard flag; programId: null -> safe
  const hookMeta = M.parseMintAccountRpc(mkT22([
    { extension: "transferHook", state: { authority: "Auth111111111111111111111111111111111111111", programId: "HookProg11111111111111111111111111111111111" } },
  ]));
  assert.equal(hookMeta.transferHookProgramId, "HookProg11111111111111111111111111111111111");
  const hookRug = M.evaluateTokenRugRisk({ ...market, mintMeta: hookMeta });
  assert.equal(hookRug.status, "danger");
  assert.deepEqual(Array.from(hookRug.hardFlags, (f) => f.code), ["transfer_hook"]);

  const inactiveHookMeta = M.parseMintAccountRpc(mkT22([
    { extension: "transferHook", state: { authority: "Auth111111111111111111111111111111111111111", programId: null } },
  ]));
  assert.equal(inactiveHookMeta.transferHookProgramId, null);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: inactiveHookMeta }).status, "safe");

  // 6. Regulated institutional mint (PYUSD-like: Paxos permanentDelegate + freezeAuthority + null transferHook) stays safe
  const pyusdMeta = M.parseMintAccountRpc(mkT22([
    { extension: "permanentDelegate", state: { delegate: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" } },
    { extension: "transferHook", state: { authority: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", programId: null } },
  ], "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk"));
  const pyusdRug = M.evaluateTokenRugRisk({
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    mintMeta: pyusdMeta,
    holders: 10000,
    fdvUsd: 100_000_000,
    poolAgeHours: 1000,
  });
  assert.equal(pyusdRug.status, "safe");
  assert.equal(pyusdRug.hardFlags.length, 0);
  assert.equal(pyusdRug.infoFlags.some((f) => f.code === "permanent_delegate_whitelisted"), true);

  // 7. Spoofed token with Paxos freezeAuthority but EVIL permanentDelegate MUST still be flagged danger
  const spoofMeta = M.parseMintAccountRpc(mkT22([
    { extension: "permanentDelegate", state: { delegate: "EvilDe1egate1111111111111111111111111111111" } },
  ], "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk"));
  const spoofRug = M.evaluateTokenRugRisk({ ...market, mintMeta: spoofMeta });
  assert.equal(spoofRug.status, "danger");
  assert.deepEqual(Array.from(spoofRug.hardFlags, (f) => f.code), ["permanent_delegate"]);
});

test("evaluateTokenRugRisk keeps pool blacklists pool-level and never escalates them to token danger", () => {
  const res = M.evaluateTokenRugRisk({
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false },
    holders: 850,
    fdvUsd: 120000,
    poolAgeHours: 3.5,
    isBlacklistedPool: true,
  });
  assert.equal(res.status, "safe");
  assert.equal(res.hardFlags.length, 0);
});

// ── CoinGecko token info (Beta) ──

const cleanMeta = { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false };
const cgInfo = (extra = {}) => ({
  holders: 3000, top10Pct: 26, devHoldingPct: 0, honeypot: null, gtScore: 69,
  mintAuthority: false, freezeAuthority: false, ...extra,
});
const matureToken = (coingeckoInfo, extra = {}) => M.evaluateTokenRugRisk({
  mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  mintMeta: cleanMeta, holders: 3000, holdersSource: "coingecko", fdvUsd: 500000, poolAgeHours: 48,
  coingeckoInfo, ...extra,
});
const codes = (flags) => Array.from(flags, (f) => f.code);

test("CoinGecko info on a typical memecoin adds no flags and fills the metrics", () => {
  const res = matureToken(cgInfo());
  assert.equal(res.status, "safe");
  assert.equal(res.infoFlags.length, 0);
  assert.equal(res.metrics.coingeckoChecked, true);
  assert.equal(res.metrics.holdersSource, "coingecko");
  assert.equal(res.metrics.top10Pct, 26);
  assert.equal(res.metrics.devHoldingPct, 0);
  assert.equal(res.metrics.gtScore, 69);
  assert.equal(res.metrics.honeypot, null);
});

test("CoinGecko's honeypot verdict is a hard flag; 'unknown' is not", () => {
  const yes = matureToken(cgInfo({ honeypot: true }));
  assert.equal(yes.status, "danger");
  assert.deepEqual(codes(yes.hardFlags), ["honeypot"]);
  assert.equal(matureToken(cgInfo({ honeypot: null })).status, "safe");
  assert.equal(matureToken(cgInfo({ honeypot: false })).status, "safe");
});

test("top 10 holding over 50% is a caution, unless the token has 1,000+ holders", () => {
  const concentrated = matureToken(cgInfo({ top10Pct: 72.66 }), { holders: 985 });
  assert.equal(concentrated.status, "caution");
  assert.deepEqual(codes(concentrated.cautionFlags), ["top10_concentration"]);
  assert.equal(concentrated.cautionFlags[0].short, "Top 10 hold 73%");
  assert.equal(matureToken(cgInfo({ top10Pct: 50 })).status, "safe", "exactly the threshold passes");
  // JUP-like: 65% in the top 10 (locked team supply), 825k holders
  assert.equal(matureToken(cgInfo({ top10Pct: 64.6 }), { holders: 825204 }).status, "safe");
  assert.equal(matureToken(cgInfo({ top10Pct: 64.6 }), { holders: 1000 }).status, "safe", "exemption starts at 1,000 holders");
  assert.equal(matureToken(cgInfo({ top10Pct: 64.6 }), { holders: 999 }).status, "caution");
  // Holders unknown: no exemption
  assert.equal(matureToken(cgInfo({ top10Pct: 64.6 }), { holders: null }).status, "caution");
});

test("a creator wallet holding over 40% is a caution, unless the token has 1,000+ holders", () => {
  const res = matureToken(cgInfo({ devHoldingPct: 45 }), { holders: 500 });
  assert.equal(res.status, "caution");
  assert.deepEqual(codes(res.cautionFlags), ["dev_holding"]);
  assert.equal(res.cautionFlags[0].short, "Dev holds 45%");
  assert.equal(matureToken(cgInfo({ devHoldingPct: 40 }), { holders: 500 }).status, "safe", "exactly the threshold passes");
  assert.equal(matureToken(cgInfo({ devHoldingPct: 45 }), { holders: 1000 }).status, "safe", "exemption starts at 1,000 holders");
  assert.equal(matureToken(cgInfo({ devHoldingPct: 45 }), { holders: null }).status, "caution", "holders unknown: no exemption");
});

test("the chain wins when CoinGecko's authorities disagree, with an info note", () => {
  // CoinGecko says freeze is set, the RPC read none: no hard flag
  const res = matureToken(cgInfo({ freezeAuthority: true, mintAuthority: true }));
  assert.equal(res.status, "safe");
  assert.equal(res.metrics.freezeActive, false);
  assert.deepEqual(codes(res.infoFlags), ["coingecko_authority_mismatch"]);
  assert.match(res.infoFlags[0].detail, /freeze and mint authority/);
  // Unknown CoinGecko values are no disagreement
  assert.equal(matureToken(cgInfo({ freezeAuthority: null, mintAuthority: null })).infoFlags.length, 0);
});

test("without an RPC result, CoinGecko's freeze authority fills in", () => {
  const noRpc = { mintMeta: { ...M.NO_MINT_ACCOUNT, rpcFailed: true } };
  const frozen = matureToken(cgInfo({ freezeAuthority: true }), noRpc);
  assert.equal(frozen.status, "danger");
  assert.deepEqual(codes(frozen.hardFlags), ["freeze_authority"]);
  const renounced = matureToken(cgInfo({ freezeAuthority: false }), noRpc);
  assert.equal(renounced.status, "unknown", "CoinGecko alone never makes a token Safe");
  assert.equal(renounced.metrics.freezeKnown, true);
  assert.equal(renounced.metrics.freezeActive, false);
});

test("without CoinGecko info the rug check is unchanged", () => {
  const res = matureToken(null, { holdersSource: "meteora" });
  assert.equal(res.status, "safe");
  assert.equal(res.metrics.coingeckoChecked, false);
  assert.equal(res.metrics.holdersSource, "meteora");
  assert.equal(res.metrics.top10Pct, null);
  assert.equal(res.metrics.gtScore, null);
});
