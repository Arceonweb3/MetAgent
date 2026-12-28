import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, CORE } from "./load.js";

const M = loadMetAgent(CORE);
const cleanMeta = { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false };
const market = { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", holders: 850, fdvUsd: 120000, poolAgeHours: 3.5, hasTrustedQuote: true };
const codes = (flags) => Array.from(flags, (f) => f.code);
const mkT22 = (extensions, freezeAuthority = null, olderEpoch, newerBps, newerEpoch) => ({
  owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  data: {
    parsed: {
      type: "mint",
      info: {
        decimals: 6, freezeAuthority, mintAuthority: null,
        extensions: extensions || [{ extension: "transferFeeConfig", state: { olderTransferFee: { epoch: olderEpoch, transferFeeBasisPoints: 5000 }, newerTransferFee: { epoch: newerEpoch, transferFeeBasisPoints: newerBps } } }],
      },
    },
  },
});

test("parseMintAccountRpc decodes SPL/Token-2022 mints and rejects non-mint accounts", () => {
  const spl = M.parseMintAccountRpc({ owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { type: "mint", info: { decimals: 6, freezeAuthority: null, mintAuthority: null } } } });
  assert.equal(spl.exists, true); assert.equal(spl.isToken2022, false); assert.equal(spl.transferFeePct, 0);

  const t22 = M.parseMintAccountRpc(mkT22([{ extension: "transferFeeConfig", state: { newerTransferFee: { transferFeeBasisPoints: 1250 }, olderTransferFee: { transferFeeBasisPoints: 500 } } }], "4x9KFreezeAuthorityPubkey111111111111111111"));
  assert.equal(t22.isToken2022, true); assert.equal(t22.transferFeeBps, 1250); assert.equal(t22.transferFeePct, 12.5);

  for (const nonMint of [
    { owner: "11111111111111111111111111111111", data: ["", "base64"] },
    { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { type: "account", info: { mint: "So11111111111111111111111111111111111111112" } } } },
    { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: {} } },
  ]) assert.equal(M.parseMintAccountRpc(nonMint).exists, false);
});

