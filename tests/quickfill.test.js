import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadMetAgent, fakeStorage, quickFillBackup, ROOT } from "./load.js";

const M = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/hotkey.js", "src/quickfill/validate.js", "src/quickfill/defaults.js"]);
const { qf } = M;

const WALLET = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const POOL = "FuEywnbx7JQSzxMxrMrQoxWkJETJAx5bp446qx3SoXM";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL = "So11111111111111111111111111111111111111112";
const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"; // public BONK mint

const clone = (value) => JSON.parse(JSON.stringify(value));

test("parseRoute recognises the four supported pages", () => {
  assert.equal(qf.parseRoute(`/dlmm/${POOL}`).kind, "dlmmPool");
  assert.equal(qf.parseRoute(`/dlmm/${POOL}`).pool, POOL);
  assert.equal(qf.parseRoute(`/dammv2/${POOL}/`).kind, "dammPool");
  assert.equal(qf.parseRoute("/create/dlmm/standard").kind, "createDlmm");
  assert.equal(qf.parseRoute("/create/dammv2/standard").kind, "createDamm");
});

// Pages opened inside Meteora (www.meteora.ag/...?referrer=portfolio), not from a MetAgent link
test("parseRoute works on pool pages opened without a MetAgent link", () => {
  const dlmm = "4PtV8FaEH861EEw3oTCBrTijyeSbwrJSZhHqW5jNh6oq";
  const damm = "EgwPpoNB4ZAnTUDPPLKpiuUUwWoLReFyrh9L22FoAmqg";
  const dlmmUrl = new URL(`https://www.meteora.ag/dlmm/${dlmm}?referrer=portfolio`);
  const dammUrl = new URL(`https://www.meteora.ag/dammv2/${damm}?referrer=someone`);
  assert.deepEqual({ ...qf.parseRoute(dlmmUrl.pathname) }, { kind: "dlmmPool", pool: dlmm });
  assert.deepEqual({ ...qf.parseRoute(dammUrl.pathname) }, { kind: "dammPool", pool: damm });
});

test("Quick Fill is injected on every Meteora host", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
  const matches = manifest.content_scripts[1].matches;
  for (const host of ["https://app.meteora.ag/*", "https://www.meteora.ag/*", "https://meteora.ag/*"]) {
    assert.ok(matches.includes(host), `missing ${host}`);
  }
});

test("parseRoute marks other create modes unsupported and ignores other pages", () => {
  assert.equal(qf.parseRoute("/create/dlmm/launch").kind, "unsupportedCreate");
  assert.equal(qf.parseRoute("/create/dammv2/quick").kind, "unsupportedCreate");
  assert.equal(qf.parseRoute("/create"), null);
  assert.equal(qf.parseRoute("/"), null);
  assert.equal(qf.parseRoute("/portfolio"), null);
  assert.equal(qf.parseRoute("/dlmm/not-an-address"), null);
});

test("amount validators reject negatives, exponents and text", () => {
  for (const bad of ["-5", "1e5", "abc", "", " ", "0x10", "1,5", "Infinity", "NaN", null]) {
    assert.ok(qf.checkSolAmount(bad), `SOL amount should reject ${bad}`);
    assert.ok(qf.checkPercent(bad), `percent should reject ${bad}`);
  }
  assert.equal(qf.checkSolAmount("0"), null);
  assert.equal(qf.checkSolAmount("0.123456789"), null);
  assert.ok(qf.checkSolAmount("0.1234567891"));
});

test("percent limits", () => {
  assert.equal(qf.checkPercent("0"), null);
  assert.equal(qf.checkPercent("100"), null);
  assert.ok(qf.checkPercent("100.01"));
  assert.ok(qf.checkDammPercent("0"));
  assert.equal(qf.checkDammPercent("0.01"), null);
});

test("checkWallet blocks private keys and never echoes the value", () => {
  assert.equal(qf.checkWallet(WALLET), null);
  assert.equal(qf.checkWallet(""), null);
  const secret = "5".repeat(88);
  const message = qf.checkWallet(secret);
  assert.match(message, /private key/);
  assert.ok(!message.includes(secret));
  assert.match(qf.checkWallet("[12,34,56]"), /private key/);
  assert.ok(qf.checkWallet("not a wallet"));
});

test("DLMM strategy limits", () => {
  const good = qf.defaultStrategies("dlmm")[0];
  assert.deepEqual(clone(qf.validateStrategy("dlmm", good)), {});
  const bad = (patch) => qf.validateStrategy("dlmm", { ...good, ...patch });
  assert.ok(bad({ rangeDown: "100" }).rangeDown);
  assert.deepEqual(clone(bad({ rangeUp: "2000" })), {});
  assert.ok(bad({ rangeUp: "2000.5" }).rangeUp);
  assert.ok(bad({ rangeDown: "0", rangeUp: "0" }).rangeUp);
  assert.deepEqual(clone(bad({ rangeDown: "0", rangeUp: "50" })), {});
  assert.ok(bad({ shape: "Zigzag" }).shape);
  assert.ok(bad({ name: "x".repeat(25) }).name);
  assert.ok(bad({ solAmount: "-1" }).solAmount);
});

