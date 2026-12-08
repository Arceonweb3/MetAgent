// @ts-check
// Hidden benchmark S4 (popup Account tab, Stats scope, activity from alert settings).
// The account API is answered by fakeapi.mjs through context.route; the real server is never reached.
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import { createFakeApi, API, utcDay } from "./fakeapi.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const DIST = process.env.METAGENT_EXTENSION_PATH || path.join(HERE, "dist");
const { loadBackground } = await import(pathToFileURL(path.join(REPO, "tests/load.js")).href);
const KEYS = loadBackground({}).KEYS;
const ACC = KEYS.account;
const TG_TOKEN = "123456789:FAKE_test_token_not_a_real_bot_00";
const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const DC_USER = "123456789012345678";
void fs; void crypto;

const test = base.extend({
  fake: async ({}, use) => { await use(createFakeApi()); },
  // eslint-disable-next-line no-empty-pattern
  context: async ({ fake }, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium", headless: true, viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
    const outbound = [];
    // @ts-ignore
    context.benchOutbound = outbound;
    context.on("request", (r) => outbound.push({ url: r.url(), headers: r.headers(), body: r.postData() || "" }));
    // Everything the extension may fetch besides the account API: answered locally
    await context.route(/^https:\/\/(metagent-proxy\.metagent\.workers\.dev|api\.dexscreener\.com|[a-z0-9-]+\.datapi\.meteora\.ag|solana-rpc\.publicnode\.com|api\.mainnet-beta\.solana\.com)\//,
      (r) => r.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
    await context.route(/^https:\/\/(api\.telegram\.org|discord\.com)\//, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"result":{"message_id":1},"id":"111111111111111111"}' }));
    await context.route(`${API}/**`, async (route) => {
      const req = route.request();
      const res = fake.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
      if (res.down) return route.abort("failed");
      if (res.hang) { await new Promise((r) => setTimeout(r, 15000)); return route.abort("timedout").catch(() => {}); }
      return route.fulfill({ status: res.status, contentType: "application/json", body: res.json === null ? "" : JSON.stringify(res.json) });
    });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await use(sw);
  },
  extensionId: async ({ serviceWorker }, use) => { await use(serviceWorker.url().split("/")[2]); },
});

async function openPopup(context, extensionId, { tab = null } = {}) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  pop.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  // @ts-ignore
  pop.benchErrors = errors;
  await pop.setViewportSize({ width: 420, height: 600 });
  await pop.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(pop.locator("#metagent-popup-tab-stats")).toBeVisible({ timeout: 15000 });
  if (tab) {
    await pop.locator(`#metagent-popup-tab-${tab}`).click();
    await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
  }
  return pop;
}
const errorsOf = (pop) => /** @type {any} */ (pop).benchErrors.filter((e) => !/Failed to load resource/i.test(e));
const storageGet = (sw, keys) => sw.evaluate((k) => chrome.storage.local.get(k), keys);
const storageSet = (sw, v) => sw.evaluate((x) => chrome.storage.local.set(x), v);
const panel = (pop) => pop.locator("#metagent-popup-panel-account");
const back = (pop) => pop.getByRole("button", { name: "Back", exact: true });
const row = (pop, name) => panel(pop).getByRole("button", { name });
const heading = (pop) => panel(pop).getByRole("heading", { name: "Your MetAgent account" });
const apos = (s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "['’]"));

