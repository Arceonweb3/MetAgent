// @ts-check
// Hidden black-box benchmark for task 3c-popup-subpages (popup Settings/Alerts as list rows → sub-pages).
// Tests only behaviour and interfaces named in the task brief.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = process.env.METAGENT_EXTENSION_PATH || path.join(HERE, "dist");
void os;

const OPEN_POPUP = "metagent_open_popup";
const SETTINGS = [
  ["general", "General"], ["hotkeys", "Hotkeys"], ["dlmm", "DLMM positions"],
  ["damm", "DAMM v2 positions"], ["createDlmm", "Create DLMM"], ["createDamm", "Create DAMM v2"],
];
const ALERTS = [["telegram", "Telegram", "Telegram alerts"], ["discord", "Discord", "Discord alerts"], ["watchlist", "Watchlist", "Watchlist"]];
const TG_TOKEN = "123456789:FAKE_test_token_not_a_real_bot_00";
const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const DC_USER = "123456789012345678";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
    // No real network for alert channels
    await context.route(/^https:\/\/(api\.telegram\.org|discord\.com)\//, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true,"result":{}}' }));
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await use(sw);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(serviceWorker.url().split("/")[2]);
  },
});

async function openPopup(context, extensionId, { tab = null, query = "" } = {}) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  pop.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  // @ts-ignore
  pop.benchErrors = errors;
  await pop.setViewportSize({ width: 420, height: 600 });
  await pop.goto(`chrome-extension://${extensionId}/popup.html${query}`);
  await expect(pop.locator("#metagent-popup-tab-stats")).toBeVisible({ timeout: 15000 });
  if (tab) {
    await pop.locator(`#metagent-popup-tab-${tab}`).click();
    await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
  }
  return pop;
}
const errorsOf = (pop) => /** @type {any} */ (pop).benchErrors;
const storageGet = (sw, keys) => sw.evaluate((k) => chrome.storage.local.get(k), keys);
const storageSet = (sw, v) => sw.evaluate((x) => chrome.storage.local.set(x), v);

const settingsMenu = (pop) => pop.locator("#metagent-popup-settings-menu");
const alertsMenu = (pop) => pop.locator("#metagent-popup-alerts-menu");
const row = (pop, id) => pop.locator(`#metagent-popup-row-${id}`);

// A visible element inside the row shows exactly this status text
async function expectStatus(loc, re) {
  await expect.poll(() => loc.evaluate((r, src) => {
    const rx = new RegExp(src, "i");
    return [...r.querySelectorAll("*")].some((e) => e instanceof HTMLElement && e.getClientRects().length
      && getComputedStyle(e).visibility !== "hidden" && rx.test((e.textContent || "").trim()));
  }, re.source), { message: `row shows ${re}` }).toBe(true);
}
const back = (pop) => pop.getByRole("button", { name: "Back", exact: true });

async function expectSettingsList(pop) {
  await expect(settingsMenu(pop)).toBeVisible();
  for (const [id] of SETTINGS) await expect(pop.locator(`#metagent-sw-panel-${id}`), `pane ${id} hidden on the list`).toBeHidden();
  await expect(pop.locator("#metagent-sw-title"), "no section title on the list").toBeHidden();
}
async function expectAlertsList(pop) {
  await expect(alertsMenu(pop)).toBeVisible();
  for (const [id] of ALERTS) await expect(pop.locator(`#metagent-notif-pane-${id}`), `pane ${id} hidden on the list`).toBeHidden();
  await expect(pop.locator("#metagent-notif-title"), "no section title on the list").toBeHidden();
}
async function expectSettingsPage(pop, id, label) {
  await expect(pop.locator(`#metagent-sw-panel-${id}`)).toBeVisible();
  await expect(settingsMenu(pop)).toBeHidden();
  await expect(pop.locator("#metagent-sw-title")).toBeVisible();
  await expect(pop.locator("#metagent-sw-title")).toHaveText(label);
  await expect(back(pop)).toBeVisible();
}
async function expectAlertsPage(pop, id, title) {
  await expect(pop.locator(`#metagent-notif-pane-${id}`)).toBeVisible();
  await expect(alertsMenu(pop)).toBeHidden();
  await expect(pop.locator("#metagent-notif-title")).toBeVisible();
  await expect(pop.locator("#metagent-notif-title")).toHaveText(title);
  await expect(back(pop)).toBeVisible();
}