test("every default strategy is valid", () => {
  for (const kind of ["dlmm", "createDlmm", "createDamm", "ladder", "createPool"]) {
    for (const strategy of qf.defaultStrategies(kind)) {
      assert.deepEqual(clone(qf.validateStrategy(kind, strategy)), {}, `${kind}: ${strategy.name}`);
    }
  }
});

test("create DLMM only allows bin steps its base fee supports", () => {
  const base = qf.defaultStrategies("createDlmm")[0];
  assert.deepEqual(clone(qf.validateStrategy("createDlmm", { ...base, baseFee: "6", binStep: "300" })), {});
  assert.ok(qf.validateStrategy("createDlmm", { ...base, baseFee: "6", binStep: "100" }).binStep);
  assert.ok(qf.validateStrategy("createDlmm", { ...base, baseFee: "7", binStep: "100" }).baseFee);
  assert.equal(qf.DLMM_BASE_FEES.length, 23);
});

test("reconcileStrategy clears a choice that a parent change made invalid", () => {
  const dlmm = { ...qf.defaultStrategies("createDlmm")[0], baseFee: "6", binStep: "100" };
  assert.equal(qf.reconcileStrategy("createDlmm", dlmm).binStep, "");
  const damm = { ...qf.defaultStrategies("createDamm")[0], feeMode: "Market Cap Scheduler", feeTier: "0.25" };
  assert.equal(qf.reconcileStrategy("createDamm", damm).feeTier, "");
  assert.equal(qf.reconcileStrategy("createDamm", { ...damm, feeMode: "Fixed" }).feeTier, "0.25");
});

test("create DAMM fee tiers depend on the mode", () => {
  assert.equal(qf.dammFeeTiers("Fixed").length, 6);
  assert.equal(qf.dammFeeTiers("Time Scheduler").length, 6);
  assert.deepEqual(Array.from(qf.dammFeeTiers("Market Cap Scheduler")), ["1", "2", "4", "6"]);
  const base = qf.defaultStrategies("createDamm")[0];
  assert.ok(qf.validateStrategy("createDamm", { ...base, feeMode: "Market Cap Scheduler", feeTier: "0.3" }).feeTier);
  assert.ok(qf.validateStrategy("createDamm", { ...base, compoundPct: "35" }).compoundPct);
});

test("create DAMM follows Meteora's rule: compounding on Time Scheduler needs a 99% initial fee", () => {
  const base = { ...qf.defaultStrategies("createDamm")[0], collection: "Quote + Compounding", feeMode: "Time Scheduler", feeTier: "2" };
  assert.ok(qf.validateStrategy("createDamm", { ...base, initialFee: "50" }).initialFee);
  assert.deepEqual(clone(qf.validateStrategy("createDamm", { ...base, initialFee: "99" })), {});
  assert.deepEqual(Array.from(qf.dammInitialFees(base)), ["99"]);
  assert.equal(qf.reconcileStrategy("createDamm", { ...base, initialFee: "50" }).initialFee, "99");

  // The rule only applies to that exact pair
  assert.deepEqual(clone(qf.validateStrategy("createDamm", { ...base, initialFee: "50", collection: "Quote" })), {});
  assert.deepEqual(clone(qf.validateStrategy("createDamm", { ...base, initialFee: "50", feeMode: "Fixed" })), {});
  assert.equal(qf.dammInitialFees({ ...base, collection: "Quote" }).length, 2);
});

test("checkHotkey allows plain letters and digits, and rejects clashes", () => {
  const hk = (patch) => ({ code: "Digit1", alt: true, ctrl: false, shift: false, ...patch });
  assert.equal(qf.checkHotkey(hk()), null);
  // No Alt/Ctrl: allowed for letters and digits, with a note
  assert.equal(qf.checkHotkey(hk({ alt: false })), null);
  assert.equal(qf.checkHotkey(hk({ alt: false, code: "KeyD" })), null);
  assert.equal(qf.checkHotkey(hk({ alt: false, shift: true })), null);
  assert.equal(qf.checkHotkey(hk({ alt: false, code: "Numpad3" })), null);
  assert.ok(qf.hotkeyNote(hk({ alt: false })));
  assert.equal(qf.hotkeyNote(hk()), null);
  // …but not keys the page itself needs
  for (const code of ["Tab", "Enter", "Space", "Backspace", "ArrowUp", "F5"]) {
    assert.ok(qf.checkHotkey(hk({ alt: false, code })), code);
  }
  assert.ok(qf.checkHotkey(hk({ alt: false }), [hk({ alt: false })]));
  assert.ok(qf.checkHotkey(hk({ code: "KeyT" })));
  assert.ok(qf.checkHotkey(hk({ code: "KeyE", alt: false, ctrl: true })));
  assert.ok(qf.checkHotkey(hk(), [hk()]));
  assert.equal(qf.checkHotkey(hk({ shift: true }), [hk()]), null);
  assert.ok(qf.checkHotkey(null));
});