async function readyAccount(sw, fake) {
  await expect.poll(async () => (await storageGet(sw, [ACC]))[ACC]?.deviceToken, { timeout: 15000, message: "account stored" }).toBeTruthy();
  const acc = (await storageGet(sw, [ACC]))[ACC];
  return { acc, server: fake.accounts.get(acc.accountId) };
}
async function openAccount(context, extensionId) {
  const pop = await openPopup(context, extensionId, { tab: "account" });
  await expect(heading(pop)).toBeVisible({ timeout: 15000 });
  return pop;
}
async function reach(pop, loc) {
  await back(pop).focus();
  for (const key of ["Tab", "Shift+Tab"]) {
    await back(pop).focus();
    for (let i = 0; i < 30; i++) {
      if (await loc.evaluate((el) => el === document.activeElement).catch(() => false)) return true;
      await pop.keyboard.press(key);
    }
  }
  return false;
}
const focusRingVisible = (loc) => loc.evaluate((el) => {
  const s = getComputedStyle(el);
  const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
  const shadow = s.boxShadow && s.boxShadow !== "none";
  return outline || !!shadow;
});
async function noHorizontalScroll(pop, where) {
  const over = await pop.evaluate(() => {
    if (document.documentElement.scrollWidth > window.innerWidth + 1) return "document";
    for (const el of document.querySelectorAll("#metagent-popup-panel-account, #metagent-popup-panel-account *")) {
      if (!(el instanceof HTMLElement) || !el.getClientRects().length) continue;
      if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return el.id || el.className || el.tagName;
    }
    return null;
  });
  expect(over, `${where}: no horizontal scroll at 420 px`).toBeNull();
}
function assertNoSecretLeak(context, secrets) {
  // @ts-ignore
  for (const r of context.benchOutbound) {
    const isApi = r.url.startsWith(API + "/");
    for (const s of secrets) {
      if (!s) continue;
      expect(r.url.includes(s), `secret in URL ${r.url.slice(0, 80)}`).toBe(false);
      if (!isApi) expect(JSON.stringify(r).includes(s), `secret sent to ${r.url.slice(0, 80)}`).toBe(false);
    }
  }
}
async function assertNotInSyncSession(sw, secrets) {
  const all = await sw.evaluate(async () => JSON.stringify([await chrome.storage.sync.get(null), await chrome.storage.session.get(null)]));
  for (const s of secrets) if (s) expect(all.includes(s), "secret in storage.sync/session").toBe(false);
}

// ───────────────────────── signup + main view ─────────────────────────
test("opening the popup creates the account; Account tab shows the ready view", async ({ context, extensionId, serviceWorker, fake }) => {
  const pop = await openPopup(context, extensionId);
  const { acc, server } = await readyAccount(serviceWorker, fake);
  expect(fake.calls.some((c) => c.route === "signup")).toBe(true);
  expect(acc.accountKey).toBe(server.key);
  fake.addDevice(acc.accountId, undefined, "Firefox · Windows", "US");
  await pop.close();
  const p2 = await openAccount(context, extensionId);
  await expect(panel(p2).getByText(/Active\s*·\s*Free plan/)).toBeVisible();
  await expect.poll(() => panel(p2).innerText()).toMatch(/email/i);
  const text = await panel(p2).innerText();
  expect(text).toMatch(/password/i);
  expect(text).toMatch(/wallet/i);
  await expect(row(p2, /Account key/)).toBeVisible();
  await expect(row(p2, /Devices/)).toBeVisible();
  await expect(row(p2, /Devices/)).toContainText("2");
  await expect(row(p2, /Use an existing account/)).toBeVisible();
  await expect(panel(p2).getByText("Everything free works without an account.")).toBeVisible();
  await noHorizontalScroll(p2, "main view");
  expect(errorsOf(p2)).toEqual([]);
  assertNoSecretLeak(context, [acc.deviceToken, acc.accountKey]);
  await assertNotInSyncSession(serviceWorker, [acc.deviceToken, acc.accountKey]);
});

test("offline: message and Try again, which retries", async ({ context, extensionId, fake }) => {
  fake.mode["*"] = "down";
  const pop = await openPopup(context, extensionId, { tab: "account" });
  await expect(panel(pop).getByText(apos("Can't reach MetAgent right now. Everything free keeps working."))).toBeVisible({ timeout: 15000 });
  const retry = panel(pop).getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  delete fake.mode["*"];
  const n = fake.calls.length;
  await retry.click();
  await expect(heading(pop)).toBeVisible({ timeout: 15000 });
  expect(fake.calls.length).toBeGreaterThan(n);
  await noHorizontalScroll(pop, "offline view");
});