// Visible tablists (only the bottom nav may remain) and the old segmented control
async function noRail(pop, where) {
  const lists = await pop.evaluate(() => [...document.querySelectorAll('[role="tablist"]')]
    .filter((e) => e instanceof HTMLElement && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden")
    .map((e) => e.getAttribute("aria-label") || e.id || e.className));
  expect(lists, `${where}: only the bottom nav is a visible tablist`).toEqual(["MetAgent"]);
  for (const sel of ["#metagent-sw-seg-general", "#metagent-sw-seg-quickfill", ...SETTINGS.map(([id]) => `#metagent-sw-tab-${id}`), ...ALERTS.map(([id]) => `#metagent-notif-tab-${id}`)]) {
    await expect(pop.locator(sel), `${where}: ${sel} not visible`).toBeHidden();
  }
  const segText = await pop.evaluate(() => [...document.querySelectorAll("body *")].some((e) => e instanceof HTMLElement && e.getClientRects().length
    && e.children.length > 0 && /^\s*General\s*\|?\s*Quick Fill\s*$/i.test(e.innerText.replace(/\n/g, " ")) && e.querySelectorAll("button,[role=radio],[role=tab]").length >= 2));
  expect(segText, `${where}: no General | Quick Fill segmented control`).toBe(false);
}

async function noHorizontalScroll(pop, paneSel, where) {
  const r = await pop.evaluate((sel) => {
    const doc = document.documentElement.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1;
    const pane = document.querySelector(sel);
    let p = pane;
    let paneOver = false;
    while (p && p !== document.body) {
      if (p instanceof HTMLElement && p.scrollWidth > p.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(p).overflowX)) paneOver = true;
      p = p.parentElement;
    }
    return { doc, paneOver };
  }, paneSel);
  expect(r, `${where}: no horizontal scroll`).toEqual({ doc: false, paneOver: false });
}

async function axeClean(pop, where) {
  const res = await new AxeBuilder({ page: pop }).analyze();
  const bad = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(bad, `axe on ${where}`).toEqual([]);
}

async function focusRingVisible(locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0;
    const shadow = cs.boxShadow && cs.boxShadow !== "none";
    return outline || !!shadow;
  });
}

async function tabUntil(pop, predicate, max = 80, key = "Tab") {
  for (let i = 0; i < max; i++) {
    await pop.keyboard.press(key);
    if (await pop.evaluate(predicate)) return true;
  }
  return false;
}

async function requestOpen(context, extensionId, serviceWorker, msg) {
  await serviceWorker.evaluate(() => { chrome.action.openPopup = async () => {}; });
  const helper = await openPopup(context, extensionId);
  await helper.evaluate((m) => chrome.runtime.sendMessage(m), { type: OPEN_POPUP, ...msg });
  await helper.close();
  return openPopup(context, extensionId);
}