test("checkKey: the part of the check every page shares (the main window's hotkeys use it)", () => {
  const hk = (patch) => ({ code: "KeyK", alt: true, ctrl: false, shift: false, ...patch });
  assert.equal(qf.checkKey(hk()), null);
  assert.equal(qf.checkKey(hk({ alt: false })), null);
  for (const code of ["Tab", "Enter", "Space", "F5", "ArrowDown"]) assert.ok(qf.checkKey(hk({ alt: false, code })), code);
  assert.equal(qf.checkKey(hk({ code: "F5" })), null, "with Alt, any key");
  // Meteora's own keys only matter on Meteora
  assert.equal(qf.checkKey(hk({ code: "KeyT" })), null);
});

test("sanitizeSettings falls back per field and drops unknown keys", () => {
  const stored = qf.defaultSettings();
  stored.dlmm = [0, 1, 2].map((slot) => qf.newStrategy("dlmm", slot));
  stored.dlmm[1].solAmount = "-5";
  stored.dlmm[2].name = "Kept";
  stored.dlmm[2].evil = "<script>";
  stored.wallet = "5".repeat(88);
  stored.dammPercent = "abc";
  const clean = qf.sanitizeSettings(stored);
  assert.equal(clean.dlmm[1].solAmount, "0.1");
  assert.equal(clean.dlmm[2].name, "Kept");
  assert.equal(clean.dlmm[2].evil, undefined);
  assert.equal(clean.wallet, "");
  assert.equal(clean.dammPercent, "100");
});

test("sanitizeSettings handles missing or broken data", () => {
  for (const input of [null, undefined, "text", 5, {}, { dlmm: "bad", hotkeys: "bad" }]) {
    const clean = qf.sanitizeSettings(input);
    assert.equal(clean.dlmm.length, 1);
    assert.equal(clean.hotkeys.length, 5);
    assert.equal(clean.autoTickRisk, false);
  }
});

test("every page starts with one strategy and new slots are valid up to the maximum", () => {
  const meteoraDefaults = qf.defaultSettings();
  const deltaDefaults = qf.defaultDeltaSettings();
  for (const [kind, max] of Object.entries(qf.MAX_STRATEGIES)) {
    const defaults = kind in meteoraDefaults ? meteoraDefaults : deltaDefaults;
    assert.equal(defaults[kind].length, 1, kind);
    for (let slot = 0; slot < max; slot++) {
      assert.deepEqual(clone(qf.validateStrategy(kind, qf.newStrategy(kind, slot))), {}, `${kind} ${slot}`);
    }
  }
  assert.equal(qf.newStrategy("dlmm", 2).name, "Strategy 3");
  assert.equal(qf.newStrategy("ladder", 2).name, "Strategy 3");
});

test("addStrategy stops at the maximum and never repeats a name", () => {
  let settings = qf.defaultSettings();
  for (let i = 0; i < 9; i++) settings = qf.addStrategy(settings, "createDlmm");
  assert.equal(settings.createDlmm.length, qf.MAX_STRATEGIES.createDlmm);
  const gap = qf.removeStrategy(settings, "createDlmm", 1);
  const refilled = qf.addStrategy(gap, "createDlmm");
  const names = refilled.createDlmm.map((s) => s.name);
  assert.equal(new Set(names).size, names.length);
});

test("removeStrategy moves later strategies up and always keeps one", () => {
  let settings = qf.defaultSettings();
  const single = qf.removeStrategy(settings, "dlmm", 0);
  assert.equal(single.dlmm.length, 1);
  settings = qf.addStrategy(qf.addStrategy(settings, "dlmm"), "dlmm");
  const removed = qf.removeStrategy(settings, "dlmm", 1);
  assert.deepEqual(Array.from(removed.dlmm, (s) => s.name), ["Spot tight", "Strategy 3"]);
  assert.equal(removed.createDlmm.length, 1);
  assert.equal(qf.removeStrategy(settings, "dlmm", 7).dlmm.length, 3);
  assert.equal(settings.dlmm.length, 3);
});

test("sanitizeSettings keeps the saved number of strategies and caps it at the maximum", () => {
  const list = (n) => Array.from({ length: n }, (_, slot) => qf.newStrategy("dlmm", slot));
  assert.equal(qf.sanitizeSettings({ dlmm: list(3) }).dlmm.length, 3);
  assert.equal(qf.sanitizeSettings({ dlmm: list(5) }).dlmm.length, 5);
  assert.equal(qf.sanitizeSettings({ dlmm: list(9) }).dlmm.length, qf.MAX_STRATEGIES.dlmm);
  assert.equal(qf.sanitizeSettings({ dlmm: [] }).dlmm.length, 1);
});