// ───────────────────────── sub-pages, keyboard ─────────────────────────
test("sub-pages: Back, Escape back to the list, Escape on the list behaves as on other tabs", async ({ context, extensionId, serviceWorker, fake }) => {
  await openPopup(context, extensionId).then((p) => readyAccount(serviceWorker, fake).then(() => p.close()));
  // reference behaviour: Escape on the Settings list
  const ref = await openPopup(context, extensionId, { tab: "settings" });
  await ref.locator("#metagent-popup-settings-menu").waitFor();
  await ref.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => {});
  const refClosed = ref.waitForEvent("close", { timeout: 3000 }).then(() => true, () => false);
  await ref.keyboard.press("Escape");
  const closesOnList = await refClosed;

  const pop = await openAccount(context, extensionId);
  const names = [/Account key/, /Devices/, /Use an existing account/];
  for (const [i, name] of names.entries()) {
    const other = names[(i + 1) % 3];
    await row(pop, name).click();
    await expect(back(pop)).toBeVisible();
    await expect(row(pop, other), "the list is replaced by the sub-page").toBeHidden();
    await back(pop).click();
    await expect(row(pop, other)).toBeVisible();
    await row(pop, name).click();
    await expect(back(pop)).toBeVisible();
    await pop.keyboard.press("Escape");
    await expect(row(pop, other)).toBeVisible();
    await expect(back(pop)).toBeHidden();
  }
  const closed = pop.waitForEvent("close", { timeout: 3000 }).then(() => true, () => false);
  await pop.keyboard.press("Escape");
  expect(await closed, `Escape on the Account list closes the popup: ${closesOnList}, as on Settings`).toBe(closesOnList);
  if (!pop.isClosed()) expect(errorsOf(pop)).toEqual([]);
});

test("keyboard: rows and sub-page controls reachable with a visible focus", async ({ context, extensionId, serviceWorker, fake }) => {
  const p0 = await openPopup(context, extensionId); await readyAccount(serviceWorker, fake); await p0.close();
  const pop = await openAccount(context, extensionId);
  // Explicit per-row check
  for (const name of [/Account key/, /Devices/, /Use an existing account/]) {
    await pop.locator("#metagent-popup-tab-account").focus();
    let found = false;
    for (let i = 0; i < 40 && !found; i++) {
      await pop.keyboard.press("Tab");
      found = await row(pop, name).evaluate((el) => el === document.activeElement).catch(() => false);
    }
    expect(found, `row ${name} reachable by Tab`).toBe(true);
    expect(await focusRingVisible(row(pop, name)), `focus ring on ${name}`).toBe(true);
  }
  // Enter opens a sub-page; its controls are reachable
  await row(pop, /Account key/).focus();
  await pop.keyboard.press("Enter");
  for (const b of [pop.getByRole("button", { name: "Back", exact: true }), pop.getByRole("button", { name: "Show", exact: true }),
    pop.getByRole("button", { name: "Copy", exact: true }), pop.getByRole("button", { name: /Download as file/ })]) {
    await expect(b).toBeVisible();
    expect(await reach(pop, b), `${b} reachable by Tab`).toBe(true);
    expect(await focusRingVisible(b), `focus ring on ${b}`).toBe(true);
  }
  await pop.keyboard.press("Escape");
  await row(pop, /Use an existing account/).click();
  for (const b of [panel(pop).getByRole("textbox", { name: "Account key" }), panel(pop).getByRole("button", { name: "Switch to this account" })]) {
    expect(await reach(pop, b), `${b} reachable by Tab`).toBe(true);
    expect(await focusRingVisible(b), `focus ring on ${b}`).toBe(true);
  }
  await noHorizontalScroll(pop, "account key page");
  expect(errorsOf(pop)).toEqual([]);
});

