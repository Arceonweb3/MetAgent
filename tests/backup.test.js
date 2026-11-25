import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, CORE, quickFillBackup } from "./load.js";

const M = loadMetAgent([...CORE, "src/theme.js", "src/shared/solana.js", "src/quickfill/validate.js", "src/quickfill/defaults.js", "src/settings/backup.js"]);
const { backup, qf } = M;

test("colour preset round-trips; missing or unknown presets leave the current one", () => {
  assert.equal(backup.parse(backup.build({ ...parts(), theme: "midnight" })).theme, "midnight");
  const noTheme = file();
  delete noTheme.theme;
  const old = backup.parse(JSON.stringify(noTheme));
  assert.equal(old.error, undefined);
  assert.equal("theme" in old, false);
  const odd = backup.parse(JSON.stringify({ ...file(), theme: "<b>x</b>" }));
  assert.equal(odd.error, undefined);
  assert.equal("theme" in odd, false);
  assert.equal(file({ ...parts(), theme: "nope" }).theme, "default");
});

test("window corner round-trips; missing or unknown corners leave the current one", () => {
  assert.equal(backup.parse(backup.build({ ...parts(), corner: "top-left" })).corner, "top-left");
  const noCorner = file();
  delete noCorner.corner;
  const old = backup.parse(JSON.stringify(noCorner));
  assert.equal(old.error, undefined);
  assert.equal("corner" in old, false);
  const odd = backup.parse(JSON.stringify({ ...file(), corner: "middle" }));
  assert.equal(odd.error, undefined);
  assert.equal("corner" in odd, false);
  assert.equal(file({ ...parts(), corner: "nope" }).corner, "bottom-right");
});

// Fake token in the valid shape (not a real bot)
const TOKEN = "123456789:FAKE_test_token_not_a_real_bot";
const parts = () => ({
  quickfill: qf.defaultSettings(),
  hotkeys: JSON.parse(JSON.stringify(M.defaultHotkeys)),
  telegram: { token: TOKEN, chatId: "-1001234567890", enabled: true },
});
const file = (p = parts()) => JSON.parse(backup.build(p));

test("backup round-trips Quick Fill, main window hotkeys and Telegram", () => {
  const p = parts();
  p.hotkeys.toggleWidget = { ...p.hotkeys.toggleWidget, code: "KeyK", keyChar: "K", ctrl: true };
  p.quickfill.wallet = "";
  const result = backup.parse(backup.build(p));
  assert.equal(result.error, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(result.quickfill)), JSON.parse(JSON.stringify(qf.sanitizeSettings(p.quickfill))));
  assert.equal(result.hotkeys.toggleWidget.code, "KeyK");
  assert.equal(result.hotkeys.toggleWidget.label, "Ctrl + Alt + K");
  assert.equal(result.hotkeys.toggleWidget.name, "Toggle Widget");
  assert.deepEqual({ ...result.telegram }, p.telegram);
});

test("backup without Telegram set up still round-trips", () => {
  const p = parts();
  p.telegram = { token: "", chatId: "", enabled: true };
  const result = backup.parse(backup.build(p));
  assert.equal(result.error, undefined);
  assert.deepEqual({ ...result.telegram }, { token: "", chatId: "", enabled: true });
});

test("old Quick Fill-only file imports without hotkeys or Telegram", () => {
  const result = backup.parse(quickFillBackup(qf, qf.defaultSettings()));
  assert.equal(result.error, undefined);
  assert.ok(result.quickfill);
  assert.equal(result.hotkeys, undefined);
  assert.equal(result.telegram, undefined);
});

test("names, descriptions and labels come from the defaults, not the file", () => {
  const f = file();
  f.hotkeys.openSettings = { code: "KeyS", keyChar: "<img>", alt: true, name: "<b>x</b>", label: "<script>" };
  const { hotkeys } = backup.parse(JSON.stringify(f));
  assert.equal(hotkeys.openSettings.name, M.defaultHotkeys.openSettings.name);
  assert.equal(hotkeys.openSettings.keyChar, "S");
  assert.equal(hotkeys.openSettings.label, "Alt + S");
});

test("invalid files are rejected as a whole", () => {
  const cases = [
    ["not json", "{"],
    ["wrong format", JSON.stringify({ ...file(), format: "other" })],
    ["future version", JSON.stringify({ ...file(), version: 4 })],
    ["missing hotkey", (() => { const f = file(); delete f.hotkeys.copyTopPool; return JSON.stringify(f); })()],
    ["bad key code", (() => { const f = file(); f.hotkeys.copyTopPool.code = "Key C"; return JSON.stringify(f); })()],
    ["conflicting hotkeys", (() => { const f = file(); f.hotkeys.copyTopPool = { ...f.hotkeys.toggleWidget }; return JSON.stringify(f); })()],
    ["bad chat id", (() => { const f = file(); f.telegram.chatId = "abc def"; return JSON.stringify(f); })()],
    ["missing enabled", (() => { const f = file(); delete f.telegram.enabled; return JSON.stringify(f); })()],
    ["missing quickfill", (() => { const f = file(); delete f.quickfill; return JSON.stringify(f); })()],
    ["bad strategy", (() => { const f = file(); f.quickfill.dlmm = []; return JSON.stringify(f); })()],
  ];
  for (const [name, text] of cases) {
    const result = backup.parse(text);
    assert.ok(result.error, name);
    assert.equal(result.quickfill, undefined, name);
  }
});