test("parseImport accepts any strategy count from one to the maximum", () => {
  const file = (n) => {
    const f = JSON.parse(quickFillBackup(qf, qf.defaultSettings()));
    f.dlmm = Array.from({ length: n }, (_, slot) => qf.newStrategy("dlmm", slot));
    return JSON.stringify(f);
  };
  assert.equal(qf.parseImport(file(1)).error, undefined);
  assert.equal(qf.parseImport(file(5)).settings.dlmm.length, 5);
  assert.ok(qf.parseImport(file(6)).error);
});

test("the risk checkbox setting defaults to off", () => {
  assert.equal(qf.defaultSettings().autoTickRisk, false);
});

test("export then import restores the same settings", () => {
  const settings = qf.defaultSettings();
  settings.wallet = WALLET;
  settings.autoTickRisk = true;
  settings.dlmm[0].name = "Mine";
  settings.dlmm[0].solAmount = "1.25";
  settings.hotkeys[0] = { code: "KeyQ", keyChar: "Q", alt: true, ctrl: false, shift: true, label: "Alt + Shift + Q" };
  const { settings: restored, error } = qf.parseImport(quickFillBackup(qf, settings));
  assert.equal(error, undefined);
  assert.deepEqual(clone(restored), clone(settings));
});

test("parseImport rejects malformed files without returning settings", () => {
  const valid = () => JSON.parse(quickFillBackup(qf, qf.defaultSettings()));
  const cases = {
    "not json": "{oops",
    "wrong format": JSON.stringify({ ...valid(), format: "other" }),
    "array": "[]",
    "null": "null",
    "wrong version": JSON.stringify({ ...valid(), version: 99 }),
    "private key": JSON.stringify({ ...valid(), wallet: "5".repeat(88) }),
    "negative amount": (() => { const f = valid(); f.dlmm[0].solAmount = "-1"; return JSON.stringify(f); })(),
    "bad bin step": (() => { const f = valid(); f.createDlmm[0].binStep = "9999"; return JSON.stringify(f); })(),
    "too few strategies": (() => { const f = valid(); f.dlmm.pop(); return JSON.stringify(f); })(),
    "bare Tab hotkey": (() => { const f = valid(); Object.assign(f.hotkeys[0], { alt: false, code: "Tab" }); return JSON.stringify(f); })(),
    "duplicate hotkeys": (() => { const f = valid(); f.hotkeys[1] = f.hotkeys[0]; return JSON.stringify(f); })(),
    "non-boolean option": JSON.stringify({ ...valid(), autoTickRisk: "yes" }),
  };
  for (const [name, text] of Object.entries(cases)) {
    const result = qf.parseImport(text);
    assert.ok(result.error, `${name} should be rejected`);
    assert.equal(result.settings, undefined, name);
  }
});

test("parseImport error never contains a pasted secret", () => {
  const file = JSON.parse(quickFillBackup(qf, qf.defaultSettings()));
  const secret = "5".repeat(88);
  file.wallet = secret;
  assert.ok(!qf.parseImport(JSON.stringify(file)).error.includes(secret));
});

test("poolSides finds the token by mint in normal and flipped pools", () => {
  const side = (mint, symbol) => ({ mint, symbol });
  const trusted = new Set([WSOL, USDC]);
  const normal = qf.poolSides({ tokenX: side(BONK_MINT, "BONK"), tokenY: side(WSOL, "SOL") }, trusted);
  assert.equal(normal.tokenSide.symbol, "BONK");
  assert.equal(normal.solSide.symbol, "SOL");
  const flipped = qf.poolSides({ tokenX: side(WSOL, "SOL"), tokenY: side(BONK_MINT, "BONK") }, trusted);
  assert.equal(flipped.tokenSide.symbol, "BONK");
  assert.equal(flipped.solSide.symbol, "SOL");
});

test("poolSides handles pools without SOL", () => {
  const side = (mint, symbol) => ({ mint, symbol });
  const trusted = new Set([WSOL, USDC]);
  const usdc = qf.poolSides({ tokenX: side(USDC, "USDC"), tokenY: side(BONK_MINT, "BONK") }, trusted);
  assert.equal(usdc.tokenSide.symbol, "BONK");
  assert.equal(usdc.solSide, null);
  const stable = qf.poolSides({ tokenX: side(WSOL, "SOL"), tokenY: side(USDC, "USDC") }, trusted);
  assert.equal(stable.tokenSide.symbol, "USDC");
  assert.equal(stable.solSide.symbol, "SOL");
});