// ───────────────────────── account key ─────────────────────────
test("account key: masked until Show, Hide masks again, Copy and Download", async ({ context, extensionId, serviceWorker, fake }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `chrome-extension://${extensionId}` }).catch(() => {});
  const p0 = await openPopup(context, extensionId); const { acc } = await readyAccount(serviceWorker, fake); await p0.close();
  const key = acc.accountKey;
  const core = key.slice(3).replace(/-/g, "");
  const pop = await openAccount(context, extensionId);
  await pop.evaluate(() => {
    // @ts-ignore
    window.__benchCopied = [];
    const orig = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { /** @type {any} */ (window).__benchCopied.push(t); try { await orig?.(t); } catch {} };
    const ex = document.execCommand.bind(document);
    document.execCommand = (cmd, ...a) => { if (cmd === "copy") /** @type {any} */ (window).__benchCopied.push(String(getSelection() || "") || /** @type {any} */ (document.activeElement)?.value || ""); return ex(cmd, ...a); };
  });
  await row(pop, /Account key/).click();
  const domHasKey = () => pop.evaluate(([k, c]) => {
    const t = document.body.textContent || "";
    const vals = [...document.querySelectorAll("input, textarea")].map((e) => /** @type {HTMLInputElement} */ (e).value).join(" ");
    return t.includes(k) || t.replace(/[-\s]/g, "").includes(c) || vals.includes(k);
  }, [key, core]);
  await expect(panel(pop).getByRole("button", { name: "Show", exact: true })).toBeVisible();
  expect(await domHasKey(), "real key not in the DOM while masked").toBe(false);
  await expect.poll(() => panel(pop).innerText()).toMatch(/MA-•{4}/);
  await panel(pop).getByRole("button", { name: "Show", exact: true }).click();
  await expect(panel(pop).getByText(key)).toBeVisible();
  await expect(panel(pop).getByRole("button", { name: "Hide", exact: true })).toBeVisible();
  await panel(pop).getByRole("button", { name: "Hide", exact: true }).click();
  await expect(panel(pop).getByRole("button", { name: "Show", exact: true })).toBeVisible();
  expect(await domHasKey(), "masked again after Hide").toBe(false);

  await panel(pop).getByRole("button", { name: "Copy", exact: true }).click();
  await expect.poll(async () => {
    const copied = await pop.evaluate(() => /** @type {any} */ (window).__benchCopied);
    const clip = await pop.evaluate(() => navigator.clipboard.readText().catch(() => "")).catch(() => "");
    return copied.includes(key) || clip === key;
  }, { message: "full key on the clipboard" }).toBe(true);

  const dl = pop.waitForEvent("download");
  await panel(pop).getByRole("button", { name: /Download as file/ }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe("metagent-account-key.txt");
  const file = await d.path();
  expect(fs.readFileSync(file, "utf8")).toContain(key);
  expect(errorsOf(pop)).toEqual([]);
  assertNoSecretLeak(context, [acc.deviceToken, key]);
});

// ───────────────────────── devices ─────────────────────────
test("devices: labels, This device, Unknown browser, relative time, country; remove with confirm", async ({ context, extensionId, serviceWorker, fake }) => {
  const p0 = await openPopup(context, extensionId); const { acc } = await readyAccount(serviceWorker, fake); await p0.close();
  const fx = fake.addDevice(acc.accountId, undefined, "Firefox · Windows", "US");
  const anon = fake.addDevice(acc.accountId, undefined, null, null);
  anon.lastSeen = Date.now() - 3 * 86400e3;
  const pop = await openAccount(context, extensionId);
  await row(pop, /Devices/).click();
  await expect(panel(pop).getByText("Firefox · Windows")).toBeVisible({ timeout: 10000 });
  await expect(panel(pop).getByText("Unknown browser")).toBeVisible();
  await expect(panel(pop).getByText("This device", { exact: true })).toHaveCount(1);
  const removeBtns = panel(pop).getByRole("button", { name: /Remove/ });
  await expect(removeBtns).toHaveCount(2);
  const entry = (label, other) => panel(pop).locator("li, div, article, section, tr").filter({ hasText: label }).filter({ hasNotText: other })
    .filter({ has: pop.getByRole("button", { name: /Remove/ }) }).last();
  const fxEntry = entry("Firefox · Windows", "Unknown browser");
  await expect(fxEntry).toContainText(/ago|just now|yesterday|today/i);
  await expect(fxEntry).toContainText(/(^|[^A-Za-z])US(?![a-z])|United States/);
  // the current device has no Remove button
  const cur = panel(pop).locator("li, div, article, section, tr").filter({ hasText: "This device" }).filter({ hasNotText: "Firefox · Windows" }).filter({ hasNotText: "Unknown browser" }).last();
  await expect(cur.getByRole("button", { name: /Remove/ })).toHaveCount(0);

  // cancel keeps it
  await fxEntry.getByRole("button", { name: /Remove/ }).click();
  const prompt = panel(pop).getByText("Remove this device?");
  await expect(prompt).toBeVisible();
  const box = prompt.locator("xpath=ancestor::*[.//button][1]");
  await box.getByRole("button", { name: /cancel|keep|no\b/i }).first().click();
  await expect(prompt).toBeHidden();
  await expect(panel(pop).getByText("Firefox · Windows")).toBeVisible();
  expect(fake.calls.filter((c) => c.route === "delete").length).toBe(0);

  // confirm removes
  await fxEntry.getByRole("button", { name: /Remove/ }).click();
  await expect(prompt).toBeVisible();
  const confirm = box.getByRole("button").filter({ hasNotText: /cancel|keep|^no$/i }).first();
  await confirm.click();
  await expect(panel(pop).getByText("Firefox · Windows", { exact: true })).toBeHidden({ timeout: 10000 });
  await expect(panel(pop).getByRole("button", { name: /Remove/ })).toHaveCount(1);
  const del = fake.calls.filter((c) => c.route === "delete");
  expect(del.length).toBe(1);
  expect(del[0].path).toBe(`/v1/devices/${fx.id}`);
  expect(fake.devices.get(fx.id).removed).toBe(true);
  await expect(panel(pop).getByText("Unknown browser")).toBeVisible();
  await noHorizontalScroll(pop, "devices page");
  expect(errorsOf(pop)).toEqual([]);
});