// ───────────────────────── Section lists ─────────────────────────
test.describe("section lists", () => {
  test("Settings tab: grouped list of rows with headings, no pane/title, no rail", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await expectSettingsList(pop);
    for (const [id, label] of SETTINGS) {
      const r = row(pop, id);
      await expect(r, `row ${id}`).toBeVisible();
      expect(await r.evaluate((e) => e.tagName), `row ${id} is a button`).toBe("BUTTON");
      await expect(r).toHaveAccessibleName(new RegExp(`^\\s*${esc(label)}(?![\\w])`));
    }
    // Groups: heading "General" before General/Hotkeys, heading "Quick Fill" between them and the Quick Fill rows
    const order = await settingsMenu(pop).evaluate((menu) => {
      const out = [];
      const walker = document.createTreeWalker(menu, NodeFilter.SHOW_ELEMENT);
      for (let n = walker.currentNode; n; n = walker.nextNode()) {
        const el = /** @type {HTMLElement} */ (n);
        if (!el.getClientRects().length) continue;
        if (el.id?.startsWith("metagent-popup-row-")) { out.push(`row:${el.id.slice(19)}`); continue; }
        if (el.closest("button")) continue;
        const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join("").trim();
        if (/^general$/i.test(own)) out.push("h:general");
        if (/^quick fill$/i.test(own)) out.push("h:quickfill");
      }
      return out;
    });
    const idx = (x) => order.indexOf(x);
    expect(idx("h:general"), `General heading visible (${order.join(",")})`).toBeGreaterThanOrEqual(0);
    expect(idx("h:quickfill"), `Quick Fill heading visible (${order.join(",")})`).toBeGreaterThanOrEqual(0);
    expect(idx("h:general")).toBeLessThan(idx("row:general"));
    expect(idx("row:hotkeys")).toBeLessThan(idx("h:quickfill"));
    for (const id of ["dlmm", "damm", "createDlmm", "createDamm"]) expect(idx(`row:${id}`), id).toBeGreaterThan(idx("h:quickfill"));
    await noRail(pop, "Settings list");
    await noHorizontalScroll(pop, "#metagent-popup-settings-menu", "Settings list");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Alerts tab: Channels and Tracking groups, rows with status, no pane/title, no rail", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await expectAlertsList(pop);
    for (const [id, label] of ALERTS) {
      const r = row(pop, id);
      await expect(r, `row ${id}`).toBeVisible();
      expect(await r.evaluate((e) => e.tagName)).toBe("BUTTON");
      await expect(r).toHaveAccessibleName(new RegExp(`^\\s*${esc(label)}(?![\\w])`));
    }
    const order = await alertsMenu(pop).evaluate((menu) => {
      const out = [];
      for (const el of /** @type {HTMLElement[]} */ ([...menu.querySelectorAll("*")])) {
        if (!el.getClientRects().length) continue;
        if (el.id?.startsWith("metagent-popup-row-")) { out.push(`row:${el.id.slice(19)}`); continue; }
        if (el.closest("button")) continue;
        const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join("").trim();
        if (/^channels$/i.test(own)) out.push("h:channels");
        if (/^tracking$/i.test(own)) out.push("h:tracking");
      }
      return out;
    });
    const idx = (x) => order.indexOf(x);
    expect(idx("h:channels"), order.join(",")).toBeGreaterThanOrEqual(0);
    expect(idx("h:tracking"), order.join(",")).toBeGreaterThanOrEqual(0);
    expect(idx("h:channels")).toBeLessThan(idx("row:telegram"));
    expect(idx("row:discord")).toBeLessThan(idx("h:tracking"));
    expect(idx("h:tracking")).toBeLessThan(idx("row:watchlist"));
    // Fresh profile: nothing set up, no tokens
    for (const id of ["telegram", "discord"]) {
      await expectStatus(row(pop, id), /^not set up$/);
      await expect(row(pop, id)).toHaveAccessibleName(/not set up/i);
    }
    await expectStatus(row(pop, "watchlist"), /^no tokens$/);
    await expect(row(pop, "watchlist")).toHaveAccessibleName(/no tokens/i);
    await noRail(pop, "Alerts list");
    await noHorizontalScroll(pop, "#metagent-popup-alerts-menu", "Alerts list");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("channel status from storage: On / Off / Not set up (invalid or partial credentials)", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, {
      metagent_tg_token: TG_TOKEN, metagent_tg_chat_id: "42", metagent_tg_enabled: false,
      metagent_dc_token: DC_TOKEN, metagent_dc_user_id: DC_USER,
      metagent_pending_notifs: [
        { mint: "So11111111111111111111111111111111111111112", symbol: "AAA", name: "A", poolType: "dlmm", addedAt: Date.now() },
        { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "BBB", name: "B", poolType: "dlmm", addedAt: Date.now() },
      ],
    });
    let pop = await openPopup(context, extensionId, { tab: "alerts" });
    await expectStatus(row(pop, "telegram"), /^Off$/);
    await expect(row(pop, "telegram")).toHaveAccessibleName(/Off$|Off[^a-z]/i);
    await expectStatus(row(pop, "discord"), /^On$/);
    await expect(row(pop, "discord")).toHaveAccessibleName(/On$|On[^a-z]/i);
    await expectStatus(row(pop, "watchlist"), /^2 tokens$/);
    await expect(row(pop, "watchlist")).toHaveAccessibleName(/2 tokens$|2 tokens[^a-z]/i);
    await pop.close();

    await storageSet(serviceWorker, { metagent_tg_enabled: true, metagent_dc_user_id: "@me" });
    await serviceWorker.evaluate(() => chrome.storage.local.remove("metagent_tg_chat_id"));
    pop = await openPopup(context, extensionId, { tab: "alerts" });
    await expectStatus(row(pop, "telegram"), /^not set up$/);
    await expectStatus(row(pop, "discord"), /^not set up$/);
    
  });

  test("watchlist row count updates while the Alerts list is open", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    const r = row(pop, "watchlist");
    await expectStatus(r, /^no tokens$/);
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: "So11111111111111111111111111111111111111112", symbol: "POP", name: "Pop", poolType: "dlmm", addedAt: Date.now() }] });
    await expectStatus(r, /^1 token$/);
    await expect(r).toHaveAccessibleName(/1 token$|1 token[^a-z]/i);
    await storageSet(serviceWorker, { metagent_pending_notifs: [
      { mint: "So11111111111111111111111111111111111111112", symbol: "POP", name: "Pop", poolType: "dlmm", addedAt: Date.now() },
      { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "QQQ", name: "Q", poolType: "damm", addedAt: Date.now() },
      { mint: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", symbol: "RRR", name: "R", poolType: "damm", addedAt: Date.now() },
    ] });
    await expectStatus(r, /^3 tokens$/);
    await storageSet(serviceWorker, { metagent_pending_notifs: [] });
    await expectStatus(r, /^no tokens$/);
    expect(errorsOf(pop)).toEqual([]);
  });
});