test("marketPriceOf reads the price from Meteora's market-price button", () => {
  assert.equal(qf.marketPriceOf("0.003256 SOL per JUP."), "0.003256");
  assert.equal(qf.marketPriceOf("1,234.5 USDC per WBTC."), "1234.5");
  assert.equal(qf.marketPriceOf("0.00000003 SOL per Bonk."), "0.00000003");
  for (const text of ["", "SOL per JUP.", "0 SOL per JUP.", "0.003256 SOL per JUP", "1.2.3 SOL per X.", "abc"]) {
    assert.equal(qf.marketPriceOf(text), null, text);
  }
});

test("applyOffset keeps precision on tiny prices and integer/fractional offsets", () => {
  assert.equal(qf.applyOffset("0.0000000302946095", "0"), "0.0000000302946095");
  assert.equal(qf.applyOffset("0.00000002", "50"), "0.00000003");
  assert.equal(qf.applyOffset("100", "-5"), "95");
  assert.equal(qf.applyOffset("1,000.5", "10"), "1100.55");
  assert.equal(qf.applyOffset("1", "5"), "1.05");
  assert.equal(qf.applyOffset("10", "-5"), "9.5");
  assert.equal(qf.applyOffset("0.01", "2.5"), "0.01025");
  assert.equal(qf.applyOffset("abc", "5"), null);
  assert.equal(qf.applyOffset("1", "99"), null);
});

test("sameAmount ignores formatting only", () => {
  assert.equal(qf.sameAmount("12,345.50", "12345.5"), true);
  assert.equal(qf.sameAmount("0.5", ".5"), false);
  assert.equal(qf.sameAmount("0.50", "0.5"), true);
  assert.equal(qf.sameAmount("5", "-5"), false);
  assert.equal(qf.sameAmount("", "1"), false);
});

test("rangeWithinSnap accepts bin snapping and catches a value that didn't apply", () => {
  assert.equal(qf.rangeWithinSnap("-10.56%", -10, 80), true);
  assert.equal(qf.rangeWithinSnap("991.84%", 1000, 80), true);
  assert.equal(qf.rangeWithinSnap("-99%", -99, 80), true);
  assert.equal(qf.rangeWithinSnap("-3.2%", -3, 80), true);
  assert.equal(qf.rangeWithinSnap("1,000.00%", 1000, 1), true);
  assert.equal(qf.rangeWithinSnap("-23.73%", -10, 80), false);
  assert.equal(qf.rangeWithinSnap("abc", -10, 80), false);
  // Meteora's default 0% isn't a tight target that already applied
  assert.equal(qf.rangeWithinSnap("0%", -3, 80), false);
  assert.equal(qf.rangeWithinSnap("0%", 3, 10), false);
  assert.equal(qf.rangeWithinSnap("-14%", -20, 100), false);
  // Bin size matters: 2% off is snapping at bin step 400, not at bin step 10
  assert.equal(qf.rangeWithinSnap("-48%", -50, 400), true);
  assert.equal(qf.rangeWithinSnap("-48%", -50, 10), false);
  // Unknown bin step: 1% bins
  assert.equal(qf.rangeWithinSnap("-10.5%", -10, null), true);
  assert.equal(qf.rangeWithinSnap("-12%", -10, null), false);
});

test("isForbiddenControl blocks every submit, wallet and lock control", () => {
  for (const label of ["Create Position", "create pool", "Connect Wallet", "Wallet Not Connected", "Add", "Swap",
    "Permanently lock my liquidity", "Go to Pool →", "Ape In 0.1", "Now", "Custom", "Start Time"]) {
    assert.equal(qf.isForbiddenControl(label), true, label);
  }
});

test("isStartControl allows only the position form's start labels", () => {
  for (const label of ["Add Liquidity", "add  liquidity", "Add Position", "Create Position", "Deposit"]) {
    assert.equal(qf.isStartControl(label), true, label);
    assert.equal(qf.isForbiddenControl(label), true, `${label} stays refused by safeClick`);
  }
  for (const label of ["Wallet Not Connected", "Connect Wallet", "Swap", "Create Pool", "Create", "Add", "Ape In 0.1",
    "Confirm", "Sign transaction", "Permanently lock", "Add Liquidity and lock", "Withdraw", "", null]) {
    assert.equal(qf.isStartControl(label), false, String(label));
  }
});

test("auto-start defaults to off, and settings saved before it keep their strategies", () => {
  const defaults = qf.defaultSettings();
  assert.equal(defaults.dlmm[0].autoStart, false);
  assert.equal(defaults.dammAutoStart, false);
  const old = { dlmm: [{ name: "Old", tokenPct: "0", solAmount: "2", rangeDown: "5", rangeUp: "5", shape: "Curve" }] };
  const clean = qf.sanitizeSettings(old);
  assert.equal(clean.dlmm[0].name, "Old");
  assert.equal(clean.dlmm[0].autoStart, false);
  assert.equal(clean.dammAutoStart, false);
  assert.equal(qf.sanitizeSettings({ dlmm: [{ ...old.dlmm[0], autoStart: "yes" }] }).dlmm[0].name, "Spot tight");
  assert.equal(qf.sanitizeSettings({ dlmm: [{ ...old.dlmm[0], autoStart: true }], dammAutoStart: true }).dammAutoStart, true);
});

