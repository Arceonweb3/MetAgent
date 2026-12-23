import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadMetAgent, fakeStorage, ROOT, plain } from "./load.js";

const M = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/hotkey.js", "src/quickfill/validate.js", "src/quickfill/defaults.js"]);
const { qf } = M;

const WALLET = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const POOL = "FuEywnbx7JQSzxMxrMrQoxWkJETJAx5bp446qx3SoXM";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL = "So11111111111111111111111111111111111111112";
const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

test("parseRoute and manifest hosts recognize Meteora pool/create pages", () => {
  assert.deepEqual({ ...qf.parseRoute(`/dlmm/${POOL}`) }, { kind: "dlmmPool", pool: POOL });
  assert.deepEqual({ ...qf.parseRoute(new URL(`https://www.meteora.ag/dammv2/${POOL}?referrer=x`).pathname) }, { kind: "dammPool", pool: POOL });
  assert.equal(qf.parseRoute("/create/dlmm/standard").kind, "createDlmm");
  assert.equal(qf.parseRoute("/create/dammv2/standard").kind, "createDamm");
  assert.deepEqual({ ...qf.parseRoute(`/dlmm-pro/${POOL}`) }, { kind: "dlmmProPool", pool: POOL });
  assert.equal(qf.parseRoute("/create/dlmm-pro/standard").kind, "createDlmmPro");
  assert.equal(qf.parseRoute("/create/dlmm-pro/launch").kind, "unsupportedCreate");
  assert.equal(qf.parseRoute("/create", "Create DLMM Pro Standard Pool").kind, "createDlmmPro");
  assert.equal(qf.parseRoute("/create/dlmm/launch").kind, "unsupportedCreate");
  assert.equal(qf.parseRoute("/create/dammv2/quick").kind, "unsupportedCreate");
  for (const p of ["/create", "/", "/portfolio", "/dlmm/not-an-address"]) assert.equal(qf.parseRoute(p), null);
  // Meteora rewrites the create pages to /create and opens a dialog: its title names the form
  assert.equal(qf.parseRoute("/create", "Create DLMM Standard Pool").kind, "createDlmm");
  assert.equal(qf.parseRoute("/create/", " Create DAMM V2  Standard Pool ").kind, "createDamm");
  for (const title of ["", "Select a token", "Create DLMM Launch Pool"]) assert.equal(qf.parseRoute("/create", title), null);
  assert.equal(qf.parseRoute("/portfolio", "Create DLMM Standard Pool"), null);

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
  for (const h of ["https://app.meteora.ag/*", "https://www.meteora.ag/*", "https://edge.meteora.ag/*", "https://meteora.ag/*"]) {
    assert.ok(manifest.content_scripts[1].matches.includes(h));
    assert.ok(manifest.web_accessible_resources[0].matches.includes(h));
  }
});

