// @ts-check
import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, wallet, mockApis, fakeAccountApi, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet, openPopup, showPopupTab, address } from "./fixtures.js";

const T = token({ seed: "popup", symbol: "POP", pools: [{ type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 }, { type: "DAMM v2", quote: "USDC", baseFee: 2 }] });
const settingsTab = async (pop, tab) => { await pop.locator("#metagent-popup-tab-settings").click(); await pop.locator(`#metagent-popup-row-${tab}`).click(); };
const alertsSection = async (pop, id) => { await showPopupTab(pop, "alerts"); await pop.locator(`#metagent-popup-row-${id}`).click(); };
const settingsCard = (pop) => pop.locator("#metagent-settings-overlay .metagent-settings-card");
const sessionGet = (sw, key) => sw.evaluate((k) => chrome.storage.session.get(k).then((r) => r[k] ?? null), key);

test.describe("popup", () => {
  test("4 nav tabs, Arrow/Home/End keys, Tab focus ring, switch track outline, Alerts Back/Escape & Account stats layout", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator("#metagent-popup-tab-portfolio")).toHaveAttribute("aria-selected", "true");
    await pop.locator("#metagent-popup-tab-portfolio").focus();
    for (const [key, tab] of [["ArrowRight", "discovery"], ["ArrowRight", "settings"], ["ArrowRight", "account"], ["Home", "portfolio"], ["End", "account"], ["ArrowRight", "portfolio"]]) {
      await pop.keyboard.press(key);
      await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
      await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toBeFocused();
    }
    await expect(pop.locator("#metagent-popup-panel-account")).toContainText("No email, no password");

    for (const tab of ["portfolio", "discovery", "settings", "account"]) {
      await showPopupTab(pop, tab);
      const missing = [];
      for (let i = 0; i < 25; i++) {
        await pop.keyboard.press("Tab");
        const r = await pop.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const target = el.classList.contains("metagent-switch-input") && el.nextElementSibling?.classList.contains("metagent-switch-track") ? el.nextElementSibling : el;
          const cs = getComputedStyle(target);
          return { id: el.id || el.className, visible: cs.outlineStyle !== "none" || cs.boxShadow !== "none" };
        });
        if (r && !r.visible && !missing.includes(r.id)) missing.push(r.id);
      }
      expect(missing, `${tab}: controls without focus indicator`).toEqual([]);
    }

    await settingsTab(pop, "damm");
    await pop.locator("#metagent-sw-damm-percent").focus();
    let switchFocused = false;
    for (let i = 0; i < 10; i++) {
      await pop.keyboard.press("Tab");
      const info = await pop.evaluate(() => {
        const el = document.activeElement;
        if (!el?.classList.contains("metagent-switch-input")) return null;
        const t = el.nextElementSibling;
        return { isTrack: Boolean(t?.classList.contains("metagent-switch-track")), outlineStyle: t ? getComputedStyle(t).outlineStyle : "none" };
      });
      if (info) { expect(info.isTrack).toBe(true); expect(info.outlineStyle).not.toBe("none"); switchFocused = true; break; }
    }
    expect(switchFocused).toBe(true);

    // Alerts Back & Escape focus return + nav tab leaves + no Stats page/mascot
    const nav = pop.locator("#metagent-popup-tab-settings"), row = pop.locator("#metagent-popup-row-telegram");
    await nav.click(); await row.click();
    await expect(pop.locator("#metagent-notifications-overlay")).toBeVisible();
    await expect(pop.locator("#metagent-settings-overlay")).toBeHidden();
    await expect(nav).toHaveAttribute("aria-selected", "true");
    await pop.locator("#metagent-notifications-overlay").getByRole("button", { name: "Back" }).first().click();
    await expect(row).toBeFocused();
    await row.click(); await pop.keyboard.press("Escape"); await expect(row).toBeFocused();
    await row.click(); await nav.click(); await expect(pop.locator("#metagent-settings-overlay")).toBeVisible();
    await showPopupTab(pop, "alerts");
    await pop.locator("#metagent-popup-row-watchlist").click(); await pop.keyboard.press("Escape");
    await expect(pop.locator("#metagent-popup-row-watchlist")).toBeFocused();

    await pop.locator("#metagent-popup-tab-account").click();
    await expect(pop.locator("#metagent-popup-panel-stats")).toHaveCount(0);
    await expect(pop.locator("#metagent-popup-account-row-stats, #metagent-popup-account-row-alerts")).toHaveCount(0);
    await expect(pop.getByRole("button", { name: "Scan this page" })).toHaveCount(0);
    await expect(pop.getByRole("img", { name: /MetAgent mascot/ })).toHaveCount(0);
    expect(await pop.locator("#metagent-popup-nav [role=tab]").count()).toBe(4);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Account counters + Period radio persistence & page widget buttons/Alt+S/tab fallback", async ({ context, page, extensionId, serviceWorker }) => {
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await serviceWorker.evaluate(() => chrome.storage.session.set({ metagent_popup_tab: { tab: "stats", section: null } }));
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator("#metagent-popup-tab-account")).toHaveAttribute("aria-selected", "true");
    const panel = pop.locator("#metagent-popup-panel-account");
    await expect(panel.getByRole("group", { name: "Tokens scanned" })).toContainText("1");
    await expect(panel.getByRole("group", { name: "Pools opened" })).toContainText("0");
    await expect(panel.getByRole("group", { name: "Time saved" })).toContainText("30 s");
    await expect(panel.getByRole("group", { name: "Time saved" })).toContainText("saved for you this week (estimate)");
    const radio = (name) => panel.getByRole("radiogroup", { name: "Period" }).getByRole("radio", { name });
    await expect(radio("7 days")).toHaveAttribute("aria-checked", "true");
    await radio("7 days").focus(); await pop.keyboard.press("End");
    await expect(radio("All time")).toHaveAttribute("aria-checked", "true");
    await expect(radio("All time")).toBeFocused();
    await expect(panel.getByRole("group", { name: "Time saved" })).toContainText("so far");
    await expect.poll(() => storageGet(serviceWorker, "metagent_stats_period").then((r) => r.metagent_stats_period)).toBe("all");
    await pop.locator("#metagent-popup-tab-settings").click();
    await pop.locator("#metagent-popup-tab-account").click();
    await expect(radio("All time")).toHaveAttribute("aria-checked", "true");
    await pop.close();

    // Widget gear/bell/Alt+S openPopup + fallback to popup.html?view=tab
    await serviceWorker.evaluate(() => { globalThis.__popupOpens = 0; chrome.action.openPopup = async () => { globalThis.__popupOpens++; }; });
    const opens = () => serviceWorker.evaluate(() => globalThis.__popupOpens);
    await inShadow(page, "#metagent-btn-settings").click(); await expect.poll(opens).toBe(1);
    expect(await sessionGet(serviceWorker, "metagent_popup_tab")).toEqual({ tab: "settings", section: null });
    await inShadow(page, "#metagent-btn-notifications").click(); await expect.poll(opens).toBe(2);
    expect(await sessionGet(serviceWorker, "metagent_popup_tab")).toEqual({ tab: "alerts", section: null });
    await page.keyboard.press("Alt+S"); await expect.poll(opens).toBe(3);
    expect(await sessionGet(serviceWorker, "metagent_popup_tab")).toEqual({ tab: "settings", section: null });
    await expect(inShadow(page, "#metagent-settings-overlay")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-notifications-overlay")).toHaveCount(0);

    await serviceWorker.evaluate(() => { chrome.action.openPopup = async () => { throw new Error("no popup"); }; });
    const [tabPage] = await Promise.all([context.waitForEvent("page"), inShadow(page, "#metagent-btn-notifications").click()]);
    await tabPage.waitForLoadState();
    expect(tabPage.url()).toMatch(/popup\.html\?view=tab$/);
    await expect(tabPage.locator("#metagent-popup-tab-settings")).toHaveAttribute("aria-selected", "true");
    await expect(tabPage.locator("#metagent-popup-settings-menu")).toBeVisible();
    await expect(tabPage.locator("#metagent-popup-row-telegram")).toBeFocused();
    await expect.poll(() => sessionGet(serviceWorker, "metagent_popup_tab")).toBeNull();
    expect(await tabPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    expect(page.metagentErrors).toEqual([]);
  });

  test("accessibility (axe) & 420x600 fit + screenshots on every tab", async ({ context, extensionId }, testInfo) => {
    const pop = await openPopup(context, extensionId, { tab: "account" });
    const bad = {};
    for (const tab of ["portfolio", "discovery", "settings", "account"]) {
      await showPopupTab(pop, tab);
      await pop.waitForTimeout(300);
      const res = await new AxeBuilder({ page: pop }).withTags(["wcag2a", "wcag2aa"]).analyze();
      bad[tab] = res.violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help}`);
      test.info().annotations.push({ type: `axe ${tab}`, description: bad[tab].join(" | ") || "clean" });
      const overflow = await pop.evaluate(() => ({ x: document.documentElement.scrollWidth > window.innerWidth, w: document.getElementById("metagent-popup").offsetWidth, h: document.getElementById("metagent-popup").offsetHeight }));
      expect.soft(overflow, tab).toEqual({ x: false, w: 420, h: 600 });
      await pop.screenshot({ path: testInfo.outputPath(`popup-${tab}.png`) });
    }
    expect.soft(Object.values(bad).reduce((n, r) => n + r.length, 0), "serious/critical axe violations").toBe(0);
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup settings", () => {
  test("7 sections, hotkeys, DAMM % lifecycle + cross-tab guard, dropdown close & header/footer DOM reuse", async ({ context, extensionId, serviceWorker }) => {
    let pop = await openPopup(context, extensionId, { tab: "settings" });
    for (const tab of ["position", "wallet", "hotkeys", "dlmm", "damm", "createDlmm", "createDamm"]) {
      await settingsTab(pop, tab);
      await expect(pop.locator(`#metagent-sw-panel-${tab}`)).toBeVisible();
    }

    await settingsTab(pop, "hotkeys");
    const rec = pop.locator(".metagent-hotkey-btn").first();
    await rec.click(); await pop.keyboard.press("Alt+F");
    await expect(pop.locator(".metagent-hotkey-conflict-msg").first()).toBeVisible();
    await rec.click(); await pop.keyboard.press("Tab");
    await expect(pop.locator(".metagent-hotkey-conflict-msg").first()).toHaveText("Without Alt or Ctrl/Cmd, use a letter or digit");
    await expect(rec).toContainText("F");
    await rec.click(); await pop.keyboard.press("Alt+K");
    await pop.locator("#metagent-sw-hk-save").click();
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_hotkeys"])).metagent_hotkeys?.toggleWidget?.code).toBe("KeyK");
    await expect(pop.locator(".metagent-sw-message")).toHaveText("Hotkeys saved ✓");

    // DAMM % doesn't save on keystroke, saves on tab switch, Back, and popup close; external update preserved
    const storedDamm = async () => (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill?.dammPercent;
    await settingsTab(pop, "damm");
    let field = pop.locator("#metagent-sw-damm-percent");
    const before = await storedDamm();
    await field.fill("37"); await pop.waitForTimeout(300);
    expect(await storedDamm()).toBe(before);
    await pop.locator("#metagent-popup-tab-portfolio").click(); await expect.poll(storedDamm).toBe("37");
    await settingsTab(pop, "damm"); await field.fill("39");
    await pop.getByRole("button", { name: "Back" }).click(); await expect.poll(storedDamm).toBe("39");
    await settingsTab(pop, "damm"); field = pop.locator("#metagent-sw-damm-percent");
    await field.fill("41"); await field.focus(); await pop.close({ runBeforeUnload: true });
    await expect.poll(storedDamm).toBe("41");

    pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "damm");
    await expect(pop.locator("#metagent-sw-damm-percent")).toHaveValue("41");
    await pop.locator("#metagent-sw-damm-percent").fill("37"); await pop.locator("#metagent-sw-damm-percent").blur();
    await expect.poll(storedDamm).toBe("37");
    const curQf = (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill;
    await storageSet(serviceWorker, { metagent_quickfill: { ...curQf, dammPercent: "55" } });
    await expect(pop.locator("#metagent-sw-damm-percent")).toHaveValue("55");
    await pop.locator("#metagent-popup-tab-portfolio").click(); await pop.waitForTimeout(250);
    expect(await storedDamm()).toBe("55");

    // Dropdown closes on outside click / Escape / section switch
    await settingsTab(pop, "createDlmm");
    const trigger = pop.locator(".metagent-sw-select-trigger").first(), list = pop.locator(".metagent-sw-select-list");
    await trigger.click(); await expect(list).toBeVisible();
    const nameField = pop.locator("#metagent-sw-panel-createDlmm input[type='text']").first();
    await nameField.click(); await expect(list).toHaveCount(0); await expect(nameField).toBeFocused();
    await trigger.click(); await expect(list).toBeVisible();
    await pop.keyboard.press("Escape"); await expect(list).toHaveCount(0); await expect(settingsCard(pop)).toBeVisible();
    await trigger.click(); await expect(list).toBeVisible();
    await settingsTab(pop, "dlmm");

    // Header/footer DOM nodes reused across section switches and switch clicks
    const parts = [".metagent-modal-header", ".metagent-sw-footer"];
    await pop.evaluate((sels) => sels.forEach((s) => { document.querySelector(`#metagent-settings-overlay ${s}`).__keep = s; }), parts);
    await settingsTab(pop, "damm");
    await expect(pop.locator("#metagent-sw-damm-autofill")).toBeChecked();
    await pop.locator("label[for='metagent-sw-damm-autofill']").click();
    await expect(pop.locator("#metagent-sw-damm-autofill")).not.toBeChecked();
    expect(await pop.evaluate((sels) => sels.map((s) => document.querySelector(`#metagent-settings-overlay ${s}`)?.__keep ?? null), parts)).toEqual(parts);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("delete arming/Escape/2-click, legacy sections->position, list summaries/dirty dot & createDamm Quote/compoundPct", async ({ context, extensionId, serviceWorker }) => {
    for (const section of ["colours", "backup", "general"]) {
      await serviceWorker.evaluate((s) => chrome.storage.session.set({ metagent_popup_tab: { tab: "settings", section: s } }), section);
      const p = await openPopup(context, extensionId);
      await expect(p.locator("#metagent-sw-panel-position")).toBeVisible();
      await expect(p.locator(".metagent-sw-theme, #metagent-sw-export, #metagent-sw-import")).toHaveCount(0);
      await p.close();
    }

    const pop = await openPopup(context, extensionId, { tab: "settings" });
    const value = (id) => pop.locator(`#metagent-popup-row-${id} .metagent-popup-row-value`);
    await expect(pop.locator("#metagent-popup-settings-status")).toHaveText("All saved");
    await expect(value("position")).toHaveText("Bottom right");
    await expect(value("wallet")).toHaveText("Not set");
    await expect(value("hotkeys")).toHaveText("13 set");
    await expect(value("dlmm")).toHaveText("1 strategy");

    await pop.locator("#metagent-popup-row-wallet").click();
    await pop.locator("#metagent-sw-wallet").fill("So11111111111111111111111111111111111111112");
    await pop.locator(".metagent-popup-back:visible").click();
    await expect(value("wallet")).toHaveText("So11…1112");
    await pop.locator("#metagent-popup-row-damm").click();
    await pop.locator("#metagent-sw-damm-percent").fill("25");
    await pop.keyboard.press("Escape");
    await expect(value("damm")).toHaveText(/^25%/);

    // Delete strategy arming, Escape, slot isolation & 2-click deletion
    await settingsTab(pop, "createDlmm");
    const trash = (slot) => pop.locator(`#metagent-sw-createDlmm-delete-${slot}`);
    await expect(trash(0)).toBeDisabled();
    await pop.locator("#metagent-sw-createDlmm-add").click();
    await expect(trash(1)).toBeEnabled();
    await trash(1).click();
    await expect(trash(1)).toHaveClass(/metagent-sw-delete-armed/);
    await expect(trash(1)).toHaveAttribute("aria-label", "Confirm deleting strategy 2");
    await expect(trash(1).locator("span")).toHaveCount(0);
    await pop.keyboard.press("Escape");
    await expect(trash(1)).not.toHaveClass(/metagent-sw-delete-armed/);
    await expect(pop.locator(".metagent-sw-delete-btn")).toHaveCount(1);
    await expect(trash(0)).toHaveCount(0);
    await pop.locator("#metagent-sw-createDlmm-slot-0").click();
    await expect(trash(1)).toHaveCount(0);
    await trash(0).click(); await trash(0).click();
    await expect(trash(1)).toHaveCount(0); await expect(trash(0)).toBeDisabled();
    await expect(pop.locator(".metagent-sw-message")).toContainText("moved up one hotkey");
    const [discard, save] = await Promise.all(["discard", "save"].map((b) => pop.locator(`#metagent-sw-createDlmm-${b}`).boundingBox()));
    expect(Math.abs(discard.y - save.y)).toBeLessThan(2);

    // createDamm slots, Quote arrows, compoundPct indentation & dirty dot
    await settingsTab(pop, "createDamm");
    await expect(pop.locator("#metagent-sw-createDamm-slot-0")).toHaveAttribute("aria-current", "true");
    await pop.locator("#metagent-sw-createDamm-add").click();
    await expect(pop.locator("#metagent-sw-createDamm-slot-1")).toHaveAttribute("aria-current", "true");
    await expect(pop.locator("#metagent-sw-createDamm-hotkey")).not.toBeEmpty();
    await pop.locator("#metagent-sw-createDamm-quote-0").click();
    await pop.keyboard.press("ArrowRight");
    await expect(pop.locator("#metagent-sw-createDamm-quote-1")).toHaveAttribute("aria-checked", "true");
    await expect(pop.locator("#metagent-sw-createDamm-quote-1")).toBeFocused();
    await expect(pop.locator("#metagent-sw-createDamm-compoundPct")).toHaveCount(0);
    await pop.locator("#metagent-sw-createDamm-collection").click();
    await pop.locator(".metagent-sw-select-option", { hasText: "Quote + Compounding" }).click();
    await expect(pop.locator(".metagent-sw-field-sub #metagent-sw-createDamm-compoundPct")).toBeVisible();
    await expect(pop.locator("#metagent-sw-createDamm-slot-1 .metagent-sw-dirty-dot")).toBeVisible();

    await settingsTab(pop, "dlmm");
    await pop.locator("#metagent-sw-dlmm-name").fill("Changed");
    await pop.locator(".metagent-popup-back:visible").click();
    await expect(pop.locator("#metagent-popup-settings-status")).toHaveText("Unsaved changes");
    await expect(pop.locator("#metagent-popup-row-dlmm .metagent-sw-dirty-dot")).toBeVisible();
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup alerts", () => {
  const SAVED = { metagent_tg_token: "123456789:FAKE_saved_token_not_a_real_bot_00", metagent_tg_chat_id: "777" };
  const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
  const DC_USER = "123456789012345678";

  test("TG early leave/blur/chatId load race safety, validation/eye/API errors & Discord flow", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, SAVED);
    const p1 = await openPopup(context, extensionId);
    await p1.evaluate(() => { document.getElementById("metagent-popup-tab-settings").click(); document.getElementById("metagent-popup-row-telegram").click(); document.getElementById("metagent-popup-tab-portfolio").click(); });
    await p1.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(SAVED))).toEqual(SAVED);
    await alertsSection(p1, "telegram");
    await expect(p1.locator("#metagent-tg-token")).toHaveValue(SAVED.metagent_tg_token);
    await p1.close();

    const p2 = await openPopup(context, extensionId);
    await p2.evaluate(() => {
      document.getElementById("metagent-popup-tab-settings").click(); document.getElementById("metagent-popup-row-telegram").click();
      for (const id of ["metagent-tg-token", "metagent-tg-chatid"]) { const el = document.getElementById(id); el?.focus(); el?.dispatchEvent(new FocusEvent("blur")); }
    });
    await p2.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(SAVED))).toEqual(SAVED);
    await p2.close();

    const p3 = await openPopup(context, extensionId);
    await p3.evaluate(() => {
      document.getElementById("metagent-popup-tab-settings").click(); document.getElementById("metagent-popup-row-telegram").click();
      const chat = /** @type {HTMLInputElement} */ (document.getElementById("metagent-tg-chatid"));
      chat.value = "888"; chat.dispatchEvent(new Event("input", { bubbles: true })); chat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await p3.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(SAVED))).toEqual({ metagent_tg_token: SAVED.metagent_tg_token, metagent_tg_chat_id: "888" });
    await p3.close();

    // TG success + masked + Discord success
    await storageSet(serviceWorker, { metagent_tg_token: "", metagent_tg_chat_id: "", metagent_dc_identified: [DC_TOKEN.split(".")[0]] });
    const apis = await mockApis(context, [T]);
    const pop = await openPopup(context, extensionId, { tab: "alerts", section: "telegram" });
    await pop.locator("#metagent-tg-token").fill("123456789:FAKE_test_token_not_a_real_bot_00");
    await pop.locator("#metagent-tg-chatid").fill("42");
    await pop.locator("#metagent-btn-test-telegram").click();
    await expect(pop.locator("#metagent-btn-test-telegram")).toContainText("Delivered");
    expect(apis.calls.filter((c) => c.api === "telegram")).toHaveLength(1);
    await expect(pop.locator("#metagent-tg-token")).toHaveAttribute("type", "text");
    await expect(pop.locator("#metagent-tg-token")).toHaveClass(/metagent-is-masked/);

    await alertsSection(pop, "discord");
    await expect(pop.locator("#metagent-dc-status-chip")).toContainText("Setup Required");
    await pop.locator("#metagent-dc-token").fill(DC_TOKEN);
    await pop.locator("#metagent-dc-userid").fill(DC_USER);
    await expect(pop.locator("#metagent-dc-status-chip")).toContainText("Active");
    await pop.locator("#metagent-btn-test-discord").click();
    await expect(pop.locator("#metagent-btn-test-discord")).toContainText("Delivered", { timeout: 15000 });
    const rest = apis.calls.filter((c) => c.api === "discord");
    expect(rest.map((c) => c.path)).toEqual(["/users/@me/channels", "/channels/111111111111111111/messages"]);
    expect(rest.every((c) => c.auth === `Bot ${DC_TOKEN}`)).toBe(true);
    expect(rest[0].body).toEqual({ recipient_id: DC_USER });
    expect(await storageGet(serviceWorker, ["metagent_dc_identified", "metagent_dc_token", "metagent_dc_user_id"])).toEqual({
      metagent_dc_identified: [DC_TOKEN.split(".")[0]], metagent_dc_token: DC_TOKEN, metagent_dc_user_id: DC_USER,
    });
    await expect(pop.locator("#metagent-dc-token")).toHaveClass(/metagent-is-masked/);
    await pop.close();

    // Error cases (TG missing chatId/eye/400 + Discord malformed ID/403)
    await storageSet(serviceWorker, { metagent_tg_token: "", metagent_tg_chat_id: "", metagent_dc_token: "", metagent_dc_user_id: "", metagent_dc_identified: [DC_TOKEN.split(".")[0]] });
    const errApis = await mockApis(context, [T], { telegramError: "Bad Request: chat not found", discordError: { status: 403, code: 50007, message: "Cannot send messages to this user" } });
    const ep = await openPopup(context, extensionId, { tab: "alerts", section: "telegram" });
    const note = ep.locator("#metagent-autosave-indicator");
    await ep.locator("#metagent-tg-token").fill("123456789:FAKE_test_token_not_a_real_bot_00");
    await ep.locator("#metagent-btn-test-telegram").evaluate((b) => b.click());
    await expect(note).toHaveText("Enter the chat ID first.");
    await expect(note).toHaveClass(/is-error/);
    await ep.waitForTimeout(1000);
    await expect(note).toHaveText("Enter the chat ID first.");
    await expect(ep.locator("#metagent-tg-chatid")).toBeFocused();
    await expect(ep.locator("#metagent-tg-chatid")).toHaveClass(/is-invalid/);
    await expect.poll(async () => { const [v, w] = await computedVsExpected(ep.locator("#metagent-tg-chatid"), "border-top-color", "var(--metagent-ui-field-error, #EF4444)"); return v === w || v; }, { timeout: 1500 }).toBe(true);
    const eye = ep.locator(".metagent-input-eye-btn").first();
    await eye.click(); await expect(eye).toHaveClass(/is-revealed/);
    await ep.locator("#metagent-tg-chatid").fill("42");
    await ep.locator("#metagent-btn-test-telegram").click();
    await expect(ep.locator("#metagent-btn-test-telegram")).toContainText("Failed");
    await expect(note).toHaveText("Telegram: Bad Request: chat not found");
    await expect(note).toHaveText("Saved automatically ✓", { timeout: 10000 });
    await expect(note).not.toHaveClass(/is-error/);

    await alertsSection(ep, "discord");
    await ep.locator("#metagent-dc-token").fill(DC_TOKEN);
    await ep.locator("#metagent-dc-userid").fill("@me");
    await ep.locator("#metagent-btn-test-discord").click();
    await expect(note).toHaveText("Your user ID is 17–20 digits.");
    await expect(ep.locator("#metagent-dc-userid")).toBeFocused();
    expect(errApis.calls.filter((c) => c.api === "discord")).toHaveLength(0);
    await ep.locator("#metagent-dc-userid").fill(DC_USER);
    await ep.locator("#metagent-btn-test-discord").click();
    await expect(ep.locator("#metagent-btn-test-discord")).toContainText("Failed", { timeout: 15000 });
    await expect(note).toContainText("Discord: Discord won't deliver a DM");
    expect(ep.metagentErrors).toEqual([]);
  });

  test("Alerts keyboard sub-pages, Setup|How-to switch & live watchlist/storage row counts", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    const title = pop.locator("#metagent-notif-title");
    await expect(pop.locator("#metagent-popup-settings-menu")).toBeVisible();
    await expect(pop.locator("#metagent-popup-row-telegram")).toContainText("Not set up");
    await expect(pop.locator("#metagent-popup-row-watchlist")).toContainText("No tokens");
    await expect(pop.locator("#metagent-notif-pane-telegram")).toBeHidden();

    await pop.locator("#metagent-popup-row-discord").focus();
    await pop.keyboard.press("Enter");
    await expect(title).toHaveText("Discord alerts");
    await expect(pop.locator("#metagent-notif-pane-discord")).toBeVisible();
    await pop.keyboard.press("Escape");
    await expect(pop.locator("#metagent-popup-row-discord")).toBeFocused();
    await pop.locator("#metagent-popup-row-watchlist").click();
    await expect(title).toHaveText("Watchlist");
    await expect(pop.locator("#metagent-pending-notifs-list")).not.toContainText("POP");
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: T.mint, symbol: "POP", name: "Popup Token", poolType: "dlmm", addedAt: Date.now() }] });
    await expect(pop.locator("#metagent-pending-notifs-list")).toContainText("POP");
    await pop.getByRole("button", { name: "Back" }).click();
    await expect(pop.locator("#metagent-popup-row-watchlist")).toBeFocused();

    await pop.locator("#metagent-popup-row-telegram").click();
    await expect(title).toHaveText("Telegram alerts");
    await pop.locator("#metagent-tg-view-guide").click();
    await expect(pop.locator("#metagent-tg-guide")).toBeVisible();
    await expect(pop.locator("#metagent-tg-setup")).toBeHidden();
    await expect(pop.locator("#metagent-tg-view-guide")).toHaveAttribute("aria-pressed", "true");
    await pop.locator("#metagent-tg-view-setup").click();
    await expect(pop.locator("#metagent-tg-token")).toBeVisible();
    await pop.locator("#metagent-notif-pane-telegram [data-open-guide='tg']").click();
    await expect(pop.locator("#metagent-tg-guide")).toBeVisible();
    await alertsSection(pop, "discord");
    await pop.locator("#metagent-dc-view-guide").click();
    await expect(pop.locator("#metagent-dc-guide")).toContainText("Copy User ID");

    await showPopupTab(pop, "alerts");
    const row = (id) => pop.locator(`#metagent-popup-row-${id} .metagent-popup-row-value`);
    const item = (mint, symbol) => ({ mint, symbol, name: symbol, poolType: "all", addedAt: Date.now() });
    await expect(row("watchlist")).toHaveText("1 token");
    await storageSet(serviceWorker, { metagent_pending_notifs: [item(T.mint, "POP"), item("So11111111111111111111111111111111111111112", "SOL")] });
    await expect(row("watchlist")).toHaveText("2 tokens");
    await storageSet(serviceWorker, { metagent_tg_token: SAVED.metagent_tg_token, metagent_tg_chat_id: "777" });
    await expect(row("telegram")).toHaveText("On");
    await storageSet(serviceWorker, { metagent_tg_enabled: false });
    await expect(row("telegram")).toHaveText("Off");
    await expect(row("discord")).toHaveText("Not set up");
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup portfolio", () => {
  test("empty -> Add wallet, monograms, dark drawer axe, topbar truncation & copy toast", async ({ context, extensionId, serviceWorker }, info) => {
    await mockApis(context, []);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const emptyPop = await openPopup(context, extensionId);
    await expect(emptyPop.locator("#metagent-portfolio-total")).toBeVisible();
    await expect(emptyPop.locator(".metagent-portfolio-body")).toBeEmpty();
    await expect(emptyPop.getByText("Watch your LP positions")).toHaveCount(0);
    await expect(emptyPop.locator("#metagent-portfolio-wallet-name, #metagent-portfolio-copy")).toHaveCount(0);
    if (process.env.PF_SHOTS) await emptyPop.screenshot({ path: `${process.env.PF_SHOTS}/empty-${info.project.name}.png` });
    await emptyPop.locator("#metagent-portfolio-wallets").click();
    const d0 = emptyPop.locator(".metagent-wd");
    await expect(d0.getByRole("heading")).toHaveText(["Wallets"]);
    await expect(d0.getByRole("button", { name: /Track a wallet|Add my wallet/ })).toHaveCount(0);
    await d0.getByRole("button", { name: "Add wallet" }).click();
    await expect(d0.getByRole("heading", { name: "Add wallet" })).toBeVisible();
    await d0.getByLabel("Wallet address").fill(address("pf:new"));
    await d0.getByLabel("Name (optional)").fill("Whale 1");
    await d0.getByRole("button", { name: "Save wallet" }).click();
    await expect(emptyPop.locator("#metagent-portfolio-wallets")).toHaveAttribute("aria-label", "Wallets: Whale 1");
    await emptyPop.close();

    const main = address("pf:main"), whale = address("pf:whale");
    await storageSet(serviceWorker, {
      metagent_portfolio_wallets: [{ address: main, name: "Main wallet", group: "mine" }, { address: whale, name: "🐳 Whale", group: "tracker" }],
      metagent_portfolio_selected: main,
    });
    const pop = await openPopup(context, extensionId);
    const btn = pop.locator("#metagent-portfolio-wallets");
    await expect(btn).toHaveText("MW");
    await expect(btn).toHaveAttribute("aria-label", /Main wallet/);
    expect((await pop.locator("#metagent-portfolio-total").boundingBox()).x).toBeLessThan((await pop.locator("#metagent-portfolio-pnl").boundingBox()).x);
    await btn.click();
    const drawer = pop.locator(".metagent-wd");
    await expect(drawer.locator(".metagent-wd-avatar-letters")).toHaveText(["MW", "🐳W"]);
    expect(await drawer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(7, 5, 15)");
    expect((await new AxeBuilder({ page: pop }).include(".metagent-wd").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
    await expect(drawer.getByText("All wallets")).toHaveCount(0);
    await drawer.getByRole("button", { name: /^🐳 Whale,/ }).click();
    await pop.keyboard.press("Escape");
    await expect(btn).toHaveText("🐳W");

    // Long name truncation + Copy toast
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: main, name: "WWWWWWWWWWWWWWWWWWWWWWWW" }], metagent_portfolio_selected: main });
    const p2 = await openPopup(context, extensionId);
    const name = p2.locator("#metagent-portfolio-wallet-name");
    await expect(name).toHaveText("WWWWWWWWWWWWWWWWWWWWWWWW");
    const [nb, ub] = [await name.boundingBox(), await p2.locator(".metagent-portfolio-units").boundingBox()];
    expect(nb.x + nb.width).toBeLessThan(ub.x);
    expect(await p2.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await p2.getByRole("button", { name: "Copy wallet address" }).click();
    expect(await p2.evaluate(() => navigator.clipboard.readText())).toBe(main);
    const toast = p2.locator("#metagent-toast");
    await expect(toast).toHaveText("Address copied");
    await expect(toast).toHaveAttribute("role", "status");
    await expect(p2.locator(".metagent-wd")).toHaveCount(0);
    await expect(toast).toHaveCount(0, { timeout: 4000 });
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Jupiter logos: monograms first, 404 fallback & height invariant", async ({ context, extensionId, serviceWorker }) => {
    const lp = wallet({ seed: "pf6", closed: 0, extraOpen: 1 });
    await mockApis(context, [], { wallets: [lp] });
    const asked = []; let release;
    const gate = new Promise((r) => { release = r; });
    await context.route(/\/v1\/token-logos/, async (r) => {
      const mints = new URL(r.request().url()).searchParams.get("mints").split(",");
      asked.push(mints);
      await gate;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ logos: Object.fromEntries(mints.map((m, i) => [m, i === 0 ? null : `https://static.datapi.jup.ag/token-icons/${m}.webp`])) }) });
    });
    const png = fs.readFileSync("assets/icons/logos/default.png");
    await context.route(/static\.datapi\.jup\.ag/, (r) => (r.request().url().includes("So1111") ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "image/png", body: png })));
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: lp.address, name: "Main Wallet" }], metagent_portfolio_selected: lp.address });
    const pop = await openPopup(context, extensionId);
    const cards = pop.locator(".metagent-portfolio-card");
    await expect(cards).toHaveCount(2);
    await expect(pop.locator(".metagent-portfolio-tokens").first()).toHaveAttribute("aria-hidden", "true");
    await expect(pop.locator(".metagent-portfolio-logo")).toHaveCount(0);
    const before = await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    release();
    await expect(pop.locator(".metagent-portfolio-mono")).toHaveCount(3);
    await expect(pop.locator("img.metagent-portfolio-logo")).toHaveCount(1);
    await expect.poll(() => pop.locator("img.metagent-portfolio-logo").evaluateAll((els) => els.every((i) => i.complete && i.naturalWidth > 0))).toBe(true);
    await expect(pop.locator("img.metagent-portfolio-logo").first()).toHaveAttribute("alt", "");
    await expect(pop.locator("img.metagent-portfolio-logo").first()).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))).toEqual(before);
    expect(asked.length).toBe(1);
    expect(pop.metagentErrors.filter((e) => !/Failed to load resource: .*404/.test(e))).toEqual([]);
  });

  test("cached Jupiter logos appear in first paint of reopened popup", async ({ context, extensionId, serviceWorker }) => {
    const lp7 = wallet({ seed: "pf7", closed: 0, extraOpen: 1 });
    await mockApis(context, [], { wallets: [lp7] });
    let asked7 = 0, hold7 = false;
    await context.route(/\/v1\/token-logos/, (r) => { asked7++; if (hold7) return; const mints = new URL(r.request().url()).searchParams.get("mints").split(","); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ logos: Object.fromEntries(mints.map((m) => [m, `https://static.datapi.jup.ag/token-icons/${m}.webp`])) }) }); });
    const png = fs.readFileSync("assets/icons/logos/default.png");
    await context.route(/static\.datapi\.jup\.ag/, (r) => r.fulfill({ status: 200, contentType: "image/png", body: png }));
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: lp7.address, name: "Main Wallet" }], metagent_portfolio_selected: lp7.address });
    const first = await openPopup(context, extensionId);
    await expect(first.locator("img.metagent-portfolio-logo")).toHaveCount(4);
    await expect.poll(async () => Object.keys((await storageGet(serviceWorker, "metagent_token_logos"))?.metagent_token_logos || {}).length).toBeGreaterThan(0);
    await first.close();

    hold7 = true;
    const prev = asked7;
    await context.addInitScript(() => {
      new MutationObserver((_, mo) => { if (!document.querySelector(".metagent-portfolio-card")) return; window.__firstCardLogos = document.querySelectorAll("img.metagent-portfolio-logo").length; mo.disconnect(); }).observe(document, { subtree: true, childList: true });
    });
    const reopen = await openPopup(context, extensionId);
    await expect(reopen.locator(".metagent-portfolio-card")).toHaveCount(2);
    expect(await reopen.evaluate(() => window.__firstCardLogos)).toBe(4);
    expect(asked7).toBe(prev);
    expect(reopen.metagentErrors).toEqual([]);
  });

  test("DLMM pools + DAMM v2, bins canvas, Flip/OOR, group fold, SOL switch & drawer hover/rename/delete", async ({ context, extensionId, serviceWorker }) => {
    const lp = wallet({ seed: "pf6", closed: 0, extraOpen: 1 });
    await mockApis(context, [], { wallets: [lp], delayMs: 400 });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: lp.address, name: "Main Wallet" }], metagent_portfolio_selected: lp.address });
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator("#metagent-portfolio-refresh")).toHaveAttribute("aria-busy", "true");
    await expect(pop.getByText(/Loading (more )?positions…/)).toHaveCount(0);
    await expect(pop.locator(".is-skeleton")).toHaveCount(0);

    const list = pop.getByRole("list", { name: "Open positions" }), heads = list.locator(".metagent-portfolio-group-head");
    await expect(heads).toHaveCount(2);
    await expect(pop.locator("#metagent-portfolio-refresh")).toHaveAttribute("aria-busy", "false");
    const [dlmm, damm] = [heads.nth(0), heads.nth(1)];
    await expect(dlmm).toContainText("DLMM"); await expect(dlmm).toContainText("2 positions"); await expect(dlmm).toContainText("Fees $0.80");
    await expect(damm).toContainText("DAMM v2");
    await expect(dlmm).toHaveAttribute("aria-expanded", "true"); await expect(damm).toHaveAttribute("aria-expanded", "true");
    expect((await dlmm.boundingBox()).y - (await pop.locator("#metagent-popup-panel-portfolio").boundingBox()).y).toBeLessThanOrEqual(180);

    const pools = list.locator("article.metagent-portfolio-pool"), cards = list.locator(".metagent-portfolio-card");
    await expect(pools).toHaveCount(1); await expect(cards).toHaveCount(2);
    const boxes = await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [r.width, r.height]));
    for (const [w, h] of boxes) { expect(Math.abs(h - boxes[0][1])).toBeLessThanOrEqual(1); expect(w).toBe(boxes[0][0]); }
    expect(await cards.first().evaluate((el) => [getComputedStyle(el).backdropFilter, getComputedStyle(el).backgroundColor])).toEqual(["blur(4px)", "rgba(16, 10, 31, 0.5)"]);

    const figs = (c) => c.locator(".metagent-portfolio-grid .metagent-portfolio-fig").evaluateAll((els) => els.map((el) => [el.querySelector(".metagent-portfolio-fig-label").textContent.trim(), el.querySelector(".metagent-portfolio-fig-value").textContent.trim()]));
    const pool = pools.first();
    await expect(pool).toContainText("TEST / SOL"); await expect(pool).toContainText("Bin step 80 · Fee 0.8%");
    expect(await figs(pool)).toEqual([["PnL", "+$3.00"], ["Your liquidity", "$160.00"], ["Claimable fees", "$0.80"], ["24h Fee/TVL", "0.40%"], ["Pool price", "1.05 SOL/TEST"], ["Positions", "2 all in range"]]);
    await expect(pool.locator(".metagent-portfolio-summary .metagent-portfolio-chart")).toHaveCount(0);

    const poolHead = pool.locator(".metagent-portfolio-pool-head");
    await expect(poolHead).toHaveAttribute("aria-expanded", "false");
    await pool.locator(".metagent-portfolio-pair").click({ force: true });
    await expect(poolHead).toHaveAttribute("aria-expanded", "true");
    const rows = pool.locator("li.metagent-portfolio-pos"), row = rows.first();
    await expect(rows).toHaveCount(2);
    await expect(row).toContainText("1 - 1.172"); await expect(row).toContainText("Opened"); await expect(row).toContainText("Fee/TVL 0.48%");
    await expect(row).toContainText("Liquidity · $120.00"); await expect(row).toContainText("60 TEST · 0.4 SOL"); await expect(row).toContainText("Fees · $0.40");
    await expect(row.getByRole("link", { name: /Meteora/ })).toHaveAttribute("target", "_blank");
    await expect(row.locator("canvas.metagent-portfolio-bins")).toHaveAttribute("data-bars", /\d+/);
    expect((await row.locator(".metagent-portfolio-chart").boundingBox()).width).toBeLessThan((await row.boundingBox()).width / 2);

    const flip = pool.getByRole("button", { name: "Flip price" });
    await flip.click(); await expect(flip).toHaveAttribute("aria-pressed", "true");
    expect((await figs(pool))[4]).toEqual(["Pool price", "0.9524 TEST/SOL"]);
    await expect(row).toContainText("0.8527 - 1");
    await flip.click(); await expect(row).toContainText("1 - 1.172");

    const dammCard = list.locator("a.metagent-portfolio-card");
    expect(await figs(dammCard)).toEqual([["PnL", "+$0.50"], ["Your liquidity", "$100.00"], ["24h Fee/TVL", "—"], ["Unclaimed", "$0.30"], ["Total fees earned", "$2.30"]]);
    await expect(dammCard).toContainText("20 DAMMY · 0.0007 SOL");
    await expect(dammCard.locator(".metagent-portfolio-chart")).toHaveCount(0);
    await expect(dammCard).toHaveAttribute("target", "_blank");

    await dlmm.click(); await expect(dlmm).toHaveAttribute("aria-expanded", "false"); await expect(pools).toHaveCount(0);
    await dlmm.click(); await expect(pools).toHaveCount(1); await expect(poolHead).toHaveAttribute("aria-expanded", "true");
    expect((await new AxeBuilder({ page: pop }).include("#metagent-popup-panel-portfolio").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);

    const [holdSol, holdUsdc] = [pop.locator("#metagent-portfolio-holding-sol"), pop.locator("#metagent-portfolio-holding-usdc")];
    await expect(holdSol).toHaveText(/SOL$/); await expect(holdUsdc).toHaveText(/^\$/);
    const held = [await holdSol.textContent(), await holdUsdc.textContent()];
    await damm.click();
    await pop.getByRole("button", { name: "SOL", exact: true }).click();
    await expect(pop.getByRole("button", { name: "SOL", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(pop.locator("#metagent-portfolio-total")).toContainText("SOL");
    await expect(list).not.toContainText("$");
    expect([await holdSol.textContent(), await holdUsdc.textContent()]).toEqual(held);
    expect((await storageGet(serviceWorker, ["metagent_portfolio_unit"])).metagent_portfolio_unit).toBe("sol");
    await expect(damm).toHaveAttribute("aria-expanded", "false");
    const again = await openPopup(context, extensionId);
    await expect(again.getByRole("button", { name: "SOL", exact: true })).toHaveAttribute("aria-pressed", "true");
    await again.close(); await pop.close();

    // Out-of-range Flip Above/Below
    const oor = wallet({ seed: "pf-oor", closed: 0 });
    Object.assign(oor.dlmmOpen.rows[0], { isOutOfRange: true, lowerBinId: -530, upperBinId: -510, poolActivePrice: "2" });
    await mockApis(context, [], { wallets: [oor] });
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: oor.address, name: "Main Wallet" }], metagent_portfolio_selected: oor.address });
    const pOor = await openPopup(context, extensionId);
    const poolOor = pOor.locator("article.metagent-portfolio-pool").first(), sub = poolOor.locator(".metagent-portfolio-sub");
    await expect(sub).toHaveText("Above range · Bin step 80"); await expect(sub).toHaveClass(/is-out/);
    await poolOor.locator(".metagent-portfolio-pair").click({ force: true });
    const img = poolOor.locator("li.metagent-portfolio-pos .metagent-portfolio-chart [role='img']");
    await expect(img).toHaveAttribute("aria-label", /Price now above the range\./);
    await poolOor.getByRole("button", { name: "Flip price" }).click();
    await expect(sub).toHaveText("Below range · Bin step 80");
    await expect(img).toHaveAttribute("aria-label", /Price now below the range\./);
    await pOor.close();

    // Drawer full width, hover tools, copy, rename & delete
    await mockApis(context, []);
    const main = address("pf:main"), whale = address("pf:whale");
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: main, name: "Main Wallet" }, { address: whale, name: "Whale" }], metagent_portfolio_selected: main });
    const pw = await openPopup(context, extensionId);
    await pw.locator("#metagent-portfolio-wallets").click();
    const dw = pw.locator(".metagent-wd"); await expect(dw).toBeVisible(); await pw.waitForTimeout(300);
    expect(Math.abs((await dw.boundingBox()).width - (await pw.locator("#metagent-popup").boundingBox()).width)).toBeLessThanOrEqual(2);
    await expect(dw.getByRole("button", { name: "Edit" })).toHaveCount(0);
    const item = dw.locator(".metagent-wd-item").first(), tools = item.locator(".metagent-wd-row-tools");
    await pw.mouse.move(0, 0); await expect(tools).toHaveCSS("opacity", "0"); await expect(item.locator(".metagent-wd-row-value")).toHaveCSS("visibility", "visible");
    await item.hover(); await expect(tools).toHaveCSS("opacity", "1"); await expect(item.locator(".metagent-wd-row-value")).toHaveCSS("visibility", "hidden");
    await dw.getByRole("button", { name: "Copy address of Main Wallet" }).click();
    expect(await pw.evaluate(() => navigator.clipboard.readText())).toBe(main);
    await expect(pw.locator("#metagent-toast")).toHaveText("Address copied");
    const more = dw.getByRole("button", { name: "Wallet options for Main Wallet" });
    await more.click();
    const menu = dw.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Rename wallet", "Delete wallet"]);
    await pw.keyboard.press("Escape"); await expect(menu).toHaveCount(0); await expect(more).toBeFocused();
    await item.hover(); await more.click(); await menu.getByRole("menuitem", { name: "Rename wallet" }).click();
    await drawerRename(dw, pw, "Trading", whale);
    expect((await new AxeBuilder({ page: pw }).include(".metagent-wd").withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
    expect(pw.metagentErrors).toEqual([]);
  });
});