test("an invalid token is rejected without echoing it", () => {
  const f = file();
  f.telegram.token = "not-a-token/../../secret";
  const result = backup.parse(JSON.stringify(f));
  assert.ok(result.error);
  assert.ok(!result.error.includes("secret"));
});

// Fake Discord credentials in the valid shapes (not a real bot)
const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const DC_USER = "123456789012345678";

test("backup round-trips Discord; a file from before Discord leaves it as it is", () => {
  const p = { ...parts(), discord: { token: DC_TOKEN, userId: DC_USER, enabled: false } };
  const result = backup.parse(backup.build(p));
  assert.equal(result.error, undefined);
  assert.deepEqual({ ...result.discord }, p.discord);

  const before = file();
  delete before.discord;
  const old = backup.parse(JSON.stringify(before));
  assert.equal(old.error, undefined);
  assert.equal("discord" in old, false, "missing = untouched");
  assert.ok(old.telegram);

  // Not set up: exported empty, still valid
  assert.deepEqual({ ...backup.parse(backup.build(parts())).discord }, { token: "", userId: "", enabled: true });
});

test("invalid Discord settings are rejected as a whole, without echoing the value", () => {
  const withDiscord = (dc) => { const f = file(); f.discord = dc; return JSON.stringify(f); };
  const cases = [
    ["not an object", withDiscord("x")],
    ["bad token", withDiscord({ token: "secret-not-a-token", userId: DC_USER, enabled: true })],
    ["bad user id", withDiscord({ token: DC_TOKEN, userId: "@someone", enabled: true })],
    ["missing enabled", withDiscord({ token: DC_TOKEN, userId: DC_USER })],
  ];
  for (const [name, text] of cases) {
    const result = backup.parse(text);
    assert.ok(result.error, name);
    assert.equal(result.quickfill, undefined, name);
    assert.ok(!result.error.includes("secret"), name);
  }
});

test("backup rejects bare reserved keys (Enter, Tab, Space, Escape, F5) in main window hotkeys", () => {
  for (const key of ["Enter", "Tab", "Space", "Escape", "F5"]) {
    const f = file();
    f.hotkeys.toggleWidget = { key, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false };
    const result = backup.parse(JSON.stringify(f));
    assert.ok(result.error, `bare ${key} must be rejected`);
  }
});

const EVM_WALLET = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";

test("backup v3 round-trips Delta Quick Fill, enabled chains and per-chain filters", () => {
  const delta = qf.defaultDeltaSettings();
  delta.wallet = EVM_WALLET;
  delta.ladder[0].bins = "35";
  const enabledChains = { solana: true, robinhood: true, base: false, bsc: true, arc: false, elysium: true };
  const filters = {
    solana: { ...M.defaultFilterState, poolType: "dlmm", minVolume: 5000 },
    base: { ...M.defaultFilterState, poolType: "v3", tickSpacings: ["60", "200"] },
  };
  const built = backup.build({ ...parts(), quickfillDelta: delta, enabledChains, filters, theme: "delta" });
  const parsedJson = JSON.parse(built);
  assert.equal(parsedJson.version, 3);

  const result = backup.parse(built);
  assert.equal(result.error, undefined);
  assert.equal(result.quickfillDelta.wallet, EVM_WALLET);
  assert.equal(result.quickfillDelta.ladder[0].bins, "35");
  assert.equal(result.enabledChains.base, false);
  assert.equal(result.enabledChains.solana, true);
  assert.equal(result.filters.solana.poolType, "dlmm");
  assert.equal(result.filters.solana.minVolume, 5000);
  assert.equal(result.filters.base.poolType, "v3");
  assert.deepEqual(Array.from(result.filters.base.tickSpacings), ["60", "200"]);
  assert.equal(result.theme, "delta");
});

test("older MetAgent backup v2 still imports cleanly without Delta settings, chains, or filters", () => {
  const v2 = file();
  v2.version = 2;
  delete v2.quickfillDelta;
  delete v2.enabledChains;
  delete v2.filters;
  const result = backup.parse(JSON.stringify(v2));
  assert.equal(result.error, undefined);
  assert.ok(result.quickfill);
  assert.ok(result.hotkeys);
  assert.equal(result.quickfillDelta, undefined);
  assert.equal(result.enabledChains, undefined);
  assert.equal(result.filters, undefined);
});

test("backup v3 rejects DeltaAgent formats, invalid Delta wallets (without echoing), chains, and filters", () => {
  const secretKey = "0x" + "fe".repeat(32);
  const badDeltaWallet = file();
  badDeltaWallet.quickfillDelta.wallet = secretKey;
  const walletRes = backup.parse(JSON.stringify(badDeltaWallet));
  assert.ok(walletRes.error);
  assert.equal(walletRes.error.includes(secretKey), false);

  const cases = [
    ["deltaagent backup", JSON.stringify({ ...file(), format: "deltaagent-backup" })],
    ["deltaagent quickfill", JSON.stringify({ format: "deltaagent-quickfill", version: 1 })],
    ["missing quickfillDelta in v3", (() => { const f = file(); delete f.quickfillDelta; return JSON.stringify(f); })()],
    ["bad chain key", (() => { const f = file(); f.enabledChains = { ethereum: true }; return JSON.stringify(f); })()],
    ["bad chain value", (() => { const f = file(); f.enabledChains = { base: "yes" }; return JSON.stringify(f); })()],
    ["bad filters", (() => { const f = file(); f.filters = []; return JSON.stringify(f); })()],
  ];
  for (const [name, text] of cases) {
    const res = backup.parse(text);
    assert.ok(res.error, name);
    assert.equal(res.quickfill, undefined, name);
  }
});