test("parseImport accepts backups from before auto-start and restores it when present", () => {
  const file = JSON.parse(quickFillBackup(qf, qf.defaultSettings()));
  delete file.dammAutoStart;
  delete file.dlmm[0].autoStart;
  const old = qf.parseImport(JSON.stringify(file));
  assert.equal(old.error, undefined);
  assert.equal(old.settings.dlmm[0].autoStart, false);
  assert.equal(old.settings.dammAutoStart, false);
  const on = qf.parseImport(JSON.stringify({ ...file, dammAutoStart: true, dlmm: [{ ...file.dlmm[0], autoStart: true }] }));
  assert.equal(on.settings.dammAutoStart, true);
  assert.equal(on.settings.dlmm[0].autoStart, true);
  assert.ok(qf.parseImport(JSON.stringify({ ...file, dammAutoStart: "yes" })).error);
  assert.ok(qf.parseImport(JSON.stringify({ ...file, dlmm: [{ ...file.dlmm[0], autoStart: 1 }] })).error);
});

test("isForbiddenControl allows the form options a fill needs", () => {
  for (const label of ["Spot", "Curve", "Bid Ask", "Quote", "Base + Quote", "Quote + Compounding", "Yes", "No", "SOL", "USDC",
    "Fixed", "Time Scheduler", "Market Cap Scheduler", "Linear", "Exponential", "50%", "99%", "1%", "100", "Select Bonk",
    "0.0000000302 SOL per Bonk."]) {
    assert.equal(qf.isForbiddenControl(label), false, label);
  }
});

// ── Settings window forms ──
const fieldNames = (kind, draft) => Array.from(qf.strategyFields(kind, draft), (f) => f.name);

test("strategyFields lists every field of a DLMM position strategy", () => {
  assert.deepEqual(fieldNames("dlmm", qf.defaultStrategies("dlmm")[0]), ["name", "shape", "solAmount", "tokenPct", "rangeDown", "rangeUp", "autoStart"]);
});

test("strategyFields offers only the bin steps of the chosen base fee", () => {
  const draft = { ...qf.defaultStrategies("createDlmm")[0], baseFee: "0.5" };
  const binStep = qf.strategyFields("createDlmm", draft).find((f) => f.name === "binStep");
  assert.deepEqual(Array.from(binStep.options), ["50"]);
  const baseFee = qf.strategyFields("createDlmm", draft).find((f) => f.name === "baseFee");
  assert.equal(baseFee.percent, true);
});

test("strategyFields shows create DAMM fields only when they apply", () => {
  const base = qf.defaultStrategies("createDamm")[0];
  const fixed = fieldNames("createDamm", { ...base, feeMode: "Fixed", collection: "Base + Quote" });
  assert.ok(!fixed.includes("compoundPct"));
  assert.ok(!fixed.includes("schedulerType"));
  assert.ok(!fixed.includes("initialFee"));

  const time = fieldNames("createDamm", { ...base, feeMode: "Time Scheduler", collection: "Quote + Compounding" });
  assert.ok(time.includes("compoundPct"));
  assert.ok(time.includes("schedulerType"));
  assert.ok(time.includes("initialFee"));

  const marketCap = fieldNames("createDamm", { ...base, feeMode: "Market Cap Scheduler" });
  assert.ok(marketCap.includes("schedulerType"));
  assert.ok(!marketCap.includes("initialFee"));
});

test("strategyFields follows Meteora's rule: compounding on Time Scheduler only offers a 99% initial fee", () => {
  const draft = { ...qf.defaultStrategies("createDamm")[0], feeMode: "Time Scheduler", feeTier: "2", collection: "Quote + Compounding" };
  const initialFee = qf.strategyFields("createDamm", draft).find((f) => f.name === "initialFee");
  assert.deepEqual(Array.from(initialFee.options), ["99"]);
});

test("every field strategyFields lists is one validateStrategy knows", () => {
  for (const kind of ["dlmm", "createDlmm", "createDamm"]) {
    const draft = { ...qf.defaultStrategies(kind)[0], feeMode: "Time Scheduler", collection: "Quote + Compounding" };
    const known = Object.keys(qf.defaultStrategies(kind)[0]);
    for (const name of fieldNames(kind, draft)) assert.ok(known.includes(name), `${kind}.${name}`);
  }
});

// ── Store ──

function loadStore(initial) {
  const fake = fakeStorage(initial);
  const S = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/hotkey.js", "src/shared/store.js", "src/config.js", "src/quickfill/validate.js", "src/quickfill/defaults.js", "src/quickfill/store.js"], { extApi: { storage: fake.storage } });
  return { qf: S.qf, data: fake.data };
}

