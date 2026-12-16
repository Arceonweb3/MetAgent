import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, fakeStorage, CORE, wait, plain } from "./load.js";

const M = loadMetAgent(CORE);
const bg = loadBackground().bg;
const { solana, hotkey } = M;

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const FAKE_USDC = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const WALLET = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";

const pair = (over = {}) => ({
  chainId: "solana",
  dexId: "meteora",
  pairAddress: "PooL1111111111111111111111111111111111111111",
  labels: ["DLMM"],
  baseToken: { address: MINT, symbol: "TKN" },
  quoteToken: { address: USDC, symbol: "USDC" },
  priceUsd: "1.00",
  volume: { h24: 10_000 },
  liquidity: { usd: 5_000 },
  _meteoraData: { fee24h: 50, tvl: 5_000, binStep: 80, baseFeePct: 0.5 },
  ...over,
});

// ── Formatters, html`` & setHtml ──

test("formatters, escapeHtml and html`` handle escaping, edges, signs and rounding", () => {
  assert.equal(M.escapeHtml(`<img src=x onerror="alert(1)">'&`), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;");
  assert.equal(M.escapeHtml(null), "");
  assert.equal(M.escapeHtml(undefined), "");
  assert.equal(M.escapeHtml(25), "25");
  assert.equal(M.escapeHtml("POPCAT"), "POPCAT");
  assert.equal(M.truncateAddr(USDC), "EPjF...Dt1v");

  for (const [v, out] of [
    [1500, "$1.50K"], [2_500_000, "$2.50M"], [3_000_000_000, "$3.00B"], [null, "—"], ["", "—"], [Infinity, "—"], [-Infinity, "—"],
    [-1500, "-$1.50K"], [-12.5, "-$12.50"], [-0.005, "-<$0.01"], [-0.0001, "$0.00"], ["-3", "-$3.00"],
    [999.999, "$1.00K"], [-999.999, "-$1.00K"], [999_999.999, "$1.00M"], [999_999_999.999, "$1.00B"],
  ]) assert.equal(M.formatUSD(v), out, `formatUSD(${v})`);

  for (const [v, out] of [[0, "—"], [-1, "—"], [null, "—"], ["", "—"], [Infinity, "—"], [1.5, "1.50%"]]) assert.equal(M.formatFeeRate(v), out);
  for (const [v, out] of [[0.25000000000000006, "0.25%"], [1.0, "1%"], [0, "0%"], [null, "—"], [undefined, "—"], ["", "—"]]) assert.equal(M.formatBaseFee(v), out);
  assert.equal(M.formatPctChange(-0.02), `<span class="metagent-green">+0.0%</span>`);
  assert.equal(M.formatPctChange(Infinity), "");
  assert.equal(M.formatPctChange(-Infinity), "");

  const evil = `<img src=x onerror="alert(1)">`;
  const rendered = String(M.html`<b title="${evil}">${evil}</b>${[M.html`<i>${"a&b"}</i>`, "<u>"]}${M.rawHtml("<hr>")}${null}${false}${0}`);
  assert.equal(rendered, `<b title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</b><i>a&amp;b</i>&lt;u&gt;<hr>0`);
  assert.equal(`${M.html`<p>${"x"}</p>`}`, "<p>x</p>");

  const Md = loadMetAgent(["src/popup/discovery-view.js"]);
  assert.deepEqual([0, 999, 999.5, 999_499, 999_500, 9_994_999, 9_995_000, 999_949_999, 999_950_000].map(Md.shortUSD), [
    "$0", "$999", "$1K", "$999K", "$1.00M", "$9.99M", "$10.0M", "$999.9M", "$1.0B",
  ]);
});

// ── Solana helpers ──

test("Solana PDA derivation, base58 round-trip, public key check, and decimal formatting", async () => {
  const accounts = await solana.deriveTokenAccounts(WALLET, USDC);
  assert.deepEqual(accounts, ["9SHQTA66Ekh7ZgMnKWsjxXk6DwXku8przs45E8bcEe38", "HdHncTSeFk9foNEBum22x4NfEGrcN3W5dxd1uPXmUKkg"]);
  assert.equal(await solana.deriveTokenAccounts("nope", USDC), null);
  assert.equal(await solana.deriveTokenAccounts(WALLET, ""), null);

  assert.equal(solana.base58Encode(solana.base58Decode("112")), "112");
  for (const bad of ["0OIl", "é", ""]) assert.equal(solana.base58Decode(bad), null);
  const payload = Uint8Array.from({ length: 96 }, (_, i) => (i < 2 ? 0 : (i * 73 + 19) & 0xff));
  assert.deepEqual(Array.from(solana.base58Decode(solana.base58Encode(payload))), Array.from(payload));

  for (const [k, ok] of [[WALLET, true], [SOL, true], ["1".repeat(32), true], ["1".repeat(33), false], ["z".repeat(44), false], ["abc", false], ["5".repeat(88), false], ["é".repeat(32), false], [null, false]]) {
    assert.equal(solana.isPublicKey(k), ok);
  }
  for (const [k, onCurve] of [
    ["4Be9CvxqHW6BYiRAxW9Q3xu1ycTMWaL5z8NX4HR3ha7t", true],
    ["FVVPSei9zhTewfs4zWcq8mjoQBT1MrycFJd7L2hRZT2M", false],
    ["GBZPFRrcP8te2zYLaUomQHgS2oTs9FHQMRe9Csbf8fLd", false],
    ["5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1", false],
    ["1nc1nerator11111111111111111111111111111111", false],
    ["not-a-key", false],
    [null, false],
  ]) {
    assert.equal(solana.isOnCurveAddress(k), onCurve, String(k));
  }

  const acct = { data: { parsed: { info: { tokenAmount: { amount: "561397867", decimals: 6 } } } } };
  assert.equal(solana.parseTokenAccounts([acct, null]).raw, "561397867");
  assert.equal(solana.parseTokenAccounts([null, acct]).decimals, 6);
  assert.equal(solana.parseTokenAccounts([null, null]).raw, "0");
  assert.equal(solana.parseTokenAccounts("bad"), null);

  for (const [raw, pct, out] of [
    ["1000", "100", "1000"], ["1000", "50", "500"], ["1001", "50", "500"], ["3", "33.33", "0"], ["1000", "0", "0"],
    ["123456789012345678901", "100", "123456789012345678901"], ["123456789012345678901", "50", "61728394506172839450"],
    ["1000", "-5", "0"], ["1000", "1e5", "0"], ["abc", "50", "0"],
  ]) assert.equal(solana.percentOfRaw(raw, pct), out);

  for (const [raw, dec, out] of [["561397867", 6, "561.397867"], ["500000", 6, "0.5"], ["1000000", 6, "1"], ["5", 9, "0.000000005"], ["42", 0, "42"]]) {
    assert.equal(solana.rawToDecimal(raw, dec), out);
  }
});

// ── Hotkeys ──

test("hotkeys handle defaults, conflicts, numpad overlap, labels, events, and non-QWERTY layouts", () => {
  const hk = M.defaultHotkeys.openSettings;
  assert.equal(hk.code, "KeyS"); assert.equal(hk.alt, true); assert.equal(hk.label, "Alt + S");
  assert.equal(M.state.hotkeys.openSettings.code, "KeyS");
  assert.deepEqual({ ...hotkey.findConflicts(M.defaultHotkeys) }, {});

  const draft = plain(M.defaultHotkeys);
  draft.openSettings = { ...draft.openSettings, code: "KeyF", keyChar: "F" };
  assert.equal(hotkey.findConflicts(draft).openSettings, "toggleFilter");
  assert.equal(hotkey.findConflicts(draft).toggleFilter, "openSettings");
  draft.openSettings.shift = true;
  assert.equal(hotkey.findConflicts(draft).openSettings, undefined);

  const digit1 = hotkey.fromStored({ code: "Digit1", alt: true }), numpad1 = hotkey.fromStored({ code: "Numpad1", alt: true });
  assert.equal(hotkey.matches({ code: "Numpad1", key: "1", altKey: true }, digit1), true);
  assert.equal(hotkey.matches({ code: "Digit1", key: "1", altKey: true }, numpad1), true);
  assert.equal(hotkey.same(digit1, numpad1), true);
  assert.equal(hotkey.same(digit1, hotkey.fromStored({ code: "Digit2", alt: true })), false);

  const slash = hotkey.fromStored({ code: "Slash", keyChar: "/", alt: true });
  const numDiv = hotkey.fromStored({ code: "NumpadDivide", alt: true });
  assert.equal(hotkey.same(slash, numDiv), true);
  assert.equal(hotkey.matches({ code: "NumpadDivide", key: "/", altKey: true }, slash), true);
  assert.equal(hotkey.isValidHotkey({ code: "KeyA", alt: false, ctrl: false }), true);
  assert.equal(hotkey.isValidHotkey({ code: "Slash", alt: false, ctrl: false }), false);
  assert.equal(hotkey.isValidHotkey({ code: "AltLeft", alt: true, ctrl: false }), false);

  assert.equal(hotkey.label({ code: "KeyM", alt: true, ctrl: true, shift: true }), "Ctrl + Alt + Shift + M");
  assert.equal(hotkey.label({ code: "Numpad3", ctrl: true }), "Ctrl + 3");
  assert.equal(hotkey.label({ code: "Slash", keyChar: "/", alt: true }), "Alt + /");

  assert.deepEqual({ ...hotkey.fromEvent({ code: "KeyK", key: "k", metaKey: true, shiftKey: true }) },
    { code: "KeyK", keyChar: "K", alt: false, ctrl: true, shift: true, label: "Ctrl + Shift + K" });
  assert.equal(hotkey.fromEvent({ code: "F2", key: "F2" }).keyChar, "F2");
  assert.equal(hotkey.fromEvent({ code: "Enter", key: "\n" }).keyChar, "");

  const altF = { code: "KeyF", keyChar: "F", alt: true, ctrl: false, shift: false };
  assert.equal(hotkey.matches({ code: "KeyY", key: "f", altKey: true }, altF), true);
  assert.equal(hotkey.matches({ code: "KeyF", key: "f", altKey: true, shiftKey: true }, altF), false);
  assert.equal(hotkey.matches({ code: "Digit2", key: "@", altKey: true }, { code: "Digit2", keyChar: "", alt: true }), true);
  assert.equal(hotkey.matches({ code: "KeyA" }, null), false);

  // QWERTZ KeyY ("z") & macOS Alt+M ("µ")
  const restoredZ = hotkey.fromStored(hotkey.fromEvent({ code: "KeyY", key: "z", ctrlKey: true }));
  assert.equal(restoredZ.label, "Ctrl + Z");
  assert.equal(hotkey.matches({ code: "KeyY", key: "z", ctrlKey: true }, restoredZ), true);
  assert.equal(hotkey.matches({ code: "KeyZ", key: "y", ctrlKey: true }, restoredZ), false);
  const defaultY = hotkey.fromStored({ code: "KeyY", ctrl: true });
  assert.equal(hotkey.matches({ code: "KeyZ", key: "y", ctrlKey: true }, defaultY), true);
  assert.equal(hotkey.matches({ code: "KeyY", key: "z", ctrlKey: true }, defaultY), false);
  assert.equal(hotkey.matches({ code: "KeyM", key: "µ", altKey: true }, hotkey.fromStored({ code: "KeyM", alt: true })), true);
});

// ── createStore & Hotkey Storage ──

test("createStore queues updates, validates, persists false, tolerates failures, and saves hotkeys safely", async () => {
  const fake = fakeStorage({ n: "<b>bad</b>" });
  const Ms = loadMetAgent(["src/shared/store.js"], { extApi: fake });
  const store = Ms.createStore("n", { sanitize: (v) => (Number.isInteger(v) && v >= 0 ? v : 0) });
  assert.equal(await store.load(), 0);
  const res = await Promise.all(Array.from({ length: 10 }, () => store.update((n) => n + 1)));
  assert.deepEqual(res, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  let writes = 0;
  const origSet = fake.storage.local.set;
  fake.storage.local.set = (...a) => { writes++; return origSet(...a); };
  assert.equal(await store.update(() => Ms.NO_CHANGE), 10);
  assert.equal(writes, 0);
  await assert.rejects(store.update(() => { throw new Error("boom"); }));
  assert.equal(await store.update((n) => n + 1), 11);

  const seen = [];
  store.watch((n) => seen.push(n));
  await store.set(-5);
  await origSet({ n: "junk" });
  assert.deepEqual(seen, [0, 0]);

  const boolFake = fakeStorage({ flag: true });
  const flagStore = loadMetAgent(["src/shared/store.js"], { extApi: boolFake }).createStore("flag", { sanitize: (v) => (typeof v === "boolean" ? v : true) });
  assert.equal(await flagStore.set(false), false);
  assert.equal(await flagStore.load(), false);

  const broken = loadMetAgent(["src/shared/store.js"], { extApi: { storage: { local: { get() { throw new Error("gone"); } } } } });
  assert.equal(await broken.createStore("n", { sanitize: (v) => v ?? 7 }).load(), 7);

  const HOTKEY_FILES = [...CORE, "src/widget/controls.js"];
  const hkFake = fakeStorage();
  const Mh = loadMetAgent(HOTKEY_FILES, { extApi: hkFake });
  const clean = Mh.sanitizeHotkeys({ toggleWidget: { code: "KeyK", keyChar: "K", ctrl: true, alt: true, name: "<img onerror=1>", desc: "x", label: "x" }, toggleFilter: { code: "Key F!" }, openSettings: "x" });
  assert.equal(clean.toggleWidget.label, "Ctrl + Alt + K");
  assert.equal(clean.toggleWidget.name, Mh.defaultHotkeys.toggleWidget.name);
  assert.deepEqual(plain(clean.toggleFilter), plain(Mh.defaultHotkeys.toggleFilter));
  assert.deepEqual(plain(Mh.sanitizeHotkeys(undefined)), plain(Mh.defaultHotkeys));
  const deduped = Mh.sanitizeHotkeys({
    toggleWidget: { code: "Slash", keyChar: "/", alt: false, ctrl: false },
    toggleFilter: { code: "KeyR", keyChar: "R", alt: true },
    openSettings: { code: "KeyR", keyChar: "R", alt: true },
    copyTopPool: { code: Mh.defaultHotkeys.openTop1Pool.code, keyChar: Mh.defaultHotkeys.openTop1Pool.keyChar, alt: true },
    openTop1Pool: { code: Mh.defaultHotkeys.copyTopPool.code, keyChar: Mh.defaultHotkeys.copyTopPool.keyChar, alt: true },
  });
  assert.equal(deduped.toggleWidget.code, Mh.defaultHotkeys.toggleWidget.code);
  assert.equal(deduped.openSettings.code, "KeyR");
  assert.equal(deduped.toggleFilter.code, Mh.defaultHotkeys.toggleFilter.code);
  assert.equal(deduped.copyTopPool.code, Mh.defaultHotkeys.openTop1Pool.code);
  assert.equal(deduped.openTop1Pool.code, Mh.defaultHotkeys.copyTopPool.code);
  assert.deepEqual({ ...hotkey.findConflicts(deduped) }, {});

  const changed = { ...Mh.state.hotkeys, copyTopPool: { ...Mh.state.hotkeys.copyTopPool, code: "KeyX", keyChar: "X" } };
  assert.equal(await Mh.saveHotkeys(changed), true);
  const Mh2 = loadMetAgent(HOTKEY_FILES, { extApi: hkFake });
  await Mh2.loadSavedHotkeys();
  assert.equal(Mh2.state.hotkeys.copyTopPool.label, "Alt + X");

  const Mfail = loadMetAgent(HOTKEY_FILES, { extApi: { storage: { local: { get: async () => ({}), set: async () => { throw new Error("quota"); }, remove: async () => {} }, onChanged: { addListener() {} } } } });
  const prev = Mfail.state.hotkeys.copyTopPool.code;
  assert.equal(await Mfail.saveHotkeys({ ...Mfail.state.hotkeys, copyTopPool: { ...Mfail.state.hotkeys.copyTopPool, code: "KeyZ", keyChar: "Z" } }), false);
  assert.equal(Mfail.state.hotkeys.copyTopPool.code, prev);
});

// ── UI helpers & Title Blink ──

test("setHtml validates inputs, flashLabel restores markup/styles, copyText and title blink clean up", async () => {
  const el = { innerHTML: "before" };
  M.setHtml(el, M.html`<b>${"<i>"}</b>`);
  assert.equal(el.innerHTML, "<b>&lt;i&gt;</b>");
  M.setHtml(el, M.rawHtml("<svg></svg>"));
  assert.equal(el.innerHTML, "<svg></svg>");
  el.innerHTML = "before";
  for (const bad of ["<img src=x onerror=1>", null, undefined, { markup: "<b></b>" }]) assert.throws(() => M.setHtml(el, bad), { name: "TypeError" });
  assert.equal(el.innerHTML, "before");

  const fakeEl = (html, style = null) => {
    const attrs = style == null ? {} : { style };
    return {
      innerHTML: html, attrs,
      set textContent(v) { this.innerHTML = v; }, get textContent() { return this.innerHTML; },
      get childNodes() { const markup = this.innerHTML; return [{ markup, cloneNode() { return this; } }]; },
      replaceChildren(...nodes) { this.innerHTML = nodes.map((n) => n.markup).join(""); },
      getAttribute: (k) => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; },
    };
  };

  const flashEl = M; // Wait — flashLabel lives in ui/helpers.js
  const Mh = loadMetAgent(["src/config.js", "src/ui/helpers.js"]);
  const e1 = fakeEl("<span>7xKX</span>", "color: grey");
  Mh.flashLabel(e1, (n) => { n.textContent = "Copied"; n.setAttribute("style", "color: green"); }, 20);
  await wait(8);
  Mh.flashLabel(e1, "Copied", 20);
  await wait(35);
  assert.equal(e1.innerHTML, "<span>7xKX</span>");
  assert.equal(e1.getAttribute("style"), "color: grey");

  const e2 = fakeEl("x");
  Mh.flashLabel(e2, (n) => n.setAttribute("style", "font-weight: bold"), 10);
  await wait(25);
  assert.equal(e2.getAttribute("style"), null);

  // Title blink + auto-stop timer cleanup
  const listeners = {}, timeouts = new Map();
  let nextId = 1, tick = null;
  const doc = { title: "Token A | Site", hidden: true, addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: (t) => { delete listeners[t]; } };
  const Mb = loadMetAgent(["src/widget/controls.js"], { globals: {
    document: doc, setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => { tick = null; },
    setTimeout: (fn) => { const id = nextId++; timeouts.set(id, fn); return id; }, clearTimeout: (id) => timeouts.delete(id),
  } });
  Mb.startTitleBlink(); tick(); assert.equal(doc.title, "(1) Pool Found!");
  doc.title = "Token B | Site"; tick(); tick(); assert.equal(doc.title, "(1) Pool Found!");
  Mb.startTitleBlink();
  assert.ok(tick != null);
  doc.hidden = false;
  listeners.click();
  Mb.startTitleBlink();
  assert.ok(tick != null && timeouts.size === 1);
  const firstTimer = [...timeouts.keys()][0];
  listeners.click();
  assert.equal(timeouts.has(firstTimer), false);

  assert.equal(await loadMetAgent(["src/ui/helpers.js"], { globals: { navigator: {} } }).copyText("hi"), false);
});

// ── URL extraction, chain detection & validation ──

test("URL extraction and chain/kind detection handle all supported DEXes and reject non-Solana/wallets/sigs", () => {
  const PUMP = "2T56GBrvcyeWWyhUAzsTFW4AcFag1nr7xyzrtZn7pump";
  const SIG = `${MINT}${MINT}`;
  for (const [k, ok] of [[MINT, true], [USDC, true], [`0${MINT.slice(1)}`, false], [`O${MINT.slice(1)}`, false], [`l${MINT.slice(1)}`, false], ["1".repeat(32), false], ["1".repeat(33), false], ["z".repeat(44), false], ["abc", false], ["0x52908400098527886E0F7030069857D2E4169EE7", false]]) {
    assert.equal(M.isValidSolanaAddress(k), ok, k);
  }

  const goodUrls = {
    [`https://dexscreener.com/solana/${MINT}`]: [MINT],
    [`https://dexscreener.com/solana/5mxppt9pftdyk624qq5lxbw1hfgr4ycqeafudkmtkyvy`]: ["5mxppt9pftdyk624qq5lxbw1hfgr4ycqeafudkmtkyvy"],
    [`https://gmgn.ai/sol/token/${MINT}`]: [MINT],
    [`https://gmgn.ai/sol/token/solscan_${PUMP}?utm_source=solscan`]: [PUMP],
    [`https://axiom.trade/t/${MINT}`]: [MINT],
    [`https://axiom.trade/token/${PUMP}?chain=sol`]: [PUMP],
    [`https://axiom.trade/meme/${MINT}?chain=sol`]: [MINT],
    [`https://pump.fun/coin/${PUMP}?signup=1`]: [PUMP],
    [`https://jup.ag/swap?inputMint=${MINT}`]: [MINT],
    [`https://jup.ag/?sell=${USDC}&buy=${PUMP}`]: [PUMP, USDC],
    [`https://fomo.family/tokens/solana/${MINT}?r=BundleUponYou`]: [MINT],
    [`https://titan.exchange/pro?type=1&${MINT}-${SOL}`]: [MINT],
    [`https://titan.exchange/pro?type=1&${USDC}-${SOL}`]: [USDC],
    [`https://birdeyeterminal.com/solana/supercharts/${PUMP}`]: [PUMP],
    [`https://photon-sol.tinyastro.io/en/r/solscanofficial/${PUMP}`]: [PUMP],
    [`https://www.defined.fi/token/sol/${PUMP}`]: [PUMP],
    [`https://www.dextools.io/app/en/solana/pair-explorer/${PUMP}`]: [PUMP],
    [`https://solscan.io/token/${PUMP}`]: [PUMP],
    [`https://raydium.io/swap/?inputMint=${PUMP}&outputMint=${USDC}`]: [PUMP, USDC],
    [`https://neo.bullx.io/terminal?chainId=1399811149&address=${MINT}`]: [MINT],
    [`https://example.com/anything/${MINT}`]: [MINT],
  };
  for (const [url, expected] of Object.entries(goodUrls)) {
    assert.deepEqual([...loadMetAgent(CORE, { url }).extractAddressesFromURL()], expected, url);
  }

  for (const url of [
    "https://dexscreener.com/bsc/0x13b86fcf85c9c8f5c36593822d216b8893c25450",
    "https://dexscreener.com/base",
    `https://birdeye.so/tron/token/${MINT}`,
    `https://axiom.trade/token/${MINT}?chain=eth`,
    `https://neo.bullx.io/terminal?chainId=1&address=${MINT}`,
    "https://gmgn.ai/tron/token/TXL6rJbvmjD46zeN1JssfgxvSo99qC8MRT",
    `https://gmgn.ai/sol/address/${WALLET}`,
    `https://solscan.io/account/${WALLET}`,
    `https://axiom.trade/portfolio?wallet=${WALLET}`,
    `https://dexscreener.com/solana/${SOL.toLowerCase()}`,
    `https://dexscreener.com/solana/${SIG}`,
    `https://raydium.io/tx/${SIG}`,
    "not a valid url :::",
  ]) assert.deepEqual([...M.extractAddressesFromURL(url)], [], url);

  assert.equal(loadMetAgent(CORE, { url: "https://dexscreener.com/bsc/0x13b86fcf85c9c8f5c36593822d216b8893c25450" }).detectOtherChain(), "bsc");
  assert.equal(loadMetAgent(CORE, { url: "https://notdexscreener.com/bsc/0x13b86fcf85c9c8f5c36593822d216b8893c25450" }).detectOtherChain(), null);
  assert.equal(M.extractWalletFromURL(`https://gmgn.ai.evil.com/sol/address/${MINT}`), null);
  assert.equal(M.detectAddressKindFromURL(PUMP, `https://birdeyeterminal.com/solana/token/${PUMP}`), "mint");
  assert.equal(M.detectAddressKindFromURL(PUMP, `https://gmgn.ai/sol/token/solscan_${PUMP}`), "mint");
  assert.equal(M.detectAddressKindFromURL(MINT, `https://www.dextools.io/app/en/solana/pair-explorer/${MINT}`), "pair");
  assert.equal(M.detectAddressKindFromURL("5mxppt9pftdyk624qq5lxbw1hfgr4ycqeafudkmtkyvy", "https://dexscreener.com/solana/5mxppt9pftdyk624qq5lxbw1hfgr4ycqeafudkmtkyvy"), "pair");
  assert.equal(M.detectAddressKindFromURL(MINT, `https://dexscreener.com/solana/${MINT}`), "unknown");
  assert.equal(M.detectAddressKindFromURL(MINT, "not a valid url :::"), "unknown");

  const C = loadMetAgent(CORE, { url: "https://gmgn.ai/" });
  assert.deepEqual([...C.extractAddressesFromURL()], []);
  assert.deepEqual([...C.extractAddressesFromURL(`https://gmgn.ai/sol/token/${MINT}`)], [MINT]);
});

// ── Pools, Pricing, Filters & Quotes ──

test("pool classification, quote sets, pricing, normalization, and filters work end-to-end", () => {
  assert.equal(M.classifyPoolType({ labels: ["DLMM"] }), "DLMM");
  assert.equal(M.classifyPoolType({ labels: ["DYN2"] }), "DAMM v2");
  assert.equal(M.classifyPoolType({ labels: ["DYN"] }), null);
  const pro = { chainId: "solana", dexId: "meteora", labels: ["DLMM Pro"] };
  assert.equal(M.isDlmmPro(pro), true);
  assert.equal(M.classifyPoolType(pro), "DLMM Pro");
  assert.equal(M.isSupportedMeteoraPair(pro), true);
  assert.equal(M.isShownPool(pro), true);
  assert.equal(M.meteoraPoolUrl("DLMM Pro", MINT), `https://app.meteora.ag/dlmm-pro/${MINT}`);
  assert.equal(M.isMeteoraPoolUrl(`https://app.meteora.ag/dlmm-pro/${MINT}`), true);
  assert.equal(M.isSupportedMeteoraPair({ chainId: "solana", dexId: "meteora", labels: [] }), true);

  const EURC = "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr";
  assert.equal(M.TRUSTED_QUOTE_MINTS.size, 11);
  assert.deepEqual([...M.SOL_MINTS_LOWER], [SOL.toLowerCase()]);
  assert.equal(M.PRICE_GAP_WARN_PCT, 10);
  assert.equal(M.PRICE_GAP_CRITICAL_PCT, 20);
  assert.equal(M.isTrustedQuotePool({ baseToken: { address: MINT }, quoteToken: { address: USDC } }, MINT), true);
  assert.equal(M.isTrustedQuotePool({ baseToken: { address: MINT }, quoteToken: { address: FAKE_USDC } }, MINT), false);
  for (const stable of ["2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"]) {
    assert.equal(M.tokenUsdPrice({ baseToken: { address: MINT }, quoteToken: { address: stable }, priceNative: "0.02" }, MINT), 0.02);
    assert.equal(bg.meteoraPoolUsdPrice({ current_price: "0.02", token_x: { address: MINT }, token_y: { address: stable } }, MINT).poolUsdPrice, 0.02);
  }
  assert.equal(M.tokenUsdPrice({ baseToken: { address: MINT }, quoteToken: { address: EURC }, priceNative: "0.02" }, MINT), null);

  assert.equal(M.tokenUsdPrice({ baseToken: { address: "Other" }, quoteToken: { address: MINT }, priceUsd: "2.00", priceNative: "100.0" }, MINT), 0.02);
  assert.equal(M.tokenUsdPrice({ baseToken: { address: "Other" }, quoteToken: { address: MINT }, priceUsd: "2.00", priceNative: "0" }, MINT), null);
  assert.equal(M.tokenUsdPrice({ baseToken: { address: MINT }, quoteToken: { address: SOL }, priceUsd: null, priceNative: "0.0005" }, MINT, 200), 0.10);
  assert.equal(bg.meteoraPoolUsdPrice({ current_price: 0, token_x: { address: MINT, price: 0.01 }, token_y: { address: SOL, price: 100 } }, MINT).poolUsdPrice, null);
  assert.ok(Math.abs(bg.meteoraPoolUsdPrice({ current_price: 10_000, token_x: { address: SOL, price: 100 }, token_y: { address: MINT, price: 0.01 } }, MINT).poolUsdPrice - 0.01) < 1e-9);

  const p = M.normalizePair(pair(), MINT, 1.0);
  assert.equal(p.fee24hPct, 1); assert.equal(p.apr, 365); assert.equal(p.priceWarning, "none");
  assert.equal(M.normalizePair(pair({ priceUsd: "1.15" }), MINT, 1.0).priceWarning, "mild");
  assert.equal(M.normalizePair(pair({ priceUsd: "1.25" }), MINT, 1.0).priceWarning, "severe");
  assert.equal(M.normalizePair(pair({ priceUsd: "0.00000001", _meteoraData: { fee24h: 50, tvl: 5_000, poolUsdPrice: 0.002, tokenOracleUsd: 0.002 } }), MINT, 0.002).priceWarning, "none");
  assert.equal(M.normalizePair(pair({ priceUsd: "0.002", _fromMeteoraSearch: true, _meteoraData: { fee24h: 200, tvl: 8_000, poolUsdPrice: 0.002, tokenOracleUsd: 0.002 } }), MINT, 0.001).priceWarning, "none");
  assert.equal(M.normalizePair(pair({ priceUsd: "0.00024", liquidity: { usd: 0 }, _meteoraData: { tvl: 0, poolUsdPrice: 0.00024, tokenOracleUsd: 0.001 } }), MINT, 0.001).priceWarning, "severe");
  assert.equal(M.normalizePair(pair({ liquidity: { usd: 494 }, _meteoraData: { tvl: 0, fee24h: 169 } }), MINT, 0.0002).fee24hPct, null);

  const payloadOut = M.normalizePoolsPayload({
    tokenMint: MINT, solPrice: 200, benchmarkPrice: 0.2,
    allPairs: [pair({ quoteToken: { address: SOL, symbol: "SOL" }, priceUsd: null, priceNative: "0.001" }), pair({ labels: ["DYN"] })],
    rugTelemetry: { mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false } },
  });
  assert.equal(payloadOut.pools.length, 1);
  assert.equal(payloadOut.rugCheck?.status, "safe");
  assert.equal(M.normalizePoolsPayload({ tokenMint: MINT, allPairs: [], rugTelemetry: { mintMeta: { exists: false } } }).rugCheck, null);

  // On-chain pool name order (SOL / AAPLCAT)
  const [{ pair: searched }] = bg.searchPairs({ data: [{ address: "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf", current_price: 1000, tvl: 500, token_x: { address: SOL, symbol: "SOL", price: 1 }, token_y: { address: MINT, symbol: "AAPLCAT", price: 0.001 } }] }, "DLMM", MINT);
  assert.equal(M.normalizePair(searched, MINT, 0.001).name, "SOL / AAPLCAT");
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [searched]).name, "SOL / AAPLCAT");

  // SOL price & filter state
  assert.equal(M.solUsdPriceFromPairs([{ baseToken: { address: SOL }, quoteToken: { address: USDC }, priceUsd: "180.5", liquidity: { usd: 500_000 } }]), 180.5);
  const Mx = loadMetAgent(CORE);
  Mx.state.cachedAllPools = [
    { type: "DLMM", volume24h: 1000, fee24h: 9, tvl: 5000, priceWarning: "none", feeTierPct: 0.25000001, isTrustedQuote: true },
    { type: "DAMM v2", volume24h: 500, fee24h: 1, tvl: 5000, priceWarning: "none", feeTierPct: 1, isTrustedQuote: true },
    { type: "DLMM", volume24h: 300, fee24h: 5, tvl: 5000, priceWarning: "severe", feeTierPct: 1, isTrustedQuote: false },
  ];
  Mx.state.filterState.poolType = "dlmm";
  Mx.state.draftFilterState = Mx.cloneFilterState(Mx.state.filterState);
  Mx.resetDraftFilterState();
  assert.equal(Mx.state.draftFilterState.poolType, "all");
  assert.equal(Mx.state.filterState.poolType, "dlmm");
  Mx.state.filterState = { ...Mx.defaultFilterState, poolType: "dlmm", baseFees: ["0.25"], onlyTrustedQuotes: true };
  assert.deepEqual(Mx.getFilteredAndSortedPools().map((x) => x.feeTierPct), [0.25000001]);
  Mx.state.filterState = { ...Mx.defaultFilterState, onlyTrustedQuotes: false };
  assert.equal(Mx.visiblePools().length, 3);
  assert.deepEqual(Mx.poolsForFilterType([{ type: "DLMM" }, { type: "DLMM Pro" }, { type: "DAMM v2" }], "dlmmPro").map((x) => x.type), ["DLMM Pro"]);
});