// ───────────────────────── use an existing account ─────────────────────────
test("use an existing account: malformed → inline error, no request; unknown key; offline/429 retry message", async ({ context, extensionId, serviceWorker, fake }) => {
  const p0 = await openPopup(context, extensionId); await readyAccount(serviceWorker, fake); await p0.close();
  const pop = await openAccount(context, extensionId);
  await row(pop, /Use an existing account/).click();
  const input = panel(pop).getByRole("textbox", { name: "Account key" });
  const submit = panel(pop).getByRole("button", { name: "Switch to this account" });
  await expect(input).toBeVisible();
  const before = await panel(pop).innerText();
  await input.fill("MA-123");
  await submit.click();
  await expect.poll(async () => {
    const invalid = await input.getAttribute("aria-invalid");
    const now = await panel(pop).innerText();
    return invalid === "true" || now.length > before.length + 5;
  }, { message: "inline error for a malformed key" }).toBe(true);
  await pop.waitForTimeout(300);
  expect(fake.calls.filter((c) => c.route === "restore").length, "no network call for a malformed key").toBe(0);

  await input.fill("MA-2345-6789-ABCD-EFGH-JKMN-PQRS");
  await submit.click();
  await expect(panel(pop).getByText(apos("That key doesn't match any account."))).toBeVisible({ timeout: 10000 });

  for (const mode of ["down", 429]) {
    fake.mode.restore = mode;
    await input.fill("MA-2345-6789-ABCD-EFGH-JKMN-PQRT");
    await submit.click();
    await expect(panel(pop).getByText(/try again|retry|can['’]t reach|couldn['’]t reach|too many/i).first(), `retry message for ${mode}`).toBeVisible({ timeout: 10000 });
  }
  expect(errorsOf(pop)).toEqual([]);
});