test("amount, percent, wallet and strategy validators enforce Meteora rules", () => {
  for (const bad of ["-5", "1e5", "abc", "", " ", "0x10", "1,5", "Infinity", "NaN", null]) {
    assert.ok(qf.checkSolAmount(bad)); assert.ok(qf.checkPercent(bad));
  }
  assert.equal(qf.checkSolAmount("0.123456789"), null); assert.ok(qf.checkSolAmount("0.1234567891"));
  assert.equal(qf.checkPercent("100"), null); assert.ok(qf.checkPercent("100.01"));
  assert.ok(qf.checkDammPercent("0")); assert.equal(qf.checkDammPercent("0.01"), null);

  assert.equal(qf.checkWallet(WALLET), null); assert.equal(qf.checkWallet(""), null);
  const secret = "5".repeat(88);
  assert.ok(!qf.checkWallet(secret).includes(secret) && /private key/.test(qf.checkWallet(secret)));
  assert.match(qf.checkWallet("[12,34,56]"), /private key/);
  assert.ok(qf.checkWallet("not a wallet"));

  for (const kind of ["dlmm", "dlmmPro", "createDlmm", "createDlmmPro", "createDamm"]) {
    for (const s of qf.defaultStrategies(kind)) assert.deepEqual(plain(qf.validateStrategy(kind, s)), {});
  }
  const goodDlmm = qf.defaultStrategies("dlmm")[0];
  assert.ok(qf.validateStrategy("dlmm", { ...goodDlmm, rangeDown: "100" }).rangeDown);
  assert.deepEqual(plain(qf.validateStrategy("dlmm", { ...goodDlmm, rangeUp: "2000" })), {});
  assert.ok(qf.validateStrategy("dlmm", { ...goodDlmm, rangeUp: "2000.5" }).rangeUp);
  assert.ok(qf.validateStrategy("dlmm", { ...goodDlmm, rangeDown: "0", rangeUp: "0" }).rangeUp);
  assert.deepEqual(plain(qf.validateStrategy("dlmm", { ...goodDlmm, rangeDown: "0", rangeUp: "50" })), {});
  assert.ok(qf.validateStrategy("dlmm", { ...goodDlmm, shape: "Zigzag", name: "x".repeat(25), solAmount: "-1" }).shape);

  const cDlmm = qf.defaultStrategies("createDlmm")[0];
  assert.equal(qf.DLMM_BASE_FEES.length, 23);
  assert.deepEqual(plain(qf.validateStrategy("createDlmm", { ...cDlmm, baseFee: "6", binStep: "300" })), {});
  assert.ok(qf.validateStrategy("createDlmm", { ...cDlmm, baseFee: "6", binStep: "100" }).binStep);
  assert.equal(qf.reconcileStrategy("createDlmm", { ...cDlmm, baseFee: "6", binStep: "100" }).binStep, "");

  const cDamm = { ...qf.defaultStrategies("createDamm")[0], collection: "Quote + Compounding", feeMode: "Time Scheduler", feeTier: "2" };
  assert.equal(qf.dammFeeTiers("Fixed").length, 6);
  assert.deepEqual([...qf.dammFeeTiers("Market Cap Scheduler")], ["1", "2", "4", "6"]);
  assert.equal(qf.reconcileStrategy("createDamm", { ...cDamm, feeMode: "Market Cap Scheduler", feeTier: "0.25" }).feeTier, "");
  assert.deepEqual([...qf.dammInitialFees(cDamm)], ["99"]);
  assert.equal(qf.reconcileStrategy("createDamm", { ...cDamm, initialFee: "50" }).initialFee, "99");
  assert.match(qf.validateStrategy("createDamm", { ...cDamm, initialFee: "50" }).initialFee, /initial fee/i);
  assert.doesNotMatch(qf.validateStrategy("createDamm", { ...cDamm, initialFee: "50" }).initialFee, /base fee/i);
  assert.deepEqual(plain(qf.validateStrategy("createDamm", { ...cDamm, initialFee: "50", collection: "Quote" })), {});
});