async function drawerRename(dw, pw, nextName, remainingAddr) {
  await expect(dw.getByRole("heading", { name: "Rename wallet" })).toBeVisible();
  await expect(dw.getByLabel("Name", { exact: true })).toHaveValue("Main Wallet");
  await dw.getByLabel("Name", { exact: true }).fill(nextName);
  await dw.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dw.getByRole("button", { name: new RegExp(`^${nextName},`) })).toBeVisible();
  await expect(pw.locator("#metagent-portfolio-wallets")).toHaveAttribute("aria-label", `Wallets: ${nextName}`);
  await dw.locator(".metagent-wd-item").first().hover();
  await dw.getByRole("button", { name: `Wallet options for ${nextName}` }).click();
  await dw.getByRole("menuitem", { name: "Delete wallet" }).click();
  await expect(dw.locator(".metagent-wd-item")).toHaveCount(1);
  await expect(pw.locator("#metagent-portfolio-wallets")).toHaveAttribute("aria-label", "Wallets: Whale");
  expect(remainingAddr).toBeTruthy();
}

test.describe("popup discovery", () => {
  const LISTS = /https:\/\/(dlmm|damm-v2)\.datapi\.meteora\.ag\/pools\?.*sort_by=fee_tvl_ratio_24h/;
  const LOGOS = "https://metagent-proxy.metagent.workers.dev/v1/token-logos**";
  const SOL = "So11111111111111111111111111111111111111112";
  const addr = (c) => c.repeat(43).slice(0, 43);
  const lp = (c, sym, { tvl, vol, fees, ratio, holders = 9000, ageDays = 30 }) => ({
    address: addr(c), name: `${sym}-SOL`, tvl, created_at: Date.now() - ageDays * 86_400_000, is_blacklisted: false,
    token_x: { address: addr(c.toLowerCase()), symbol: sym, holders, freeze_authority_disabled: true, is_verified: false, market_cap: 5_000_000 },
    token_y: { address: SOL, symbol: "SOL", holders: 3_800_000, freeze_authority_disabled: true, is_verified: true },
    volume: { "24h": vol }, fees: { "24h": fees }, fee_tvl_ratio: { "24h": ratio },
  });
  const DLMM = [lp("A", "BIG", { tvl: 2_000_000, vol: 9_000_000, fees: 40_000, ratio: 2 }), lp("B", "BUSY", { tvl: 100_000, vol: 4_000_000, fees: 31_800, ratio: 31.8 })];
  const DAMM = [lp("C", "NEW", { tvl: 50_000, vol: 1_540_000, fees: 71_000, ratio: 142, holders: 12, ageDays: 1 }), lp("D", "TINY", { tvl: 500, vol: 3_000_000, fees: 9_000, ratio: 1800 })];
  const answer = (url) => { const data = url.includes("://dlmm.") ? DLMM : DAMM; return { total: data.length, pages: 1, current_page: 1, page_size: 20, data }; };
  const fulfil = (r, status, json) => r.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(json) });
  const rowsOf = (pop) => pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row");
  const saved = (sym, url = `https://app.meteora.ag/dlmm/${addr("Z")}`, extra = {}) => ({
    address: addr("Z"), type: "DLMM", baseSymbol: sym, quoteSymbol: "SOL", baseMint: "", quoteMint: "", baseLogo: null, quoteLogo: null,
    volume24h: 5e6, tvl: 1e6, volTvl: 5, fees24h: 20_000, feeTvl24h: 2, priceChange24h: null, createdAt: null, meteoraUrl: url, fdvUsd: null, tvlSource: "meteora", risk: "low", riskReasons: [], ...extra,
  });

  test("Error+Retry, Fee/TVL filter/sorts & 0-extra requests", async ({ context, extensionId }) => {
    let calls = 0, ok = false;
    await context.route(LISTS, (r) => { calls++; return ok ? fulfil(r, 200, answer(r.request().url())) : fulfil(r, 500, {}); });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    await expect(pop.getByText("Couldn't load pools.")).toBeVisible({ timeout: 10000 });
    ok = true; await pop.getByRole("button", { name: "Retry" }).click();
    const rows = rowsOf(pop);
    await expect(rows).toHaveCount(3);
    await expect(pop.locator(".metagent-discovery-caption")).toHaveText("Sorted by Fee/TVL");
    await expect(rows.first()).toContainText("NEW / SOL"); await expect(rows.first()).toContainText("142%"); await expect(rows.first()).toContainText("Vol $1.54M"); await expect(rows.first()).toContainText("Caution");
    await expect(rows.nth(1)).toContainText("31.8%"); await expect(rows.last()).toContainText("BIG / SOL");
    await expect(pop.locator(".metagent-discovery-head")).toHaveText(/POOL\s*FEES 24H\s*TVL\s*FEE\/TVL/);
    await expect(pop.locator(".metagent-discovery-hidden")).toHaveCount(0);
    const before = calls;
    await pop.getByRole("radio", { name: "Volume" }).click(); await expect(rows.first()).toContainText("BIG / SOL");
    await pop.getByRole("radio", { name: "Fees" }).click(); await expect(rows.first()).toContainText("NEW / SOL"); await expect(rows.last()).toContainText("BUSY / SOL");
    await pop.getByRole("radio", { name: "Newest" }).click(); await expect(rows.first()).toContainText("NEW / SOL");
    expect(calls).toBe(before);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Jupiter logos & hover prefetch share 2 requests", async ({ context, extensionId }) => {
    const ICON = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    let hoverCalls = 0;
    await context.route(LISTS, async (r) => { hoverCalls++; await new Promise((res) => setTimeout(res, 200)); return fulfil(r, 200, answer(r.request().url())); });
    await context.route(LOGOS, (r) => fulfil(r, 200, { logos: { [addr("c")]: ICON(addr("c")), [addr("b")]: ICON(addr("b")), [SOL]: null } }));
    await context.route(ICON(addr("c")), (r) => r.fulfill({ status: 200, contentType: "image/png", body: png }));
    await context.route(ICON(addr("b")), (r) => r.fulfill({ status: 404, body: "" }));
    const p2 = await openPopup(context, extensionId);
    await p2.locator("#metagent-popup-tab-discovery").hover();
    await expect.poll(() => hoverCalls).toBe(2);
    await p2.locator("#metagent-popup-tab-discovery").click();
    await expect(rowsOf(p2)).toHaveCount(3);
    expect(hoverCalls).toBe(2);
    expect(await p2.locator("img.metagent-discovery-logo[loading]").count()).toBe(0);
    await expect(rowsOf(p2).first().locator(".metagent-discovery-pair > *").first()).toHaveAttribute("src", ICON(addr("c")));
    await expect(rowsOf(p2).first().locator(".metagent-discovery-pair > *").nth(1)).toHaveText("SO");
    await expect(rowsOf(p2).nth(1).locator(".metagent-discovery-pair > *").first()).toHaveText("BU");
    await expect(p2.locator("#metagent-popup-panel-discovery img.metagent-discovery-logo")).toHaveCount(1);
    expect(await rowsOf(p2).first().evaluate((r) => r.getBoundingClientRect().height)).toBe(await rowsOf(p2).nth(1).evaluate((r) => r.getBoundingClientRect().height));
    expect(p2.metagentErrors.filter((e) => !/Failed to load resource: .*404/.test(e))).toEqual([]);
  });

  test("cached list shows immediately while fresh loads", async ({ context, extensionId, serviceWorker }) => {
    let release; const gate = new Promise((r) => { release = r; });
    await context.route(LISTS, async (r) => { await gate; return fulfil(r, 200, answer(r.request().url())); });
    await storageSet(serviceWorker, { metagent_discovery_cache: { at: Date.now() - 5 * 60_000, pools: [saved("OLD"), { ...saved("BAD", "javascript:alert(1)"), address: addr("Y") }], hiddenEmpty: 0 } });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    const list = pop.locator("#metagent-popup-panel-discovery ol.metagent-discovery-list");
    await expect(rowsOf(pop)).toHaveCount(1); await expect(rowsOf(pop).first()).toContainText("OLD / SOL");
    await expect(list).toHaveAttribute("aria-busy", "true"); await expect(pop.locator(".metagent-discovery-caption")).toContainText("updating");
    release();
    await expect(rowsOf(pop)).toHaveCount(3); await expect(rowsOf(pop).first()).toContainText("NEW / SOL");
    await expect(list).toHaveAttribute("aria-busy", "false"); await expect(pop.locator(".metagent-discovery-caption")).toHaveText("Sorted by Fee/TVL");
    await expect.poll(async () => ((await storageGet(serviceWorker, "metagent_discovery_cache"))?.metagent_discovery_cache?.pools || []).map((p) => p.feeTvl24h)).toEqual([142, 31.8, 2]);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("failed refresh keeps saved list with age & >24h / missing feeTvl24h expiry", async ({ context, extensionId, serviceWorker }) => {
    await context.route(LISTS, (r) => fulfil(r, 500, {}));
    await storageSet(serviceWorker, { metagent_discovery_cache: { at: Date.now() - 3 * 3600e3, pools: [saved("OLD", undefined, { risk: "high", riskReasons: ["Few holders"] })], hiddenEmpty: 0 } });
    const p2 = await openPopup(context, extensionId);
    await p2.locator("#metagent-popup-tab-discovery").click();
    await expect(p2.locator(".metagent-discovery-caption")).toHaveText("Sorted by Fee/TVL · saved 3 h ago", { timeout: 10000 });
    await expect(rowsOf(p2)).toHaveCount(1); await expect(rowsOf(p2).first()).toContainText("High risk");
    await expect(p2.getByText("Couldn't load pools.")).toHaveCount(0);
    await p2.close();

    await context.unroute(LISTS);
    await context.route(LISTS, () => {});
    const old = saved("OLD"); delete old.feeTvl24h;
    for (const cache of [{ at: Date.now() - 60_000, pools: [old], hiddenEmpty: 0 }, { at: Date.now() - 25 * 3600e3, pools: [saved("STALE")], hiddenEmpty: 0 }]) {
      await storageSet(serviceWorker, { metagent_discovery_cache: cache });
      const p3 = await openPopup(context, extensionId);
      await p3.locator("#metagent-popup-tab-discovery").click();
      await expect(p3.getByText("Loading pools…")).toBeVisible();
      await p3.waitForTimeout(300);
      await expect(rowsOf(p3)).toHaveCount(0);
      await p3.close();
    }
  });
});