test("evaluateTokenRugRisk checks authorities, regulated whitelists, fees, maturity, and RPC failure fallbacks", () => {
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: cleanMeta }).status, "safe");
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: cleanMeta, holders: "", fdvUsd: "" }).metrics.holders, null);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: cleanMeta, isBlacklistedPool: true }).status, "safe");

  const lst = M.evaluateTokenRugRisk({ ...market, mintMeta: { ...cleanMeta, mintAuthority: "MintAuth11111111111111111111111111111111111" } });
  assert.equal(lst.status, "safe");
  assert.deepEqual(codes(lst.infoFlags), ["mint_authority"]);

  for (const [mint, freeze, isT22, status, flag] of [
    ["7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", "EvilFreeze111111111111111111111111111111111", false, "danger", "freeze_authority"],
    ["So11111111111111111111111111111111111111112", "EvilFreeze111111111111111111111111111111111", false, "danger", "freeze_authority"],
    ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar", false, "safe", "freeze_whitelisted"],
    ["Fake111111111111111111111111111111111111111", "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk", true, "safe", "freeze_whitelisted"],
    ["XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX", "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs", true, "safe", "freeze_whitelisted"],
    ["Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw", "WV9PJN7XTmTLVwbutCLFxp8TyePee6Xq5mRq6Fti5Wc", true, "safe", "freeze_whitelisted"],
    ["5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5", "45YnzauhsBM8CpUz96Djf8UG5vqq2Dua62wuW9H3jaJ5", false, "safe", "freeze_whitelisted"],
  ]) {
    const r = M.evaluateTokenRugRisk({ ...market, mint, mintMeta: { ...cleanMeta, freezeAuthority: freeze, isToken2022: isT22 } });
    assert.equal(r.status, status, mint);
    assert.ok([...codes(r.hardFlags), ...codes(r.infoFlags)].includes(flag), mint);
  }
  assert.equal(M.TRUSTED_QUOTE_MINTS.has("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo"), true);
  assert.equal(M.TRUSTED_QUOTE_MINTS.has("2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"), true);

  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: { ...cleanMeta, isToken2022: true, transferFeePct: 7.5 } }).status, "safe");
  const feeTrap = M.evaluateTokenRugRisk({ ...market, mintMeta: { ...cleanMeta, isToken2022: true, transferFeePct: 8.0 } });
  assert.deepEqual([feeTrap.status, ...codes(feeTrap.hardFlags)], ["danger", "transfer_fee_trap"]);

  const fast = M.evaluateTokenRugRisk({ ...market, holders: 250, fdvUsd: 35000, poolAgeHours: 0.5, mintMeta: cleanMeta });
  assert.equal(fast.status, "safe"); assert.equal(fast.metrics.isAccelerated, true);
  const immature = M.evaluateTokenRugRisk({ ...market, holders: 60, fdvUsd: 6000, poolAgeHours: 0.5, mintMeta: cleanMeta });
  assert.deepEqual([immature.status, ...codes(immature.cautionFlags)], ["caution", "low_holders", "young_pool"]);
  // A low market cap alone is never flagged: it is visible on every token page
  const lowCap = M.evaluateTokenRugRisk({ ...market, fdvUsd: 500, mintMeta: cleanMeta });
  assert.equal(lowCap.status, "safe"); assert.equal(lowCap.metrics.fdvUsd, 500);

  const rpcTimeoutDanger = M.evaluateTokenRugRisk({ ...market, mintMeta: { exists: false, rpcFailed: true }, freezeAuthorityDisabledHint: false });
  assert.deepEqual([rpcTimeoutDanger.status, ...codes(rpcTimeoutDanger.hardFlags), ...codes(rpcTimeoutDanger.infoFlags)], ["danger", "freeze_authority", "rpc_unavailable"]);
  const rpcDown = M.evaluateTokenRugRisk({ ...market, mintMeta: { exists: false, rpcFailed: true } });
  assert.equal(rpcDown.status, "unknown"); assert.equal(rpcDown.metrics.rpcChecked, false);
  const notRead = M.evaluateTokenRugRisk({ ...market, mintMeta: null });
  assert.deepEqual([notRead.status, ...codes(notRead.infoFlags)], ["unknown", "onchain_unchecked"]);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: null, freezeAuthorityDisabledHint: false }).status, "danger");
});