test("DLMM Pro: named curves, tick spacings and scheduled fees", () => {
  const pro = qf.defaultStrategies("dlmmPro")[0], named = (customShape) => qf.validateStrategy("dlmmPro", { ...pro, shape: "Custom", customShape });
  assert.deepEqual(plain(named("My ramp")), {});
  assert.ok(named("").customShape && named("x".repeat(25)).customShape && named("Wave").customShape);
  assert.ok(qf.validateStrategy("dlmmPro", { ...pro, shape: "Bid Ask" }).shape, "DLMM Pro spells it Bid-Ask");
  assert.equal(qf.proShapeName({ ...pro, shape: "Custom", customShape: "My ramp" }), "My ramp");
  assert.equal(qf.proShapeName({ ...pro, shape: "Wave", customShape: "My ramp" }), "Wave");

  const create = qf.defaultStrategies("createDlmmPro")[0];
  assert.ok(qf.validateStrategy("createDlmmPro", { ...create, tickSpacing: "100" }).tickSpacing);
  assert.equal(qf.reconcileStrategy("createDlmmPro", { ...create, baseFee: "2" }).tickSpacing, "256");
  assert.equal(qf.reconcileStrategy("createDlmmPro", { ...create, baseFee: "0.2" }).tickSpacing, "");
  assert.ok(qf.presetMatches("Volatile · Base Fee: 1% · Tick Spacing: 128", "1", "128"));
  assert.ok(!qf.presetMatches("Volatile · Base Fee: 1% · Tick Spacing: 128", "1", "28"));
  assert.ok(qf.feeMatches("1%", "1") && !qf.feeMatches("1.0093%", "1") && qf.feeMatches("1.0093%", "1", true));
  assert.ok(!qf.feeMatches("0.8034815%", "0.75", true) && !qf.feeMatches("Select", "1", true));

  // Settings saved before DLMM Pro existed gain the new lists and keep the old ones
  const old = qf.sanitizeSettings({ dlmm: [{ ...qf.defaultStrategies("dlmm")[0], name: "Mine" }] });
  assert.equal(old.dlmm[0].name, "Mine");
  assert.ok(old.dlmmPro.length && old.createDlmmPro.length);
});