// ── Messaging (ask / tell) & hedgedFirst ──

test("protocol ask/tell handle replies, errors, timeouts, and tell never leaves unhandled rejections", async () => {
  const send = (fn) => loadMetAgent(["src/scan/payload.js"], { extApi: { runtime: { id: "test", sendMessage: fn } } });
  const sent = [];
  const A = send(async (m, ...rest) => { sent.push([m, rest.length]); return { success: true, data: { pools: [] } }; });
  assert.deepEqual(plain(await A.fetchPoolsViaBackground(MINT, { addressKind: "mint" })), { pools: [] });
  assert.equal(sent[0][1], 0);
  assert.equal(sent[0][0].type, A.MSG.FETCH_POOLS);
  assert.equal(sent[0][0].fast, true);

  await assert.rejects(send(async () => ({ success: false, error: "Rate limited" })).fetchPoolsViaBackground(MINT), /Rate limited/);
  await assert.rejects(send(async () => undefined).fetchPoolsViaBackground(MINT), /No response/);
  await assert.rejects(send(() => { throw new Error("Extension context invalidated."); }).fetchPoolsViaBackground(MINT), /context invalidated/);
  await assert.rejects(send(() => new Promise(() => {})).ask({ type: A.MSG.PING }, { timeoutMs: 20 }), /timed out/);

  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  send(async () => { throw new Error("Could not establish connection."); }).tell({ type: A.MSG.CHECK_NOW });
  await wait(10);
  process.off("unhandledRejection", onUnhandled);
  assert.deepEqual(unhandled, []);
});

test("hedgedFirst races RPCs properly and handles immediate failures and empty lists", async () => {
  const starter = (v, ms, log, name) => (sig) => {
    log.push(`start ${name}`);
    sig.addEventListener("abort", () => log.push(`abort ${name}`));
    return new Promise((r) => setTimeout(() => r(v), ms));
  };
  const log1 = [];
  assert.equal(await bg.hedgedFirst([starter("a", 5, log1, "a"), starter("b", 5, log1, "b")], 50), "a");
  assert.deepEqual(log1, ["start a", "abort a"]);

  const log2 = [];
  assert.equal(await bg.hedgedFirst([starter("a", 200, log2, "a"), starter("b", 5, log2, "b")], 20), "b");
  assert.ok(log2.includes("start b") && log2.includes("abort a"));

  const t0 = Date.now();
  assert.equal(await bg.hedgedFirst([() => Promise.reject(new Error("down")), starter("b", 5, [], "b")], 1000), "b");
  assert.ok(Date.now() - t0 < 500);
  assert.equal(await bg.hedgedFirst([starter(null, 5, [], "a"), starter(null, 5, [], "b")], 1), null);
  assert.equal(await bg.hedgedFirst([], 1), null);
});