test.describe("popup account sub-pages", () => {
  test("Key Show/Copy/Hide, Devices restore+remove, Restore validation->Pro & Settings Sync", async ({ context, extensionId }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const api = await fakeAccountApi(context);
    const devSegs = ["ABCD", "EFGH", "JKMN", "PQRS", "TVWX", "YZ01"], proSegs = ["2345", "6789", "ABCD", "EFGH", "JKMN", "PQRS"];
    const devKey = ["MA", ...devSegs].join("-"), proKey = ["MA", ...proSegs].join("-");
    api.accounts.set("acc_dev", { id: "acc_dev", key: devSegs.join(""), plan: "free" });
    api.accounts.set("acc_pro", { id: "acc_pro", key: proSegs.join(""), plan: "pro" });
    api.devices.set("dev_other", { id: "dev_other", accountId: "acc_dev", installId: "other-install", label: "Firefox on Linux", token: "other-token", firstSeen: Date.now() - 86_400_000, lastSeen: Date.now() - 86_400_000, country: "US", removed: false });

    const pop = await openPopup(context, extensionId, { tab: "account" });
    await pop.locator("#metagent-popup-account-row-key").click();
    const code = pop.locator(".metagent-account-key");
    await expect(code).toHaveText("MA-••••-••••-••••-••••-••••-••••");
    await pop.getByRole("button", { name: "Show" }).click();
    await expect(code).toHaveText(/^MA-[0-9A-HJ-NP-Z]{4}(-[0-9A-HJ-NP-Z]{4}){5}$/);
    const revealed = await code.textContent();
    await expect(pop.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-pressed", "true");
    await pop.getByRole("button", { name: "Copy" }).click();
    expect(await pop.evaluate(() => navigator.clipboard.readText())).toBe(revealed);
    await expect(pop.locator("#metagent-popup-panel-account [role='status']")).toContainText("Copied.");
    await pop.getByRole("button", { name: "Hide" }).click();
    await expect(code).toHaveText("MA-••••-••••-••••-••••-••••-••••");
    await pop.locator("#metagent-popup-panel-account .metagent-popup-back").click();
    await expect(pop.locator("#metagent-popup-account-row-key")).toBeFocused();

    // Settings sync toggle & Sync now
    await pop.locator("#metagent-popup-account-row-sync").click();
    const toggle = pop.locator("#metagent-account-sync-switch"), label = pop.locator("label[for='metagent-account-sync-switch']"), syncNow = pop.locator("#metagent-account-sync-now"), state = pop.locator("#metagent-account-sync-state");
    await expect(toggle).toBeChecked(); await syncNow.click();
    await expect(state).toContainText("Last synced");
    expect(api.calls.some((c) => c.path === "/v1/settings" && c.method === "GET")).toBe(true);
    await label.click(); await expect(toggle).not.toBeChecked(); await expect(syncNow).toBeDisabled(); await expect(state).toContainText("Sync is off.");
    await pop.locator("#metagent-popup-panel-account .metagent-popup-back").click();
    await expect(pop.locator("#metagent-popup-account-row-sync .metagent-popup-row-value")).toHaveText("Off");
    await pop.locator("#metagent-popup-account-row-sync").click(); await label.click();
    await expect(toggle).toBeChecked(); await expect(syncNow).toBeEnabled(); await expect(state).toContainText("Last synced");
    await pop.locator("#metagent-popup-panel-account .metagent-popup-back").click();

    // Restore validation + switch to Free device account -> remove device -> restore Pro account
    await expect(pop.locator("#metagent-popup-panel-account")).toContainText("Active · Free plan");
    await pop.locator("#metagent-popup-account-row-restore").click();
    const input = pop.locator("#metagent-account-key-input"), submit = pop.getByRole("button", { name: "Switch to this account" }), note = pop.locator("#metagent-account-restore-note");
    await input.fill("not-a-key"); await submit.click();
    await expect(note).toContainText("That doesn't look like an account key"); await expect(input).toHaveAttribute("aria-invalid", "true");
    await input.fill("MA-2222-3333-4444-5555-6666-7777"); await submit.click();
    await expect(note).toHaveText("That key doesn't match any account.");
    await input.fill(devKey); await submit.click();
    await expect(pop.locator("#metagent-popup-panel-account")).toContainText("Active · Free plan");

    await pop.locator("#metagent-popup-account-row-devices").click();
    const items = pop.locator(".metagent-account-devices li");
    await expect(items).toHaveCount(2); await expect(items.filter({ hasText: "This device" })).toHaveCount(1); await expect(items.filter({ hasText: "Firefox on Linux" })).toHaveCount(1);
    await pop.getByRole("button", { name: "Remove Firefox on Linux" }).click();
    await expect(pop.locator(".metagent-account-confirm")).toHaveText("Remove this device?");
    await pop.locator(".metagent-account-btn.is-danger").click();
    await expect(items).toHaveCount(1);
    await expect(pop.locator("#metagent-popup-panel-account [role='status']")).toHaveText("Firefox on Linux removed.");
    expect(api.devices.get("dev_other")?.removed).toBe(true);
    await pop.locator("#metagent-popup-panel-account .metagent-popup-back").click();

    await pop.locator("#metagent-popup-account-row-restore").click();
    await input.fill(proKey); await submit.click();
    await expect(pop.locator("#metagent-popup-panel-account")).toContainText("Active · Pro plan");
    expect(pop.metagentErrors).toEqual([]);
  });
});