test("strategyFields, hotkeys, sanitizeSettings, add/removeStrategy and qfStore maintain invariants", async () => {
  const fields = (kind, draft) => plain(qf.strategyFields(kind, draft).map((f) => f.name));
  assert.equal(qf.newStrategy("dlmm", 2).name, "Strategy 3");
  assert.deepEqual(fields("dlmm", qf.defaultStrategies("dlmm")[0]), ["name", "shape", "solAmount", "tokenPct", "rangeDown", "rangeUp", "autoStart"]);
  assert.deepEqual([...qf.strategyFields("createDlmm", { ...qf.defaultStrategies("createDlmm")[0], baseFee: "0.5" }).find((f) => f.name === "binStep").options], ["50"]);
  const dammBase = qf.defaultStrategies("createDamm")[0];
  assert.ok(!fields("createDamm", { ...dammBase, feeMode: "Fixed", collection: "Base + Quote" }).includes("compoundPct"));
  assert.ok(fields("createDamm", { ...dammBase, feeMode: "Time Scheduler", collection: "Quote + Compounding" }).includes("initialFee"));
  assert.deepEqual(fields("dlmmPro", qf.defaultStrategies("dlmmPro")[0]), ["name", "shape", "solAmount", "tokenPct", "rangeDown", "rangeUp"]);
  assert.ok(fields("dlmmPro", { ...qf.defaultStrategies("dlmmPro")[0], shape: "Custom" }).includes("customShape"));
  for (const kind of ["dlmm", "dlmmPro", "createDlmm", "createDlmmPro", "createDamm"]) {
    const draft = { ...qf.defaultStrategies(kind)[0], feeMode: "Time Scheduler", collection: "Quote + Compounding" };
    const known = Object.keys(qf.defaultStrategies(kind)[0]);
    for (const f of fields(kind, draft)) assert.ok(known.includes(f));
  }

  const hk = (p) => ({ code: "Digit1", alt: true, ctrl: false, shift: false, ...p });
  assert.equal(qf.checkHotkey(hk()), null);
  assert.equal(qf.checkHotkey(hk({ alt: false, code: "Numpad3" })), null);
  assert.ok(qf.hotkeyNote(hk({ alt: false })) && !qf.hotkeyNote(hk()));
  for (const code of ["Tab", "Enter", "Space", "Backspace", "ArrowUp", "F5"]) assert.ok(qf.checkHotkey(hk({ alt: false, code })));
  assert.ok(qf.checkHotkey(hk({ code: "KeyT" })) && qf.checkHotkey(hk({ code: "KeyE", alt: false, ctrl: true })) && qf.checkHotkey(hk(), [hk()]));
  assert.equal(qf.checkKey(hk({ code: "KeyT" })), null); assert.ok(qf.checkKey(hk({ alt: false, code: "F5" })));

  // Hotkey deduplication + per-kind independence + legacy migration + autoStart/strategy sanitization
  const defs = qf.defaultSettings();
  assert.equal("hotkeys" in defs, false);
  assert.equal(defs.dammHotkey.code, "Digit1");
  assert.equal(defs.dlmm[0].hotkey.code, "Digit1");
  assert.equal(defs.dlmm[0].autoStart, false); assert.equal(defs.dammAutoStart, false); assert.equal(defs.autoTickRisk, false);

  const mkStrategy = (name, hotkey) => ({ name, tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: false, hotkey });
  const sanDlmm = qf.sanitizeSettings({
    dlmm: [
      mkStrategy("S1", "corrupt"),
      mkStrategy("S2", defs.dlmm[0].hotkey),
      mkStrategy("S3", hk({ code: "Digit2" })),
      mkStrategy("S4", hk({ code: "Digit3" })),
      mkStrategy("S5", hk({ code: "Digit4" })),
    ],
  }).dlmm;
  assert.equal(sanDlmm[1].hotkey.code, "Digit1");
  assert.equal(new Set(sanDlmm.map((s) => s.hotkey.label)).size, 5);

  const sanNumpad = qf.sanitizeSettings({
    dlmm: [
      mkStrategy("S1", { code: "Digit1", alt: true }),
      mkStrategy("S2", { code: "Numpad1", alt: true }),
      mkStrategy("S3", { code: "Digit2", alt: true }),
      mkStrategy("S4", { code: "Digit3", alt: true }),
      mkStrategy("S5", { code: "Digit4", alt: true }),
    ],
  }).dlmm;
  assert.equal(new Set(sanNumpad.map((s) => s.hotkey.label)).size, 5);

  // Per-kind independence & legacy migration
  const indep = qf.sanitizeSettings({
    dammHotkey: { code: "KeyD", alt: true },
    dlmm: [mkStrategy("Custom", { code: "KeyQ", alt: true })],
    createDlmm: [{ ...qf.defaultStrategies("createDlmm")[0], hotkey: { code: "KeyQ", alt: true } }],
    createDamm: [{ ...qf.defaultStrategies("createDamm")[0], hotkey: { code: "Digit9", alt: true } }],
  });
  assert.deepEqual(
    [indep.dammHotkey.label, indep.dlmm[0].hotkey.label, indep.createDlmm[0].hotkey.label, indep.createDamm[0].hotkey.label],
    ["Alt + D", "Alt + Q", "Alt + Q", "Alt + 9"],
  );
  const migrated = qf.sanitizeSettings({
    hotkeys: [{ code: "KeyA", alt: true }, { code: "KeyB", alt: true }],
    dlmm: [{ name: "Old1", tokenPct: "0", solAmount: "2", rangeDown: "5", rangeUp: "5", shape: "Curve" }, { name: "Old2", tokenPct: "0", solAmount: "3", rangeDown: "5", rangeUp: "5", shape: "Spot" }],
  });
  assert.equal(migrated.dammHotkey.label, "Alt + A");
  assert.deepEqual(plain(migrated.dlmm.map((s) => s.hotkey.label)), ["Alt + A", "Alt + B"]);
  assert.equal(migrated.createDlmm[0].hotkey.label, "Alt + A");

  const oldClean = qf.sanitizeSettings({ dlmm: [{ name: "Old", tokenPct: "0", solAmount: "2", rangeDown: "5", rangeUp: "5", shape: "Curve" }], dammAutoStart: true });
  assert.deepEqual([oldClean.dlmm[0].name, oldClean.dlmm[0].autoStart, oldClean.dammAutoStart], ["Old", false, true]);
  assert.equal(qf.sanitizeSettings(null).dlmm.length, 1);

  let st = qf.defaultSettings();
  for (let i = 0; i < 9; i++) st = qf.addStrategy(st, "createDlmm");
  assert.equal(st.createDlmm.length, qf.MAX_STRATEGIES.createDlmm);
  assert.deepEqual(plain(st.createDlmm.map((s) => s.hotkey.label)), ["Alt + 1", "Alt + 2", "Alt + 3"]);
  const removedFirst = qf.removeStrategy(st, "createDlmm", 0);
  assert.deepEqual(plain(removedFirst.createDlmm.map((s) => s.hotkey.label)), ["Alt + 2", "Alt + 3"]);
  const refilled = qf.addStrategy(qf.removeStrategy(st, "createDlmm", 1), "createDlmm").createDlmm.map((s) => s.name);
  assert.equal(new Set(refilled).size, refilled.length);
  assert.equal(qf.removeStrategy(qf.defaultSettings(), "dlmm", 0).dlmm.length, 1);

  // qfStore concurrency & error isolation
  const fake = fakeStorage();
  const S = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/hotkey.js", "src/shared/store.js", "src/config.js", "src/quickfill/validate.js", "src/quickfill/defaults.js"], { extApi: { storage: fake.storage } });
  assert.equal((await S.qf.store.load()).dammPercent, "100");
  await Promise.all([S.qf.store.update((s) => ({ ...s, dammPercent: "42" })), S.qf.store.update((s) => ({ ...s, wallet: WALLET }))]);
  assert.deepEqual([fake.data[S.qf.SETTINGS_KEY].dammPercent, fake.data[S.qf.SETTINGS_KEY].wallet], ["42", WALLET]);
  await S.qf.store.update((s) => ({ ...s, dammPercent: "-5", wallet: "[1,2]", extra: "x" }));
  assert.equal("extra" in fake.data[S.qf.SETTINGS_KEY], false);
  await assert.rejects(S.qf.store.update(() => { throw new Error("boom"); }));
  await S.qf.store.update((s) => ({ ...s, dammPercent: "7" }));
  assert.equal(fake.data[S.qf.SETTINGS_KEY].dammPercent, "7");
});