test("store.load returns the defaults when nothing is saved", async () => {
  const { qf: q } = loadStore();
  const settings = await q.store.load();
  assert.equal(settings.dammPercent, "100");
  assert.equal(settings.dlmm.length, 1);
});

test("store.update keeps both of two quick edits", async () => {
  const { qf: q, data } = loadStore();
  await Promise.all([
    q.store.update((s) => ({ ...s, dammPercent: "42" })),
    q.store.update((s) => ({ ...s, wallet: WALLET })),
  ]);
  assert.equal(data[q.SETTINGS_KEY].dammPercent, "42");
  assert.equal(data[q.SETTINGS_KEY].wallet, WALLET);
});

test("store.update sanitizes: an invalid value never reaches storage", async () => {
  const { qf: q, data } = loadStore();
  await q.store.update((s) => ({ ...s, dammPercent: "-5", wallet: "[1,2,3]", extra: "x" }));
  const saved = data[q.SETTINGS_KEY];
  assert.equal(saved.dammPercent, "100");
  assert.equal(saved.wallet, "");
  assert.equal("extra" in saved, false);
});

test("store.update changes one strategy and keeps the others", async () => {
  const { qf: q, data } = loadStore();
  const edited = { ...q.newStrategy("dlmm", 1), name: "Mine", solAmount: "0.5" };
  await q.store.update((s) => {
    const list = [...s.dlmm];
    list[1] = edited;
    return { ...s, dlmm: list };
  });
  const saved = data[q.SETTINGS_KEY].dlmm;
  assert.equal(saved[1].name, "Mine");
  assert.equal(saved[1].solAmount, "0.5");
  assert.equal(saved[0].name, q.defaultStrategies("dlmm")[0].name);
});

test("a throwing mutator does not block later store updates", async () => {
  const { qf: q, data } = loadStore();
  await assert.rejects(q.store.update(() => { throw new Error("boom"); }));
  await q.store.update((s) => ({ ...s, dammPercent: "7" }));
  assert.equal(data[q.SETTINGS_KEY].dammPercent, "7");
});

test("sanitizeSettings fallback hotkeys never collide with another slot's saved hotkey", () => {
  const defaults = qf.defaultSettings();
  // Slot 0 uses Alt+2 (slot 1's default), while slot 1 is corrupt and must pick an unused fallback
  const sanitized = qf.sanitizeSettings({
    hotkeys: [defaults.hotkeys[1], "corrupt-hotkey", defaults.hotkeys[2]],
  });
  const keys = sanitized.hotkeys.map((hk) => `${hk.ctrl ? "C" : ""}${hk.alt ? "A" : ""}${hk.shift ? "S" : ""}${hk.code}`);
  assert.equal(new Set(keys).size, keys.length, `expected unique hotkeys, got ${keys.join(", ")}`);
  assert.equal(sanitized.hotkeys[0].code, defaults.hotkeys[1].code);
  assert.equal(sanitized.hotkeys[1].code, defaults.hotkeys[0].code);
});

test("createDamm invalid initialFee error message refers to initial fee, not base fee", () => {
  const bad = { ...qf.defaultStrategies("createDamm")[0], collection: "Quote + Compounding", feeMode: "Time Scheduler", initialFee: "50%" };
  const errors = qf.validateStrategy("createDamm", bad);
  assert.match(errors.initialFee, /initial fee/i);
  assert.doesNotMatch(errors.initialFee, /base fee/i);
});

// ── Delta Quick Fill (EVM) ──
const EVM_TOK = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";

test("parseDeltaRoute identifies Ladder, Create Pool, and unsupported Delta routes across all 5 chains", () => {
  assert.deepEqual(clone(qf.parseDeltaRoute(`/pools/${EVM_TOK}`, "")), { kind: "ladder", chain: "robinhood", token: EVM_TOK, pool: null });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/base/pools/${EVM_TOK}`, "?v4pool=0x1234")), { kind: "ladder", chain: "base", token: EVM_TOK, pool: "0x1234" });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/bnb/pools/${EVM_TOK}`, "?pool=0x5678")), { kind: "ladder", chain: "bsc", token: EVM_TOK, pool: "0x5678" });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/arc/pools/${EVM_TOK}`, "")), { kind: "ladder", chain: "arc", token: EVM_TOK, pool: null });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/elysium/pools/${EVM_TOK}`, "?v4pool=0xabcd")), { kind: "ladder", chain: "elysium", token: EVM_TOK, pool: "0xabcd" });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/pools/${EVM_TOK}`, "?create=1")), { kind: "createPool", chain: "robinhood", token: EVM_TOK });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/base/pools/${EVM_TOK}`, "?create=1")), { kind: "createPool", chain: "base", token: EVM_TOK });
  assert.deepEqual(clone(qf.parseDeltaRoute(`/pools/${EVM_TOK}`, "?mode=limit")), { kind: "unsupported", reason: "limit", chain: "robinhood", token: EVM_TOK });
  assert.deepEqual(clone(qf.parseDeltaRoute("/stakes", "")), { kind: "unsupported", reason: "stakes" });
  assert.equal(qf.parseDeltaRoute("/pools", ""), null);
});