test("Token-2022 epoch transfer fees, permanentDelegate, defaultAccountState, transferHook and Option B gate", () => {
  const honeypot = mkT22(null, null, 700, 0, 702);
  assert.equal(M.needsTransferFeeEpoch(honeypot), true);
  assert.equal(M.needsTransferFeeEpoch(mkT22([{ extension: "transferFeeConfig", state: { olderTransferFee: { epoch: 700, transferFeeBasisPoints: 250 }, newerTransferFee: { epoch: 702, transferFeeBasisPoints: 250 } } }])), false);

  const activeMeta = M.parseMintAccountRpc(honeypot, 700);
  assert.equal(activeMeta.pendingTransferFeeEpoch, 702);
  const activeRug = M.evaluateTokenRugRisk({ ...market, mintMeta: activeMeta });
  assert.equal(activeRug.status, "danger");
  assert.match(activeRug.hardFlags[0].detail, /50\.0% now.*0\.0% at epoch 702/);

  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: M.parseMintAccountRpc(honeypot, 702) }).status, "safe");
  const delayed = M.evaluateTokenRugRisk({ ...market, mintMeta: M.parseMintAccountRpc({
    owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, extensions: [{ extension: "transferFeeConfig", state: { olderTransferFee: { epoch: 700, transferFeeBasisPoints: 0 }, newerTransferFee: { epoch: 702, transferFeeBasisPoints: 5000 } } }] } } },
  }, 701) });
  assert.equal(delayed.status, "danger");
  assert.match(delayed.hardFlags[0].short, /50\.0% Token-2022 tax pending/);
  assert.equal(M.evaluateTokenRugRisk({ ...market, mintMeta: M.parseMintAccountRpc(honeypot, null) }).status, "danger");

  for (const [ext, status, hardCode] of [
    [[{ extension: "permanentDelegate", state: { delegate: "EvilDe1egate1111111111111111111111111111111" } }], "danger", "permanent_delegate"],
    [[{ extension: "permanentDelegate", state: { delegate: null } }], "safe", null],
    [[{ extension: "defaultAccountState", state: { accountState: "frozen" } }], "danger", "default_account_frozen"],
    [[{ extension: "defaultAccountState", state: "frozen" }], "danger", "default_account_frozen"],
    [[{ extension: "defaultAccountState", state: { accountState: "initialized" } }], "safe", null],
    [[{ extension: "transferHook", state: { programId: "HookProg11111111111111111111111111111111111" } }], "danger", "transfer_hook"],
    [[{ extension: "transferHook", state: { programId: null } }], "safe", null],
  ]) {
    const r = M.evaluateTokenRugRisk({ ...market, mintMeta: M.parseMintAccountRpc(mkT22(ext)) });
    assert.equal(r.status, status);
    if (hardCode) assert.deepEqual(codes(r.hardFlags), [hardCode]);
  }

  const pyusd = M.evaluateTokenRugRisk({
    mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", holders: 10000, fdvUsd: 1e8, poolAgeHours: 1000,
    mintMeta: M.parseMintAccountRpc(mkT22([{ extension: "permanentDelegate", state: { delegate: "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk" } }], "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk")),
  });
  assert.equal(pyusd.status, "safe");
  assert.ok(codes(pyusd.infoFlags).includes("permanent_delegate_whitelisted"));
  const spoof = M.evaluateTokenRugRisk({
    ...market,
    mintMeta: M.parseMintAccountRpc(mkT22([{ extension: "permanentDelegate", state: { delegate: "EvilDe1egate1111111111111111111111111111111" } }], "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk")),
  });
  assert.deepEqual([spoof.status, ...codes(spoof.hardFlags)], ["danger", "permanent_delegate"]);

  // xStocks (METAx): Backed Finance freeze authority + permanent delegate are whitelisted by authority
  const metax = M.evaluateTokenRugRisk({
    mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu", holders: 10000, fdvUsd: 1e8, poolAgeHours: 1000,
    mintMeta: M.parseMintAccountRpc(mkT22([
      { extension: "permanentDelegate", state: { delegate: "FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC" } },
      { extension: "defaultAccountState", state: { accountState: "initialized" } },
      { extension: "transferHook", state: { authority: "FKyWvdEc677LgDJj7aZaPuq2GAe2RCcdqmk3R2NcoxPC", programId: null } },
    ], "91XxqBuCppj6vL9zTqjB651Fb6GoNgv2NU4o7aAueZ8c")),
  });
  assert.equal(metax.status, "safe");
  assert.deepEqual(codes(metax.hardFlags), []);
  assert.ok(codes(metax.infoFlags).includes("freeze_whitelisted"));
  assert.ok(codes(metax.infoFlags).includes("permanent_delegate_whitelisted"));

  M.state.currentTokenMint = "DangerMintA11111111111111111111111111111111";
  M.state.cachedRugCheck = { status: "danger", hardFlags: [{ code: "freeze_authority" }] };
  M.state.rugGateDismissedMint = null;
  assert.equal(M.isRugGateBlocking(), true);
  M.state.rugGateDismissedMint = M.state.currentTokenMint;
  assert.equal(M.isRugGateBlocking(), false);
  M.state.currentTokenMint = "DangerMintB11111111111111111111111111111111";
  assert.equal(M.isRugGateBlocking(), true);
  M.state.cachedRugCheck = { status: "caution", hardFlags: [], cautionFlags: [{ code: "young_pool" }] };
  assert.equal(M.isRugGateBlocking(), false);
});