test("poolSides, price math, range snap tolerance and click safety guards hold", () => {
  const side = (mint, symbol) => ({ mint, symbol });
  assert.equal(qf.poolSides({ tokenX: side(WSOL, "SOL"), tokenY: side(BONK_MINT, "BONK") }).tokenSide.symbol, "BONK");
  assert.equal(qf.poolSides({ tokenX: side(USDC, "USDC"), tokenY: side(BONK_MINT, "BONK") }, new Set([WSOL, USDC])).solSide, null);
  assert.equal(qf.poolSides({ tokenX: side(WSOL, "SOL"), tokenY: side(USDC, "USDC") }, new Set([WSOL, USDC])).tokenSide.symbol, "USDC");

  assert.equal(qf.marketPriceOf("Market Price: 1,234.5 USDC / WBTC ($1,234.5)", "USDC"), "1234.5");
  assert.equal(qf.marketPriceOf("Market Price:0.0000000325SOL/Bonk($0.00000193)", "SOL"), "0.0000000325");
  assert.equal(qf.marketPriceOf("Market Price: 516,252.31 Bonk / USDC ($0.99)", "USDC"), null, "inverted price");
  for (const none of ["Market Price: -", "Market Price: 0 SOL / JUP", "Market Price: 1.2K SOL / JUP", "Market Price: 0.0?325 SOL / JUP", ""]) assert.equal(qf.marketPriceOf(none, "SOL"), null, none);
  assert.equal(qf.priceIsNear("0.0000000325525317", "0.0000000325"), true);
  assert.equal(qf.priceIsNear("516,252.399928", "516252.31"), true);
  for (const [shown, market] of [["0.07325", "0.0000000325"], ["", "1"], ["0.5", "0.4"], ["1", null]]) assert.equal(qf.priceIsNear(shown, market), false);
  assert.equal(qf.presetMatches("Trench · Base Fee: 1% · Bin Step: 100", "1", "100"), true);
  assert.equal(qf.presetMatches("Print·Base Fee:0.2%·Bin Step:20", "0.2", "20"), true);
  for (const [fee, step] of [["1", "10"], ["0.1", "100"], ["2", "100"]]) assert.equal(qf.presetMatches("Trench · Base Fee: 1% · Bin Step: 100", fee, step), false);
  assert.equal(qf.presetMatches("Custom", "1", "100"), false);
  assert.equal(qf.applyOffset("0.00000002", "50"), "0.00000003");
  assert.equal(qf.applyOffset("1,000.5", "10"), "1100.55");
  assert.equal(qf.applyOffset("1", "99"), null);
  assert.equal(qf.sameAmount("12,345.50", "12345.5"), true);
  assert.equal(qf.sameAmount("5", "-5"), false);

  for (const [text, target, step, want] of [
    ["-10.56%", -10, 80, true], ["991.84%", 1000, 80, true], ["0%", -3, 80, false],
    ["-14%", -20, 100, false], ["-48%", -50, 400, true], ["-48%", -50, 10, false], ["-10.5%", -10, null, true], ["-12%", -10, null, false],
  ]) assert.equal(qf.rangeWithinSnap(text, target, step), want, `${text} ${target} ${step}`);

  for (const bad of ["Create Position", "Connect Wallet", "Swap", "Permanently lock my liquidity", "Ape In 0.1", "Sign", "Sign Transaction", "Custom", "Advanced Set the fee schedule, start time, and liquidity lock."]) assert.equal(qf.isForbiddenControl(bad), true);
  for (const start of ["Add Liquidity", "Add Position", "Create Position", "Deposit"]) {
    assert.equal(qf.isStartControl(start), true); assert.equal(qf.isForbiddenControl(start), true);
  }
  for (const notStart of ["Connect Wallet", "Swap", "Create Pool", "Add", "Add Liquidity and lock", ""]) assert.equal(qf.isStartControl(notStart), false);
  for (const allowed of ["Spot", "Quote + Compounding", "Market Cap Scheduler", "50%", "Market Price: 0.0000000302 SOL / Bonk ($0.1)", "Market Price: 0.1 SOL / SIGN ($1)", "Design", "Assign"]) assert.equal(qf.isForbiddenControl(allowed), false);

  // dom.safeClick refuses implicit submit buttons inside <form> and explicit type="submit"
  const Msel = loadMetAgent(
    ["src/shared/pools.js", "src/shared/solana.js", "src/shared/hotkey.js", "src/quickfill/validate.js", "src/quickfill/selectors.js"],
    { globals: { HTMLInputElement: function () {}, KeyboardEvent: function () {}, Event: function () {}, document: { querySelector: () => null, querySelectorAll: () => [] } } },
  );
  const mkBtn = ({ text = "Spot", aria = "", type = "submit", attrType = null, inForm = false } = {}) => {
    let clicked = 0;
    return {
      textContent: text, innerText: text, type,
      getAttribute: (k) => (k === "aria-label" ? aria : k === "type" ? attrType : null),
      hasAttribute: (k) => (k === "type" ? attrType != null : false),
      matches: () => false,
      closest: (s) => (s === "form" && inForm ? {} : null),
      click: () => { clicked++; },
      get clicked() { return clicked; },
    };
  };
  const implicitFormSubmit = mkBtn({ text: "Spot", type: "submit", attrType: null, inForm: true });
  assert.throws(() => Msel.qf.dom.safeClick(implicitFormSubmit), /Refused to click/);
  assert.equal(implicitFormSubmit.clicked, 0);
  const explicitSubmit = mkBtn({ text: "Go", type: "submit", attrType: "submit", inForm: false });
  assert.throws(() => Msel.qf.dom.safeClick(explicitSubmit), /Refused to click/);
  const standaloneBtn = mkBtn({ text: "Quote", type: "submit", attrType: null, inForm: false });
  Msel.qf.dom.safeClick(standaloneBtn);
  assert.equal(standaloneBtn.clicked, 1);
});