// ───────────────────────── Sub-pages ─────────────────────────
test.describe("sub-pages", () => {
  test("every Settings row opens its section full width; Back returns with focus on the row", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    for (const [id, label] of SETTINGS) {
      await row(pop, id).click();
      await expectSettingsPage(pop, id, label);
      for (const [other] of SETTINGS) if (other !== id) await expect(pop.locator(`#metagent-sw-panel-${other}`)).toBeHidden();
      await noRail(pop, `Settings ${id}`);
      await noHorizontalScroll(pop, `#metagent-sw-panel-${id}`, `Settings ${id}`);
      await back(pop).click();
      await expectSettingsList(pop);
      await expect(row(pop, id), `focus back on row ${id}`).toBeFocused();
    }
    expect(errorsOf(pop)).toEqual([]);
  });

  test("every Alerts row opens its section full width; Back returns with focus on the row", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    for (const [id, , title] of ALERTS) {
      await row(pop, id).click();
      await expectAlertsPage(pop, id, title);
      for (const [other] of ALERTS) if (other !== id) await expect(pop.locator(`#metagent-notif-pane-${other}`)).toBeHidden();
      await noRail(pop, `Alerts ${id}`);
      await noHorizontalScroll(pop, `#metagent-notif-pane-${id}`, `Alerts ${id}`);
      await back(pop).click();
      await expectAlertsList(pop);
      await expect(row(pop, id), `focus back on row ${id}`).toBeFocused();
    }
    expect(errorsOf(pop)).toEqual([]);
  });

  test("keyboard-only round trip: Tab to a row, Enter, Back via keyboard, focus restored; Space opens too", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await pop.locator("#metagent-popup-tab-settings").focus();
    const reached = await tabUntil(pop, () => document.activeElement?.id === "metagent-popup-row-hotkeys");
    expect(reached, "Tab reaches the Hotkeys row").toBe(true);
    expect(await focusRingVisible(row(pop, "hotkeys")), "focus ring on a row").toBe(true);
    await pop.keyboard.press("Enter");
    await expectSettingsPage(pop, "hotkeys", "Hotkeys");
    const toBack = async () => {
      const isBack = () => {
        const a = document.activeElement;
        if (!(a instanceof HTMLElement) || !a.getClientRects().length) return false;
        const name = (a.getAttribute("aria-label") || a.textContent || "").trim();
        return name === "Back";
      };
      if (await pop.evaluate(isBack)) return true;
      return (await tabUntil(pop, isBack, 80, "Shift+Tab")) || (await tabUntil(pop, isBack, 80, "Tab"));
    };
    expect(await toBack(), "Back reachable by keyboard").toBe(true);
    await expect(back(pop)).toBeFocused();
    expect(await focusRingVisible(back(pop)), "focus ring on Back").toBe(true);
    await pop.keyboard.press("Enter");
    await expectSettingsList(pop);
    await expect(row(pop, "hotkeys")).toBeFocused();
    // Space activates a row
    await row(pop, "damm").focus();
    await pop.keyboard.press(" ");
    await expectSettingsPage(pop, "damm", "DAMM v2 positions");
    expect(await toBack()).toBe(true);
    await pop.keyboard.press(" ");
    await expectSettingsList(pop);
    await expect(row(pop, "damm")).toBeFocused();

    // Alerts list: keyboard too
    await pop.locator("#metagent-popup-tab-alerts").click();
    await expectAlertsList(pop);
    await pop.locator("#metagent-popup-tab-alerts").focus();
    expect(await tabUntil(pop, () => document.activeElement?.id === "metagent-popup-row-discord"), "Tab reaches Discord row").toBe(true);
    await pop.keyboard.press("Enter");
    await expectAlertsPage(pop, "discord", "Discord alerts");
    expect(await toBack()).toBe(true);
    await pop.keyboard.press("Enter");
    await expectAlertsList(pop);
    await expect(row(pop, "discord")).toBeFocused();
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Escape on a sub-page returns to the list (Settings and Alerts)", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await row(pop, "general").click();
    await expectSettingsPage(pop, "general", "General");
    await pop.keyboard.press("Escape");
    await expectSettingsList(pop);
    await pop.locator("#metagent-popup-tab-alerts").click();
    await row(pop, "watchlist").click();
    await expectAlertsPage(pop, "watchlist", "Watchlist");
    await pop.keyboard.press("Escape");
    await expectAlertsList(pop);
    await row(pop, "telegram").click();
    await pop.locator("#metagent-tg-token").focus();
    await pop.keyboard.press("Escape");
    await expectAlertsList(pop);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Escape with an open dropdown closes only the dropdown, then Escape goes back", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await row(pop, "dlmm").click();
    await expectSettingsPage(pop, "dlmm", "DLMM positions");
    const trigger = pop.locator("#metagent-sw-panel-dlmm .metagent-sw-select-trigger").first();
    const list = pop.locator(".metagent-sw-select-list");
    await trigger.click();
    await expect(list).toBeVisible();
    await pop.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expectSettingsPage(pop, "dlmm", "DLMM positions");
    await pop.keyboard.press("Escape");
    await expectSettingsList(pop);
  });

  test("Escape with an armed delete disarms it first; a hotkey being recorded keeps Escape", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await row(pop, "createDlmm").click();
    await expectSettingsPage(pop, "createDlmm", "Create DLMM");
    await pop.locator("#metagent-sw-createDlmm-add").click();
    const trash = pop.locator("#metagent-sw-createDlmm-delete-1");
    await trash.click();
    await expect(trash).toHaveClass(/metagent-sw-delete-armed/);
    await pop.keyboard.press("Escape");
    await expect(trash).not.toHaveClass(/metagent-sw-delete-armed/);
    await expectSettingsPage(pop, "createDlmm", "Create DLMM");
    await expect(trash).toHaveCount(1);
    await pop.keyboard.press("Escape");
    await expectSettingsList(pop);

    await row(pop, "hotkeys").click();
    await expectSettingsPage(pop, "hotkeys", "Hotkeys");
    await pop.locator(".metagent-hotkey-btn").first().click();
    await pop.keyboard.press("Escape");
    await expectSettingsPage(pop, "hotkeys", "Hotkeys");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("a bottom tab always shows that tab's list, also when coming back", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await row(pop, "hotkeys").click();
    await expectSettingsPage(pop, "hotkeys", "Hotkeys");
    await pop.locator("#metagent-popup-tab-alerts").click();
    await expectAlertsList(pop);
    await row(pop, "discord").click();
    await expectAlertsPage(pop, "discord", "Discord alerts");
    await pop.locator("#metagent-popup-tab-settings").click();
    await expectSettingsList(pop);
    await pop.locator("#metagent-popup-tab-stats").click();
    await pop.locator("#metagent-popup-tab-alerts").click();
    await expectAlertsList(pop);
    expect(errorsOf(pop)).toEqual([]);
  });
});