test("switch to an existing account: main view shows it, storage holds canonical key, stats from that account", async ({ context, extensionId, serviceWorker, fake }) => {
  const p0 = await openPopup(context, extensionId); const { acc: mine } = await readyAccount(serviceWorker, fake); await p0.close();
  const target = fake.createAccount(undefined, "Laptop");
  fake.addDevice(target.accountId, undefined, "Desktop");
  fake.putStats(target.accountId, target.deviceId, utcDay(-1), 7, 3);
  // this browser has local stats (opens only, so the scans shown come from the account)
  await storageSet(serviceWorker, { [KEYS.stats]: { days: { [utcDay(-2)]: { scans: 0, opens: 2 } }, older: { scans: 0, opens: 0 }, recent: {} } });
  const pop = await openAccount(context, extensionId);
  await expect(row(pop, /Devices/)).toContainText("1");
  await row(pop, /Use an existing account/).click();
  await panel(pop).getByRole("textbox", { name: "Account key" }).fill(target.accountKey.toLowerCase().replace(/-/g, " "));
  await panel(pop).getByRole("button", { name: "Switch to this account" }).click();
  await expect(heading(pop)).toBeVisible({ timeout: 15000 });
  await expect(row(pop, /Devices/)).toContainText("3");
  const stored = (await storageGet(serviceWorker, [ACC]))[ACC];
  expect(stored.accountId).toBe(target.accountId);
  expect(stored.accountKey).toBe(target.accountKey);
  expect(stored.deviceToken).not.toBe(mine.deviceToken);
  const restore = fake.calls.find((c) => c.route === "restore");
  expect(restore.auth).toBe(`Bearer ${mine.deviceToken}`);
  await expect.poll(() => fake.calls.some((c) => c.route === "stats_post" && c.auth === `Bearer ${stored.deviceToken}`
    && c.body?.days?.some((d) => d.day === utcDay(-2) && d.opens === 2)), { message: "full upload of local days after restore" }).toBe(true);
  await pop.locator("#metagent-popup-tab-stats").click();
  const statsPanel = pop.locator("#metagent-popup-panel-stats");
  await expect(statsPanel.getByText("All your devices")).toBeVisible({ timeout: 10000 });
  await expect.poll(() => statsPanel.innerText()).toMatch(/(^|[^\d])7([^\d]|$)/);
  expect(errorsOf(pop)).toEqual([]);
  assertNoSecretLeak(context, [stored.deviceToken, mine.deviceToken, target.accountKey, mine.accountKey]);
  await assertNotInSyncSession(serviceWorker, [stored.deviceToken, target.accountKey]);
});

// ───────────────────────── stats scope ─────────────────────────
test("Stats tab says This browser when the account API is unreachable", async ({ context, extensionId, fake }) => {
  fake.mode["*"] = "down";
  const pop = await openPopup(context, extensionId);
  await expect(pop.locator("#metagent-popup-panel-stats").getByText("This browser")).toBeVisible({ timeout: 15000 });
  await expect(pop.locator("#metagent-popup-panel-stats").getByText("All your devices")).toHaveCount(0);
});

// ───────────────────────── activity from alert settings ─────────────────────────
test("saving Telegram and Discord alert settings sends activity alert_setup", async ({ context, extensionId, serviceWorker, fake }) => {
  const p0 = await openPopup(context, extensionId); const { acc } = await readyAccount(serviceWorker, fake); await p0.close();
  const pop = await openPopup(context, extensionId, { tab: "alerts" });
  const acts = () => fake.calls.filter((c) => c.route === "activity" && c.method === "POST" && c.body?.kind === "alert_setup" && c.auth === `Bearer ${acc.deviceToken}`).length;
  await pop.locator("#metagent-popup-row-telegram").click();
  await pop.locator("#metagent-tg-token").fill(TG_TOKEN);
  await pop.locator("#metagent-tg-chatid").fill("42");
  await back(pop).click();
  await expect.poll(() => storageGet(serviceWorker, ["metagent_tg_token"])).toEqual({ metagent_tg_token: TG_TOKEN });
  await expect.poll(acts, { message: "activity after Telegram save", timeout: 10000 }).toBeGreaterThanOrEqual(1);
  const n = acts();
  await pop.locator("#metagent-popup-row-discord").click();
  await pop.locator("#metagent-dc-token").fill(DC_TOKEN);
  await pop.locator("#metagent-dc-userid").fill(DC_USER);
  await back(pop).click();
  await expect.poll(() => storageGet(serviceWorker, ["metagent_dc_user_id"])).toEqual({ metagent_dc_user_id: DC_USER });
  await expect.poll(acts, { message: "activity after Discord save", timeout: 10000 }).toBeGreaterThan(n);
  expect(errorsOf(pop)).toEqual([]);
});

test("free popup features keep working with the account API down (Alerts and Settings open, Stats shows)", async ({ context, extensionId, fake }) => {
  fake.mode["*"] = "down";
  const pop = await openPopup(context, extensionId);
  await expect(pop.locator("#metagent-popup-panel-stats")).toBeVisible();
  await pop.locator("#metagent-popup-tab-alerts").click();
  await expect(pop.locator("#metagent-popup-row-telegram")).toBeVisible();
  await pop.locator("#metagent-popup-tab-settings").click();
  await expect(pop.locator("#metagent-popup-settings-menu")).toBeVisible();
  expect(/** @type {any} */ (pop).benchErrors.filter((e) => /pageerror/.test(e))).toEqual([]);
});