test("checkEvmWallet accepts 0x addresses and refuses EVM private keys & seed phrases without echoing", () => {
  assert.equal(qf.checkEvmWallet(""), null);
  assert.equal(qf.checkEvmWallet(EVM_TOK), null);
  assert.equal(qf.checkWallet(EVM_TOK, "delta"), null);

  const privKey = "0x" + "1a".repeat(32);
  const errKey = qf.checkEvmWallet(privKey);
  assert.ok(errKey);
  assert.equal(errKey.includes(privKey), false);

  const seed = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  const errSeed = qf.checkEvmWallet(seed);
  assert.ok(errSeed);
  assert.equal(errSeed.includes("abandon"), false);

  assert.ok(qf.checkEvmWallet(WSOL), "Solana address rejected as EVM wallet");
});

test("validateStrategy enforces Delta Ladder and Create Pool bounds and fields match validators", () => {
  const def = qf.defaultDeltaSettings();
  assert.deepEqual(clone(qf.validateStrategy("ladder", def.ladder[0])), {});
  assert.deepEqual(clone(qf.validateStrategy("createPool", def.createPool[0])), {});

  assert.ok(qf.validateStrategy("ladder", { ...def.ladder[0], rangeDown: "0", rangeUp: "0" }).rangeUp);
  assert.ok(qf.validateStrategy("ladder", { ...def.ladder[0], bins: "0" }).bins);
  assert.ok(qf.validateStrategy("ladder", { ...def.ladder[0], bins: "101" }).bins);
  assert.ok(qf.validateStrategy("ladder", { ...def.ladder[0], bins: "12.5" }).bins);
  assert.ok(qf.validateStrategy("createPool", { ...def.createPool[0], feeTier: "99" }).feeTier);

  for (const kind of ["ladder", "createPool"]) {
    const known = Object.keys(qf.defaultStrategies(kind)[0]);
    for (const name of fieldNames(kind, def[kind][0])) assert.ok(known.includes(name), `${kind}.${name}`);
  }
});

test("Delta click guards allow Custom V4 fee trigger while blocking submit/approve/sign/transfer", () => {
  for (const label of [
    "Create Position", "Build position", "Create Pool", "Connect Wallet",
    "Approve", "Approve USDC", "Swap", "Withdraw", "Confirm",
    "Sign", "Submit", "Set allowance", "Allow", "Unlock", "Revoke", "Transfer", "Send",
  ]) {
    assert.equal(qf.isForbiddenControl(label, "delta"), true, label);
  }
  for (const ok of ["Spot", "Curve", "Bid-Ask", "Custom", "0.3%", "ETH", "USDC"]) {
    assert.equal(qf.isForbiddenControl(ok, "delta"), false, ok);
  }
  assert.equal(qf.isStartControl("Build position"), true);
});

test("sameDeltaAmount, rangeWithinSnapDelta, pickDepositFields and Delta hotkey collision", () => {
  assert.equal(qf.sameDeltaAmount("0.5", ".5"), true);
  assert.equal(qf.sameDeltaAmount(".50", "0.5"), true);
  assert.equal(qf.sameDeltaAmount(".", "0"), false);

  assert.equal(qf.rangeWithinSnapDelta("-10.5%", -10), true);
  assert.equal(qf.rangeWithinSnapDelta("-25%", -10), false);

  const wethField = { label: "WETH", input: "weth-in", off: false };
  const usdcField = { label: "USDC", input: "usdc-in", off: false };
  const both = qf.pickDepositFields([wethField, usdcField], "WETH", ["ETH", "WETH", "USDC"]);
  assert.equal(both.tokenField, wethField);
  assert.equal(both.quoteField, usdcField);

  assert.ok(qf.checkHotkey({ code: "KeyK", alt: false, ctrl: true, shift: false }, []), "Delta Ctrl+K reserved");
});

test("qfDeltaStore sanitizes EVM wallet and strategies independently from Meteora store", async () => {
  const { qf: q, data } = loadStore();
  await q.qfDeltaStore.update((s) => ({ ...s, wallet: EVM_TOK }));
  assert.equal(data[q.DELTA_SETTINGS_KEY].wallet, EVM_TOK);
  await q.qfDeltaStore.update((s) => ({ ...s, wallet: "0x" + "aa".repeat(32) }));
  assert.equal(data[q.DELTA_SETTINGS_KEY].wallet, "", "private key never reaches storage");
});