// ───────────────────────── Saving on leave / row state ─────────────────────────
test.describe("saving on leave and row state", () => {
  test("Telegram fields typed then Back immediately are saved; row then shows On, the switch off shows Off", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await expectStatus(row(pop, "telegram"), /^not set up$/);
    await row(pop, "telegram").click();
    await expectAlertsPage(pop, "telegram", "Telegram alerts");
    await expect(pop.locator("#metagent-tg-token")).toBeVisible();
    const backBtn = await back(pop).elementHandle();
    // Type and press Back in one task: no debounce can save before leaving
    await pop.evaluate(([tok, b]) => {
      for (const [id, v] of [["metagent-tg-token", tok], ["metagent-tg-chatid", "42"]]) {
        const el = /** @type {HTMLInputElement} */ (document.getElementById(id));
        el.focus();
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
      /** @type {HTMLElement} */ (b).click();
    }, [TG_TOKEN, backBtn]);
    await expectAlertsList(pop);
    await expect.poll(() => storageGet(serviceWorker, ["metagent_tg_token", "metagent_tg_chat_id"])).toEqual({ metagent_tg_token: TG_TOKEN, metagent_tg_chat_id: "42" });
    await expectStatus(row(pop, "telegram"), /^On$/);
    await expect(row(pop, "telegram")).toHaveAccessibleName(/On$|On[^a-z]/i);

    await row(pop, "telegram").click();
    await pop.locator("#metagent-tg-enabled").evaluate((el) => /** @type {HTMLInputElement} */ (el).click());
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_tg_enabled"])).metagent_tg_enabled).toBe(false);
    await back(pop).click();
    await expectAlertsList(pop);
    await expectStatus(row(pop, "telegram"), /^Off$/);
    await expect(row(pop, "telegram")).toHaveAccessibleName(/Off$|Off[^a-z]/i);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Discord fields typed then Escape are saved; row shows On", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await row(pop, "discord").click();
    await expectAlertsPage(pop, "discord", "Discord alerts");
    await pop.evaluate(([tok, user]) => {
      for (const [id, v] of [["metagent-dc-token", tok], ["metagent-dc-userid", user]]) {
        const el = /** @type {HTMLInputElement} */ (document.getElementById(id));
        el.focus();
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }, [DC_TOKEN, DC_USER]);
    await pop.keyboard.press("Escape");
    await expectAlertsList(pop);
    await expect.poll(() => storageGet(serviceWorker, ["metagent_dc_token", "metagent_dc_user_id"])).toEqual({ metagent_dc_token: DC_TOKEN, metagent_dc_user_id: DC_USER });
    await expectStatus(row(pop, "discord"), /^On$/);
  });

  test("Settings DAMM % saves on Back and on leaving via another bottom tab, not per keystroke", async ({ context, extensionId, serviceWorker }) => {
    const stored = async () => (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill?.dammPercent;
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await row(pop, "damm").click();
    const field = pop.locator("#metagent-sw-damm-percent");
    const before = await stored();
    await field.fill("37");
    await pop.waitForTimeout(300);
    expect(await stored(), "typing doesn't save").toBe(before);
    await back(pop).click();
    await expectSettingsList(pop);
    await expect.poll(stored).toBe("37");

    await row(pop, "damm").click();
    await field.fill("43");
    await field.focus();
    await pop.locator("#metagent-popup-tab-stats").click();
    await expect.poll(stored).toBe("43");
  });

  test("Settings rows show an Unsaved changes dot only for sections with unsaved edits", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    const dot = (id) => row(pop, id).getByLabel("Unsaved changes", { exact: true });
    for (const [id] of SETTINGS) await expect(dot(id), `no dot on ${id} at start`).toBeHidden();
    await row(pop, "hotkeys").click();
    await expectSettingsPage(pop, "hotkeys", "Hotkeys");
    await pop.locator(".metagent-hotkey-btn").first().click();
    await pop.keyboard.press("Alt+K");
    await expect(pop.locator("#metagent-sw-hk-save")).toBeEnabled();
    await back(pop).click();
    await expectSettingsList(pop);
    await expect(dot("hotkeys"), "hotkeys row shows the unsaved dot").toBeVisible();
    for (const [id] of SETTINGS) if (id !== "hotkeys") await expect(dot(id), `no dot on ${id}`).toBeHidden();
    // Saving clears it
    await row(pop, "hotkeys").click();
    await pop.locator("#metagent-sw-hk-save").click();
    await back(pop).click();
    await expectSettingsList(pop);
    await expect(dot("hotkeys")).toBeHidden();
  });
});

// ───────────────────────── Opening on a section ─────────────────────────
test.describe("OPEN_POPUP with a section", () => {
  test("settings/hotkeys opens on the sub-page; Back shows the Settings list", async ({ context, extensionId, serviceWorker }) => {
    const pop = await requestOpen(context, extensionId, serviceWorker, { tab: "settings", section: "hotkeys" });
    await expect(pop.locator("#metagent-popup-tab-settings")).toHaveAttribute("aria-selected", "true");
    await expectSettingsPage(pop, "hotkeys", "Hotkeys");
    await back(pop).click();
    await expectSettingsList(pop);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Alerts sections open on their sub-page; Back shows the Alerts list", async ({ context, extensionId, serviceWorker }) => {
    for (const [id, , title] of ALERTS) {
      const pop = await requestOpen(context, extensionId, serviceWorker, { tab: "alerts", section: id });
      await expect(pop.locator("#metagent-popup-tab-alerts")).toHaveAttribute("aria-selected", "true");
      await expectAlertsPage(pop, id, title);
      await back(pop).click();
      await expectAlertsList(pop);
      await pop.close();
    }
  });

  test("other Settings sections open directly too", async ({ context, extensionId, serviceWorker }) => {
    for (const [id, label] of [["createDamm", "Create DAMM v2"], ["general", "General"]]) {
      const pop = await requestOpen(context, extensionId, serviceWorker, { tab: "settings", section: id });
      await expectSettingsPage(pop, id, label);
      await pop.close();
    }
  });

  test("no section or an unknown section opens the tab's list", async ({ context, extensionId, serviceWorker }) => {
    const cases = [
      [{ tab: "settings" }, "settings"],
      [{ tab: "alerts" }, "alerts"],
      [{ tab: "settings", section: "bogus" }, "settings"],
      [{ tab: "alerts", section: "nosuch" }, "alerts"],
      [{ tab: "alerts", section: "hotkeys" }, "alerts"],
      [{ tab: "settings", section: "telegram" }, "settings"],
    ];
    for (const [msg, tab] of cases) {
      const pop = await requestOpen(context, extensionId, serviceWorker, msg);
      await expect(pop.locator(`#metagent-popup-tab-${tab}`), JSON.stringify(msg)).toHaveAttribute("aria-selected", "true");
      if (tab === "settings") await expectSettingsList(pop);
      else await expectAlertsList(pop);
      expect(errorsOf(pop), JSON.stringify(msg)).toEqual([]);
      await pop.close();
    }
  });

  test("?view=tab: requested section opens there, Back shows the list, no horizontal scroll", async ({ context, extensionId, serviceWorker }) => {
    await serviceWorker.evaluate(() => { chrome.action.openPopup = async () => { throw new Error("no popup"); }; });
    const helper = await openPopup(context, extensionId);
    const [tabPage] = await Promise.all([
      context.waitForEvent("page", (p) => /popup\.html\?view=tab/.test(p.url())),
      helper.evaluate((m) => chrome.runtime.sendMessage(m), { type: OPEN_POPUP, tab: "alerts", section: "discord" }),
    ]);
    await tabPage.waitForLoadState();
    await expect(tabPage.locator("#metagent-popup-tab-alerts")).toHaveAttribute("aria-selected", "true");
    await expectAlertsPage(tabPage, "discord", "Discord alerts");
    await back(tabPage).click();
    await expectAlertsList(tabPage);
    expect(await tabPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  });
});

// ───────────────────────── Accessibility ─────────────────────────
test.describe("accessibility", () => {
  test("axe (serious + critical) clean on both lists and every sub-page", async ({ context, extensionId }) => {
    test.setTimeout(180_000);
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await expectSettingsList(pop);
    await axeClean(pop, "Settings list");
    for (const [id, label] of SETTINGS) {
      await row(pop, id).click();
      await expectSettingsPage(pop, id, label);
      await axeClean(pop, `Settings ${id}`);
      await back(pop).click();
    }
    await pop.locator("#metagent-popup-tab-alerts").click();
    await expectAlertsList(pop);
    await axeClean(pop, "Alerts list");
    for (const [id, , title] of ALERTS) {
      await row(pop, id).click();
      await expectAlertsPage(pop, id, title);
      await axeClean(pop, `Alerts ${id}`);
      await back(pop).click();
    }
    expect(errorsOf(pop)).toEqual([]);
  });
});