test("token info fills metrics, detects honeypot/top10 concentration, defers to chain, and falls back when RPC down", () => {
  const data = (extra = {}) => ({ holders: 3000, top10Pct: 26, devHoldingPct: 0, honeypot: null, gtScore: 69, mintAuthority: false, freezeAuthority: false, ...extra });
  const run = (info, extra = {}) => M.evaluateTokenRugRisk({ ...market, mintMeta: cleanMeta, holders: 3000, holdersSource: "jupiter", fdvUsd: 500000, poolAgeHours: 48, tokenInfo: info, ...extra });

  const base = run(data());
  assert.equal(base.status, "safe"); assert.equal(base.metrics.infoChecked, true); assert.equal(base.metrics.gtScore, 69);

  assert.deepEqual([run(data({ honeypot: true })).status, ...codes(run(data({ honeypot: true })).hardFlags)], ["danger", "honeypot"]);
  assert.equal(run(data({ honeypot: false })).status, "safe");

  const conc = run(data({ top10Pct: 72.66 }), { holders: 985 });
  assert.deepEqual([conc.status, ...codes(conc.cautionFlags)], ["caution", "top10_concentration"]);
  assert.equal(conc.cautionFlags[0].short, "Top 10 hold 73%");
  assert.equal(run(data({ top10Pct: 50 })).status, "safe");
  assert.equal(run(data({ top10Pct: 64.6 }), { holders: 1000 }).status, "safe");
  assert.equal(run(data({ top10Pct: 64.6 }), { holders: 999 }).status, "caution");
  assert.equal(run(data({ top10Pct: 64.6 }), { holders: null }).status, "caution");

  assert.deepEqual(codes(run(data({ devHoldingPct: 90 }), { holders: 50 }).cautionFlags), ["low_holders"]);

  const mismatch = run(data({ freezeAuthority: true, mintAuthority: true }));
  assert.equal(mismatch.status, "safe");
  assert.deepEqual(codes(mismatch.infoFlags), ["authority_mismatch"]);
  assert.match(mismatch.infoFlags[0].detail, /freeze and mint authority/);
  assert.equal(run(data({ freezeAuthority: null, mintAuthority: null })).infoFlags.length, 0);

  const noRpc = { mintMeta: { ...M.NO_MINT_ACCOUNT, rpcFailed: true } };
  assert.deepEqual([run(data({ freezeAuthority: true }), noRpc).status, ...codes(run(data({ freezeAuthority: true }), noRpc).hardFlags)], ["danger", "freeze_authority"]);
  const renounced = run(data({ freezeAuthority: false }), noRpc);
  assert.equal(renounced.status, "unknown"); assert.equal(renounced.metrics.freezeKnown, true);

  const plainRes = run(null, { holdersSource: "meteora" });
  assert.equal(plainRes.metrics.infoChecked, false); assert.equal(plainRes.metrics.top10Pct, null);
});

test("evaluateTokenRugRisk flags a possible Proxima launch as caution only, and ignores missing or other launch data", () => {
  const base = { ...market, mintMeta: cleanMeta };
  const proxima = M.evaluateTokenRugRisk({ ...base, launch: { launchpad: "pump", matches: ["proxima"], createdAt: 1766000000 } });
  assert.deepEqual([proxima.status, ...codes(proxima.cautionFlags)], ["caution", "proxima_launch"]);
  assert.equal(proxima.hardFlags.length, 0);
  assert.equal(proxima.cautionFlags[0].short, "Possible Proxima launch");
  assert.equal(proxima.metrics.launchpad, "pump");
  assert.deepEqual(Array.from(proxima.metrics.launchMatches), ["proxima"]);

  for (const launch of [undefined, null, "proxima", { launchpad: "pump", matches: [] }, { launchpad: "other", matches: ["other-tool"] }, { matches: "proxima" }]) {
    const r = M.evaluateTokenRugRisk({ ...base, launch });
    assert.equal(r.status, "safe", JSON.stringify(launch));
    assert.ok(!codes(r.cautionFlags).includes("proxima_launch"));
  }
  // A danger flag still wins over the launch caution
  const both = M.evaluateTokenRugRisk({ ...base, mintMeta: { ...cleanMeta, freezeAuthority: "4x9KFreezeAuthorityPubkey111111111111111111" }, launch: { launchpad: "pump", matches: ["proxima"] } });
  assert.equal(both.status, "danger");
  assert.ok(codes(both.cautionFlags).includes("proxima_launch"));
});
