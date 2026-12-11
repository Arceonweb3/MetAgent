// @ts-check
// The toolbar popup (src/popup/): tabs, Stats, opening it from the page, and the Settings and Alerts
// lists with their sections as sub-pages
import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, wallet, mockApis, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet, openPopup, showPopupTab, address } from "./fixtures.js";

const T = token({
  seed: "popup",
  symbol: "POP",
  pools: [
    { type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 },
    { type: "DAMM v2", quote: "USDC", baseFee: 2 },
  ],
});

// Opens a Settings or Alerts section: the tab shows its list, the row opens the sub-page
async function settingsTab(pop, tab) {
  await pop.locator("#metagent-popup-tab-settings").click();
  await pop.locator(`#metagent-popup-row-${tab}`).click();
}
async function alertsSection(pop, id) {
  await showPopupTab(pop, "alerts");
  await pop.locator(`#metagent-popup-row-${id}`).click();
}

const settingsCard = (pop) => pop.locator("#metagent-settings-overlay .metagent-settings-card");
const sessionGet = (serviceWorker, key) => serviceWorker.evaluate((k) => chrome.storage.session.get(k).then((r) => r[k] ?? null), key);

test.describe("popup", () => {
  test("four tabs, Portfolio first then Discovery; arrow keys move between them; every control shows a focus ring", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator("#metagent-popup-tab-portfolio")).toHaveAttribute("aria-selected", "true");

    await pop.locator("#metagent-popup-tab-portfolio").focus();
    for (const [key, tab] of [["ArrowRight", "discovery"], ["ArrowRight", "settings"], ["ArrowRight", "account"], ["Home", "portfolio"], ["End", "account"], ["ArrowRight", "portfolio"]]) {
      await pop.keyboard.press(key);
      await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
      await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toBeFocused();
    }
    await expect(pop.locator("#metagent-popup-panel-account")).toContainText("No email, no password");

    for (const tab of ["portfolio", "discovery", "alerts", "settings", "account"]) {
      await showPopupTab(pop, tab);
      const missing = [];
      for (let i = 0; i < 25; i++) {
        await pop.keyboard.press("Tab");
        const r = await pop.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return { id: el.id || el.className, visible: cs.outlineStyle !== "none" || cs.boxShadow !== "none" };
        });
        if (r && !r.visible && !missing.includes(r.id)) missing.push(r.id);
      }
      expect(missing, `${tab}: controls without a visible focus indicator`).toEqual([]);
    }
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Alerts opens from Settings; Back and Escape return to its row; there is no Stats page", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const nav = pop.locator("#metagent-popup-tab-settings");
    const row = pop.locator("#metagent-popup-row-telegram");
    await nav.click();
    await row.click();
    await expect(pop.locator("#metagent-notifications-overlay")).toBeVisible();
    await expect(pop.locator("#metagent-settings-overlay")).toBeHidden();
    await expect(nav).toHaveAttribute("aria-selected", "true");
    await pop.locator("#metagent-notifications-overlay").getByRole("button", { name: "Back" }).first().click();
    await expect(row).toBeFocused();
    await row.click();
    await pop.keyboard.press("Escape");
    await expect(row).toBeFocused();
    // The nav tab itself leaves the page
    await row.click();
    await nav.click();
    await expect(pop.locator("#metagent-settings-overlay")).toBeVisible();
    // An Alerts sub-page: Escape goes back to its row in the Settings list
    await showPopupTab(pop, "alerts");
    await pop.locator("#metagent-popup-row-watchlist").click();
    await pop.keyboard.press("Escape");
    await expect(pop.locator("#metagent-popup-row-watchlist")).toBeFocused();

    // The stats live on Account: no Stats page, row, mascot or scan button
    await pop.locator("#metagent-popup-tab-account").click();
    await expect(pop.locator("#metagent-popup-panel-stats")).toHaveCount(0);
    await expect(pop.locator("#metagent-popup-account-row-stats, #metagent-popup-account-row-alerts")).toHaveCount(0);
    await expect(pop.getByRole("button", { name: "Scan this page" })).toHaveCount(0);
    await expect(pop.getByRole("img", { name: /MetAgent mascot/ })).toHaveCount(0);
    expect(await pop.locator("#metagent-popup-nav [role=tab]").count()).toBe(4); // Portfolio, Discovery, Settings, Account (DC1)
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Account shows the counters from the scan just made; the period is saved and restored", async ({ context, page, extensionId, serviceWorker }) => {
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    // Asked for "stats" (as the page's old links do), the popup opens on Account, where the stats are
    await serviceWorker.evaluate(() => chrome.storage.session.set({ metagent_popup_tab: { tab: "stats", section: null } }));
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator("#metagent-popup-tab-account")).toHaveAttribute("aria-selected", "true");
    const panel = pop.locator("#metagent-popup-panel-account");
    // The page's scan counted once; nothing was opened yet
    await expect(panel.getByRole("group", { name: "Tokens scanned" })).toContainText("1");
    await expect(panel.getByRole("group", { name: "Pools opened" })).toContainText("0");
    await expect(panel.getByRole("group", { name: "Time saved" })).toContainText("30 s");
    await expect(panel.getByRole("group", { name: "Time saved" })).toContainText("saved for you this week (estimate)");

    const radio = (name) => panel.getByRole("radiogroup", { name: "Period" }).getByRole("radio", { name });
    await expect(radio("7 days")).toHaveAttribute("aria-checked", "true");
    await radio("7 days").focus();
    await pop.keyboard.press("End");
    await expect(radio("All time")).toHaveAttribute("aria-checked", "true");
    await expect(radio("All time")).toBeFocused();
    await expect(panel.getByRole("group", { name: "Time saved" })).toContainText("so far");
    await expect.poll(() => storageGet(serviceWorker, "metagent_stats_period").then((r) => r.metagent_stats_period)).toBe("all");
    // Shown again: the saved period comes back
    await pop.locator("#metagent-popup-tab-settings").click();
    await pop.locator("#metagent-popup-tab-account").click();
    await expect(radio("All time")).toHaveAttribute("aria-checked", "true");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("the page's gear, bell and their hotkeys open the popup on Settings and Alerts", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    // Record the open requests instead of opening a real popup (Playwright can't reach it)
    await serviceWorker.evaluate(() => {
      globalThis.__popupOpens = 0;
      chrome.action.openPopup = async () => { globalThis.__popupOpens++; };
    });
    const opens = () => serviceWorker.evaluate(() => globalThis.__popupOpens);

    await inShadow(page, "#metagent-btn-settings").click();
    await expect.poll(opens).toBe(1);
    expect(await sessionGet(serviceWorker, "metagent_popup_tab")).toEqual({ tab: "settings", section: null });
    await inShadow(page, "#metagent-btn-notifications").click();
    await expect.poll(opens).toBe(2);
    expect(await sessionGet(serviceWorker, "metagent_popup_tab")).toEqual({ tab: "alerts", section: null });
    await page.keyboard.press("Alt+S");
    await expect.poll(opens).toBe(3);
    expect(await sessionGet(serviceWorker, "metagent_popup_tab")).toEqual({ tab: "settings", section: null });
    // No in-page Settings or Alerts window any more
    await expect(inShadow(page, "#metagent-settings-overlay")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-notifications-overlay")).toHaveCount(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("without openPopup the popup opens in a tab; a requested tab and section are read once", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await serviceWorker.evaluate(() => { chrome.action.openPopup = async () => { throw new Error("no popup"); }; });
    const [tabPage] = await Promise.all([context.waitForEvent("page"), inShadow(page, "#metagent-btn-notifications").click()]);
    await tabPage.waitForLoadState();
    expect(tabPage.url()).toMatch(/popup\.html\?view=tab$/);
    await expect(tabPage.locator("#metagent-popup-tab-settings")).toHaveAttribute("aria-selected", "true");
    // The bell asks for Alerts without a section: the Settings list, on the Telegram row
    await expect(tabPage.locator("#metagent-popup-settings-menu")).toBeVisible();
    await expect(tabPage.locator("#metagent-popup-row-telegram")).toBeFocused();
    await expect.poll(() => sessionGet(serviceWorker, "metagent_popup_tab")).toBeNull();
    const scrollX = await tabPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(scrollX).toBe(false);
  });

  test("accessibility: axe on every tab (serious + critical)", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const bad = {};
    for (const tab of ["portfolio", "alerts", "settings", "account"]) {
      await showPopupTab(pop, tab);
      await pop.waitForTimeout(300);
      const result = await new AxeBuilder({ page: pop }).withTags(["wcag2a", "wcag2aa"]).analyze();
      bad[tab] = result.violations.filter((v) => ["serious", "critical"].includes(v.impact))
        .map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help}`);
      test.info().annotations.push({ type: `axe ${tab}`, description: bad[tab].join(" | ") || "clean" });
    }
    const total = Object.values(bad).reduce((n, r) => n + r.length, 0);
    expect.soft(total, "serious/critical axe violations (see annotations)").toBe(0);
  });

  test("every tab fits 420 × 600 and keeps the default colours in every colour preset (screenshots)", async ({ context, extensionId, serviceWorker }, testInfo) => {
    const pop = await openPopup(context, extensionId, { tab: "account" });
    const colours = () => pop.evaluate(() => {
      const css = (sel, prop) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
      return [css("#metagent-popup", "backgroundColor"), css("#metagent-popup", "color"),
        css(".metagent-popup-tab.active", "color"), css(".metagent-account-stats-period[aria-checked=true]", "backgroundColor")];
    });
    const brand = await colours();
    for (const theme of ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"]) {
      await storageSet(serviceWorker, { metagent_theme: theme });
      await pop.waitForTimeout(150);
      // The popup is our brand surface: the preset colours only the widget on the page
      expect.soft(await colours(), `${theme} colours`).toEqual(brand);
      for (const tab of theme === "default" ? ["portfolio", "alerts", "settings", "account"] : ["account", "settings"]) {
        await showPopupTab(pop, tab);
        await pop.waitForTimeout(250);
        const overflow = await pop.evaluate(() => {
          const root = document.getElementById("metagent-popup");
          return { x: document.documentElement.scrollWidth > window.innerWidth, w: root.offsetWidth, h: root.offsetHeight };
        });
        expect.soft(overflow, `${theme} ${tab}`).toEqual({ x: false, w: 420, h: 600 });
        await pop.screenshot({ path: testInfo.outputPath(`popup-${tab}-${theme}.png`) });
      }
    }
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup settings", () => {
  test("the colour picker follows a preset chosen elsewhere, without moving focus", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings", section: "colours" });
    const radio = (id) => pop.locator(`#metagent-sw-theme-${id}`);
    await expect(radio("default")).toHaveAttribute("aria-checked", "true");
    await pop.locator(".metagent-popup-back").focus();
    for (const [stored, shown] of [["jungle", "jungle"], ["nope", "default"], ["candy", "candy"]]) {
      await storageSet(serviceWorker, { metagent_theme: stored });
      await expect(radio(shown)).toHaveAttribute("aria-checked", "true");
      await expect(radio(shown)).toHaveAttribute("tabindex", "0");
      await expect(pop.locator('.metagent-sw-theme[aria-checked="true"]')).toHaveCount(1);
      await expect(pop.locator(".metagent-popup-back")).toBeFocused();
    }
    // Quick clicks here: the last one stays, its earlier echoes don't undo it
    for (const id of ["blaze", "crimson", "midnight"]) await radio(id).click();
    await pop.waitForTimeout(500);
    await expect(radio("midnight")).toHaveAttribute("aria-checked", "true");
    expect(await storageGet(serviceWorker, "metagent_theme")).toEqual({ metagent_theme: "midnight" });
    expect(pop.metagentErrors).toEqual([]);
  });

  test("every section renders; a hotkey edit is saved and a conflict is flagged", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    for (const tab of ["colours", "position", "wallet", "backup", "hotkeys", "dlmm", "damm", "createDlmm", "createDamm"]) {
      await settingsTab(pop, tab);
      await expect(pop.locator(`#metagent-sw-panel-${tab}`)).toBeVisible();
    }

    await settingsTab(pop, "hotkeys");
    const recorders = pop.locator(".metagent-hotkey-btn");
    // Record Alt+F (already "Open Filters") on the first main hotkey: a conflict
    await recorders.first().click();
    await pop.keyboard.press("Alt+F");
    await expect(pop.locator(".metagent-hotkey-conflict-msg").first()).toBeVisible();
    // A bare Tab would break the page: refused, the key stays as it was
    await recorders.first().click();
    await pop.keyboard.press("Tab");
    await expect(pop.locator(".metagent-hotkey-conflict-msg").first()).toHaveText("Without Alt or Ctrl/Cmd, use a letter or digit");
    await expect(recorders.first()).toContainText("F");
    // Record Alt+K instead: valid, then save
    await recorders.first().click();
    await pop.keyboard.press("Alt+K");
    await pop.locator("#metagent-sw-hk-save").click();
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_hotkeys"])).metagent_hotkeys?.toggleWidget?.code).toBe("KeyK");
    await expect(pop.locator(".metagent-sw-message")).toHaveText("Hotkeys saved ✓");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("the DAMM % saves when the field is left or the popup closes, not per keystroke", async ({ context, extensionId, serviceWorker }) => {
    const stored = async () => (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill?.dammPercent;
    let pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "damm");
    let field = pop.locator("#metagent-sw-damm-percent");
    const before = await stored();
    await field.fill("37");
    await pop.waitForTimeout(300);
    expect(await stored(), "typing doesn't save").toBe(before);
    // Another popup tab: leaving Settings saves it
    await pop.locator("#metagent-popup-tab-portfolio").click();
    await expect.poll(stored).toBe("37");

    // Back to the list saves too
    await settingsTab(pop, "damm");
    await field.fill("39");
    await pop.getByRole("button", { name: "Back" }).click();
    await expect.poll(stored).toBe("39");

    // The popup closes while the field still has focus (a click outside the popup)
    await settingsTab(pop, "damm");
    field = pop.locator("#metagent-sw-damm-percent");
    await field.fill("41");
    await field.focus();
    await pop.close({ runBeforeUnload: true });
    await expect.poll(stored).toBe("41");
    pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "damm");
    await expect(pop.locator("#metagent-sw-damm-percent")).toHaveValue("41");
  });

  test("a DAMM % change from another tab isn't overwritten when Settings is left", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "damm");
    const field = pop.locator("#metagent-sw-damm-percent");
    const stored = async () => (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill?.dammPercent;
    await field.fill("37");
    await field.blur();
    await expect.poll(stored).toBe("37");
    // Simulate another tab saving a newer DAMM %
    const current = (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill;
    await storageSet(serviceWorker, { metagent_quickfill: { ...current, dammPercent: "55" } });
    await expect(field).toHaveValue("55");
    // Leaving Settings must not write the old "37" draft back over "55"
    await pop.locator("#metagent-popup-tab-portfolio").click();
    await pop.waitForTimeout(250);
    expect(await stored()).toBe("55");
  });

  test("an open dropdown closes on a click elsewhere, and Escape closes only the list", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "createDlmm"); // DLMM positions has no dropdown: its one choice, Shape, is segmented
    const trigger = pop.locator(".metagent-sw-select-trigger").first();
    const list = pop.locator(".metagent-sw-select-list");
    await trigger.click();
    await expect(list).toBeVisible();
    // A click in another field (the name, above the list): the list closes and that field keeps the focus
    const nameField = pop.locator("#metagent-sw-panel-createDlmm input[type='text']").first();
    await nameField.click();
    await expect(list).toHaveCount(0);
    await expect(nameField).toBeFocused();
    // Escape: the list closes, Settings stays
    await trigger.click();
    await expect(list).toBeVisible();
    await pop.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(settingsCard(pop)).toBeVisible();
    // Clicking a section while a dropdown is open must switch at once (not swallow the click)
    await trigger.click();
    await expect(list).toBeVisible();
    await settingsTab(pop, "damm");
    await expect(pop.locator("#metagent-sw-panel-damm")).toBeVisible();
  });

  test("edits and section switches reuse the header and footer DOM nodes", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "dlmm");
    const parts = [".metagent-modal-header", ".metagent-sw-footer"];
    await pop.evaluate((sels) => sels.forEach((s) => { document.querySelector(`#metagent-settings-overlay ${s}`).__keep = s; }), parts);
    await settingsTab(pop, "damm");
    await expect(pop.locator("#metagent-sw-panel-damm")).toBeVisible();
    await expect(pop.locator("#metagent-sw-damm-autofill")).toBeChecked();
    await pop.locator("label[for='metagent-sw-damm-autofill']").click();
    await expect(pop.locator("#metagent-sw-damm-autofill")).not.toBeChecked();
    const kept = await pop.evaluate((sels) => sels.map((s) => document.querySelector(`#metagent-settings-overlay ${s}`)?.__keep ?? null), parts);
    expect(kept).toEqual(parts);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("the delete button deletes the shown strategy on the second click", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "createDlmm");
    const trash = (slot) => pop.locator(`#metagent-sw-createDlmm-delete-${slot}`);
    // The only strategy can't be deleted
    await expect(trash(0)).toBeDisabled();
    await pop.locator("#metagent-sw-createDlmm-add").click();
    await expect(trash(1)).toBeEnabled();

    // First click arms it; Escape disarms it without deleting
    await trash(1).click();
    await expect(trash(1)).toHaveClass(/metagent-sw-delete-armed/);
    await expect(trash(1)).toHaveAttribute("aria-label", "Confirm deleting strategy 2");
    await expect(trash(1).locator("span")).toHaveCount(0);
    await pop.keyboard.press("Escape");
    await expect(trash(1)).not.toHaveClass(/metagent-sw-delete-armed/);
    await expect(settingsCard(pop)).toBeVisible();

    // One delete button, for the strategy shown; the slot buttons switch it
    await expect(pop.locator(".metagent-sw-delete-btn")).toHaveCount(1);
    await expect(trash(0)).toHaveCount(0);
    await pop.locator("#metagent-sw-createDlmm-slot-0").click();
    await expect(trash(1)).toHaveCount(0);

    // Two clicks delete it; deleting the first one gives the long "… moved up one hotkey." message
    await trash(0).click();
    await trash(0).click();
    await expect(trash(1)).toHaveCount(0);
    await expect(trash(0)).toBeDisabled();
    await expect(pop.locator(".metagent-sw-message")).toContainText("moved up one hotkey");
    const [discard, save] = await Promise.all(["discard", "save"].map((b) => pop.locator(`#metagent-sw-createDlmm-${b}`).boundingBox()));
    expect(Math.abs(discard.y - save.y)).toBeLessThan(2);
  });

  test("backup export and import round-trip", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_tg_chat_id: "777" });
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await settingsTab(pop, "backup");
    const [download] = await Promise.all([pop.waitForEvent("download"), pop.locator("#metagent-sw-export").click()]);
    const file = await download.path();
    const backup = JSON.parse(fs.readFileSync(file, "utf8"));
    test.info().annotations.push({ type: "backup keys", description: Object.keys(backup).join(", ") });
    expect(JSON.stringify(backup)).toContain("777");
    await expect(settingsCard(pop)).toBeVisible();

    // Changed elsewhere after the export: the import must still restore the backup
    await storageSet(serviceWorker, { metagent_tg_chat_id: "changed" });
    await pop.locator("#metagent-sw-import-file").setInputFiles(file);
    const replace = pop.locator("#metagent-sw-import-replace");
    await expect(replace).toBeVisible();
    await replace.click();
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_tg_chat_id"])).metagent_tg_chat_id).toBe("777");
  });
});

test.describe("popup settings list", () => {
  test("rows show current values, also for a change saved by leaving its page", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings" });
    const value = (id) => pop.locator(`#metagent-popup-row-${id} .metagent-popup-row-value`);
    await expect(pop.locator("#metagent-popup-settings-status")).toHaveText("All saved");
    await expect(value("colours")).toHaveText("Default");
    await expect(value("position")).toHaveText("Bottom right");
    await expect(value("wallet")).toHaveText("Not set");
    await expect(value("hotkeys")).toHaveText("13 set");
    await expect(value("dlmm")).toHaveText("1 strategy");

    // Typed, then Back without leaving the field: the page saves on leaving, the row follows
    const addr = "So11111111111111111111111111111111111111112";
    await pop.locator("#metagent-popup-row-wallet").click();
    await pop.locator("#metagent-sw-wallet").fill(addr);
    await pop.locator(".metagent-popup-back:visible").click();
    await expect(value("wallet")).toHaveText("So11…1112");
    await pop.locator("#metagent-popup-row-damm").click();
    await pop.locator("#metagent-sw-damm-percent").fill("25");
    await pop.keyboard.press("Escape");
    await expect(value("damm")).toHaveText(/^25%/);

    // An unsaved strategy edit: the status and the row's dot say so
    await pop.locator("#metagent-popup-row-dlmm").click();
    await pop.locator("#metagent-sw-dlmm-name").fill("Changed");
    await pop.locator(".metagent-popup-back:visible").click();
    await expect(pop.locator("#metagent-popup-settings-status")).toHaveText("Unsaved changes");
    await expect(pop.locator("#metagent-popup-row-dlmm .metagent-sw-dirty-dot")).toBeVisible();
    expect(pop.metagentErrors).toEqual([]);
  });

  test("strategy pages: slot buttons, segmented choices and indented follow-up fields", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "settings", section: "createDamm" });
    await expect(pop.locator("#metagent-sw-createDamm-slot-0")).toHaveAttribute("aria-current", "true");
    await pop.locator("#metagent-sw-createDamm-add").click();
    await expect(pop.locator("#metagent-sw-createDamm-slot-1")).toHaveAttribute("aria-current", "true");
    await expect(pop.locator("#metagent-sw-createDamm-hotkey")).not.toBeEmpty();
    // Quote token: a radio group, arrows choose
    const quote = (i) => pop.locator(`#metagent-sw-createDamm-quote-${i}`);
    await quote(0).click();
    await pop.keyboard.press("ArrowRight");
    await expect(quote(1)).toHaveAttribute("aria-checked", "true");
    await expect(quote(1)).toBeFocused();
    // Compounding appears only for "Quote + Compounding", indented under it
    await expect(pop.locator("#metagent-sw-createDamm-compoundPct")).toHaveCount(0);
    await pop.locator("#metagent-sw-createDamm-collection").click();
    await pop.locator(".metagent-sw-select-option", { hasText: "Quote + Compounding" }).click();
    await expect(pop.locator(".metagent-sw-field-sub #metagent-sw-createDamm-compoundPct")).toBeVisible();
    await expect(pop.locator("#metagent-sw-createDamm-slot-1 .metagent-sw-dirty-dot")).toBeVisible();
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup alerts", () => {
  const SAVED = { metagent_tg_token: "123456789:FAKE_saved_token_not_a_real_bot_00", metagent_tg_chat_id: "777" };

  test("leaving Alerts before the saved Telegram settings load keeps them", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, SAVED);
    const pop = await openPopup(context, extensionId);
    // Open and leave in one task: the panel is left while its fields are still empty
    await pop.evaluate(() => {
      document.getElementById("metagent-popup-tab-settings").click();
      document.getElementById("metagent-popup-row-telegram").click();
      document.getElementById("metagent-popup-tab-portfolio").click();
    });
    await pop.waitForTimeout(500); // a leave-save would have landed by now
    expect(await storageGet(serviceWorker, Object.keys(SAVED))).toEqual(SAVED);
    await alertsSection(pop, "telegram");
    await expect(pop.locator("#metagent-tg-token")).toHaveValue(SAVED.metagent_tg_token);
  });

  test("blurring an input before saved Telegram settings load keeps them", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, SAVED);
    const pop = await openPopup(context, extensionId);
    await pop.evaluate(() => {
      document.getElementById("metagent-popup-tab-settings").click();
      document.getElementById("metagent-popup-row-telegram").click();
      for (const id of ["metagent-tg-token", "metagent-tg-chatid"]) {
        const el = document.getElementById(id);
        el?.focus();
        el?.dispatchEvent(new FocusEvent("blur"));
      }
    });
    await pop.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(SAVED))).toEqual(SAVED);
    await expect(pop.locator("#metagent-tg-token")).toHaveValue(SAVED.metagent_tg_token);
  });

  test("editing chat ID before saved Telegram token loads preserves the stored token", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, SAVED);
    const pop = await openPopup(context, extensionId);
    await pop.evaluate(() => {
      document.getElementById("metagent-popup-tab-settings").click();
      document.getElementById("metagent-popup-row-telegram").click();
      const chat = /** @type {HTMLInputElement} */ (document.getElementById("metagent-tg-chatid"));
      chat.value = "888";
      chat.dispatchEvent(new Event("input", { bubbles: true }));
      chat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await pop.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(SAVED))).toEqual({
      metagent_tg_token: SAVED.metagent_tg_token,
      metagent_tg_chat_id: "888",
    });
    await expect(pop.locator("#metagent-tg-token")).toHaveValue(SAVED.metagent_tg_token);
    await expect(pop.locator("#metagent-tg-chatid")).toHaveValue("888");
  });

  test("Telegram test goes to the mocked API and reports Delivered", async ({ context, extensionId }) => {
    const apis = await mockApis(context, [T]);
    const pop = await openPopup(context, extensionId, { tab: "alerts", section: "telegram" });
    await pop.locator("#metagent-tg-token").fill("123456789:FAKE_test_token_not_a_real_bot_00");
    await pop.locator("#metagent-tg-chatid").fill("42");
    await pop.locator("#metagent-btn-test-telegram").click();
    await expect(pop.locator("#metagent-btn-test-telegram")).toContainText("Delivered");
    expect(apis.calls.filter((c) => c.api === "telegram")).toHaveLength(1);
    // The token field is masked and not a password field (no password-manager prompt)
    await expect(pop.locator("#metagent-tg-token")).toHaveAttribute("type", "text");
    await expect(pop.locator("#metagent-tg-token")).toHaveClass(/metagent-is-masked/);
  });

  test("a failed Telegram test and missing credentials say why", async ({ context, extensionId }) => {
    await mockApis(context, [T], { telegramError: "Bad Request: chat not found" });
    const pop = await openPopup(context, extensionId, { tab: "alerts", section: "telegram" });
    const note = pop.locator("#metagent-autosave-indicator");

    // No chat ID: named in the footer, the field gets focus. Pressed before the token's auto-save ran.
    await pop.locator("#metagent-tg-token").fill("123456789:FAKE_test_token_not_a_real_bot_00");
    await pop.locator("#metagent-btn-test-telegram").evaluate((b) => b.click());
    await expect(note).toHaveText("Enter the chat ID first.");
    await expect(note).toHaveClass(/is-error/);
    // The token's "Saved ✓" from the same click must not cover the problem
    await pop.waitForTimeout(1000);
    await expect(note).toHaveText("Enter the chat ID first.");
    await expect(pop.locator("#metagent-tg-chatid")).toBeFocused();
    await expect(pop.locator("#metagent-tg-chatid")).toHaveClass(/is-invalid/);
    await expect.poll(async () => { const [v, want] = await computedVsExpected(pop.locator("#metagent-tg-chatid"), "border-top-color", "var(--metagent-ui-field-error, #EF4444)"); return v === want || v; }, { timeout: 1500 }).toBe(true);

    // The eye button shows the token and stays highlighted while it is shown
    const eye = pop.locator(".metagent-input-eye-btn").first();
    await eye.click();
    await expect(eye).toHaveClass(/is-revealed/);

    // Telegram refuses: the button says Failed, the footer says why, then returns to the saved note
    await pop.locator("#metagent-tg-chatid").fill("42");
    await pop.locator("#metagent-btn-test-telegram").click();
    await expect(pop.locator("#metagent-btn-test-telegram")).toContainText("Failed");
    await expect(note).toHaveText("Telegram: Bad Request: chat not found");
    await expect(note).toHaveClass(/is-error/);
    await expect(note).toHaveText("Saved automatically ✓", { timeout: 10000 });
    await expect(note).not.toHaveClass(/is-error/);
    expect(pop.metagentErrors).toEqual([]);
  });

  // Fake Discord credentials in the valid shapes (not a real bot); the bot id is the token's first part
  const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
  const DC_USER = "123456789012345678";
  // Playwright can't route the service worker's WebSockets: mark the bot as logged in (login: tests/discord.test.js)
  const loggedIn = (serviceWorker) => storageSet(serviceWorker, { metagent_dc_identified: [DC_TOKEN.split(".")[0]] });

  test("list, sub-pages by keyboard, Back and Escape, and the Setup | How to switch", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    const title = pop.locator("#metagent-notif-title");
    await expect(pop.locator("#metagent-popup-settings-menu")).toBeVisible();
    await expect(pop.locator("#metagent-popup-row-telegram")).toContainText("Not set up");
    await expect(pop.locator("#metagent-popup-row-watchlist")).toContainText("No tokens");
    await expect(pop.locator("#metagent-notif-pane-telegram")).toBeHidden();

    // Enter opens a row; Back and Escape return with focus on that row
    await pop.locator("#metagent-popup-row-discord").focus();
    await pop.keyboard.press("Enter");
    await expect(title).toHaveText("Discord alerts");
    await expect(pop.locator("#metagent-notif-pane-discord")).toBeVisible();
    await expect(pop.locator("#metagent-popup-settings-menu")).toBeHidden();
    await pop.keyboard.press("Escape");
    await expect(pop.locator("#metagent-popup-settings-menu")).toBeVisible();
    await expect(pop.locator("#metagent-popup-row-discord")).toBeFocused();
    await pop.locator("#metagent-popup-row-watchlist").click();
    await expect(title).toHaveText("Watchlist");
    await expect(pop.locator("#metagent-pending-notifs-list")).toBeVisible();
    await pop.getByRole("button", { name: "Back" }).click();
    await expect(pop.locator("#metagent-popup-row-watchlist")).toBeFocused();
    await pop.locator("#metagent-popup-row-telegram").click();
    await expect(title).toHaveText("Telegram alerts");

    // How to, and back; "From @BotFather" opens it too
    await pop.locator("#metagent-tg-view-guide").click();
    await expect(pop.locator("#metagent-tg-guide")).toBeVisible();
    await expect(pop.locator("#metagent-tg-setup")).toBeHidden();
    await expect(pop.locator("#metagent-tg-view-guide")).toHaveAttribute("aria-pressed", "true");
    await pop.locator("#metagent-tg-view-setup").click();
    await expect(pop.locator("#metagent-tg-token")).toBeVisible();
    await pop.locator("#metagent-notif-pane-telegram [data-open-guide='tg']").click();
    await expect(pop.locator("#metagent-tg-guide")).toBeVisible();

    await alertsSection(pop, "discord");
    await expect(pop.locator("#metagent-dc-token")).toBeVisible();
    await pop.locator("#metagent-dc-view-guide").click();
    await expect(pop.locator("#metagent-dc-guide")).toContainText("Copy User ID");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Discord test DMs through the mocked API and reports Delivered", async ({ context, extensionId, serviceWorker }) => {
    const apis = await mockApis(context, [T]);
    await loggedIn(serviceWorker);
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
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
    // Only the bot's public id is stored for the login, never the token
    expect(await storageGet(serviceWorker, ["metagent_dc_identified", "metagent_dc_token", "metagent_dc_user_id"])).toEqual({
      metagent_dc_identified: [DC_TOKEN.split(".")[0]],
      metagent_dc_token: DC_TOKEN,
      metagent_dc_user_id: DC_USER,
    });
    await expect(pop.locator("#metagent-dc-token")).toHaveClass(/metagent-is-masked/);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("Discord names a malformed ID before sending, and says why Discord refused", async ({ context, extensionId, serviceWorker }) => {
    const apis = await mockApis(context, [T], { discordError: { status: 403, code: 50007, message: "Cannot send messages to this user" } });
    await loggedIn(serviceWorker);
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await alertsSection(pop, "discord");
    const note = pop.locator("#metagent-autosave-indicator");

    await pop.locator("#metagent-dc-token").fill(DC_TOKEN);
    await pop.locator("#metagent-dc-userid").fill("@me");
    await pop.locator("#metagent-btn-test-discord").click();
    await expect(note).toHaveText("Your user ID is 17–20 digits.");
    await expect(pop.locator("#metagent-dc-userid")).toBeFocused();
    expect(apis.calls.filter((c) => c.api === "discord")).toHaveLength(0);

    await pop.locator("#metagent-dc-userid").fill(DC_USER);
    await pop.locator("#metagent-btn-test-discord").click();
    await expect(pop.locator("#metagent-btn-test-discord")).toContainText("Failed", { timeout: 15000 });
    await expect(note).toContainText("Discord: Discord won't deliver a DM");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("a watchlist change from the page shows in the open Alerts panel", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await alertsSection(pop, "watchlist");
    const list = pop.locator("#metagent-pending-notifs-list");
    await expect(list).not.toContainText("POP");
    await storageSet(serviceWorker, {
      metagent_pending_notifs: [{ mint: T.mint, symbol: "POP", name: "Popup Token", poolType: "dlmm", addedAt: Date.now() }],
    });
    await expect(list).toContainText("POP");
  });

  test("the list's values follow storage: watchlist count and a channel switched off", async ({ context, extensionId, serviceWorker }) => {
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    const row = (id) => pop.locator(`#metagent-popup-row-${id} .metagent-popup-row-value`);
    await expect(row("watchlist")).toHaveText("No tokens");
    const item = (mint, symbol) => ({ mint, symbol, name: symbol, poolType: "all", addedAt: Date.now() });
    await storageSet(serviceWorker, { metagent_pending_notifs: [item(T.mint, "POP")] });
    await expect(row("watchlist")).toHaveText("1 token");
    await storageSet(serviceWorker, { metagent_pending_notifs: [item(T.mint, "POP"), item("So11111111111111111111111111111111111111112", "SOL")] });
    await expect(row("watchlist")).toHaveText("2 tokens");
    await storageSet(serviceWorker, { metagent_tg_token: "123456789:FAKE_saved_token_not_a_real_bot_00", metagent_tg_chat_id: "777" });
    await expect(row("telegram")).toHaveText("On");
    await storageSet(serviceWorker, { metagent_tg_enabled: false });
    await expect(row("telegram")).toHaveText("Off");
    await expect(row("discord")).toHaveText("Not set up");
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup portfolio", () => {
  test("profile button shows the wallet's monogram; the dark drawer shows gray monograms and passes axe", async ({ context, extensionId, serviceWorker }) => {
    await mockApis(context, []);
    const main = address("pf:main"), whale = address("pf:whale");
    await storageSet(serviceWorker, {
      metagent_portfolio_wallets: [{ address: main, name: "Main wallet", group: "mine" }, { address: whale, name: "🐳 Whale", group: "tracker" }],
      metagent_portfolio_selected: main,
    });
    const pop = await openPopup(context, extensionId);
    const btn = pop.locator("#metagent-portfolio-wallets");
    await expect(btn).toHaveText("MW");
    await expect(btn).toHaveAttribute("aria-label", /Main wallet/);
    // Total value left of the PnL, on the same row
    const [total, pnl] = [await pop.locator("#metagent-portfolio-total").boundingBox(), await pop.locator("#metagent-portfolio-pnl").boundingBox()];
    expect(total.x).toBeLessThan(pnl.x);

    await btn.click();
    const drawer = pop.locator(".metagent-wd");
    await expect(drawer.locator(".metagent-wd-avatar-letters")).toHaveText(["MW", "🐳W"]);
    expect(await drawer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(7, 5, 15)");
    const axe = await new AxeBuilder({ page: pop }).include(".metagent-wd").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);

    await expect(drawer.getByText("All wallets")).toHaveCount(0);
    await drawer.getByRole("button", { name: /^🐳 Whale,/ }).click();
    await pop.keyboard.press("Escape");
    await expect(btn).toHaveText("🐳W");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("top bar: the wallet's name and a copy button; the copy toast slides down from the top and goes", async ({ context, extensionId, serviceWorker }, info) => {
    await mockApis(context, []);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const main = address("pf:main");
    await storageSet(serviceWorker, {
      metagent_portfolio_wallets: [{ address: main, name: "WWWWWWWWWWWWWWWWWWWWWWWW" }],
      metagent_portfolio_selected: main,
    });
    const pop = await openPopup(context, extensionId);
    const name = pop.locator("#metagent-portfolio-wallet-name");
    await expect(name).toHaveText("WWWWWWWWWWWWWWWWWWWWWWWW");
    // Truncated before the USD / SOL switch, no horizontal scroll
    const [n, units] = [await name.boundingBox(), await pop.locator(".metagent-portfolio-units").boundingBox()];
    expect(n.x + n.width).toBeLessThan(units.x);
    expect(await pop.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    await pop.getByRole("button", { name: "Copy wallet address" }).click();
    expect(await pop.evaluate(() => navigator.clipboard.readText())).toBe(main);
    const toast = pop.locator("#metagent-toast");
    await expect(toast).toHaveText("Address copied");
    await expect(toast).toHaveAttribute("role", "status");
    await expect(pop.locator(".metagent-wd")).toHaveCount(0); // copying doesn't open the drawer
    await pop.waitForTimeout(300);
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/topbar-toast-${info.project.name}.png` });
    await expect(toast).toHaveCount(0, { timeout: 4000 });
    expect(pop.metagentErrors).toEqual([]);
  });

  test("no wallet: nothing under the hero; one Wallets list with one Add wallet button", async ({ context, extensionId }, info) => {
    await mockApis(context, []);
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator("#metagent-portfolio-total")).toBeVisible();
    await expect(pop.locator(".metagent-portfolio-body")).toBeEmpty();
    await expect(pop.getByText("Watch your LP positions")).toHaveCount(0);
    await expect(pop.locator("#metagent-portfolio-wallet-name, #metagent-portfolio-copy")).toHaveCount(0);
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/empty-${info.project.name}.png` });

    await pop.locator("#metagent-portfolio-wallets").click();
    const drawer = pop.locator(".metagent-wd");
    await expect(drawer.getByRole("heading")).toHaveText(["Wallets"]);
    await expect(drawer.getByRole("button", { name: /Track a wallet|Add my wallet/ })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Add wallet" }).click();
    await expect(drawer.getByRole("heading", { name: "Add wallet" })).toBeVisible();
    await drawer.getByLabel("Wallet address").fill(address("pf:new"));
    await drawer.getByLabel("Name (optional)").fill("Whale 1");
    await drawer.getByRole("button", { name: "Save wallet" }).click();
    await expect(pop.locator("#metagent-portfolio-wallets")).toHaveAttribute("aria-label", "Wallets: Whale 1");
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/one-${info.project.name}.png` });
    expect(pop.metagentErrors).toEqual([]);
  });

  test("token logos from Jupiter: monograms first, then logos; one request; a broken logo falls back; card size unchanged", async ({ context, extensionId, serviceWorker }) => {
    const lp = wallet({ seed: "pf6", closed: 0, extraOpen: 1 });
    await mockApis(context, [], { wallets: [lp] });
    const asked = [];
    let release;
    const gate = new Promise((r) => { release = r; });
    await context.route(/\/v1\/token-logos/, async (r) => {
      const mints = new URL(r.request().url()).searchParams.get("mints").split(",");
      asked.push(mints);
      await gate; // hold the answer: positions must show with monograms first
      // The first mint has no logo; SOL's logo answers 404; the others load
      const logos = Object.fromEntries(mints.map((m, i) => [m, i === 0 ? null : `https://static.datapi.jup.ag/token-icons/${m}.webp`]));
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ logos }) });
    });
    const png = fs.readFileSync("assets/icons/logos/amethyst.png");
    await context.route(/static\.datapi\.jup\.ag/, (r) => (r.request().url().includes("So1111")
      ? r.fulfill({ status: 404, body: "" })
      : r.fulfill({ status: 200, contentType: "image/png", body: png })));
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: lp.address, name: "Main Wallet" }], metagent_portfolio_selected: lp.address });
    const pop = await openPopup(context, extensionId);
    const cards = pop.locator(".metagent-portfolio-card");
    await expect(cards).toHaveCount(2);
    const slots = pop.locator(".metagent-portfolio-tokens");
    await expect(slots).toHaveCount(2);
    await expect(slots.first()).toHaveAttribute("aria-hidden", "true");
    await expect(pop.locator(".metagent-portfolio-logo")).toHaveCount(0);
    const before = await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    release();
    // 4 sides: TEST has no logo, SOL (in both cards) answers 404, DAMMY loads
    await expect(pop.locator(".metagent-portfolio-mono")).toHaveCount(3);
    await expect(pop.locator("img.metagent-portfolio-logo")).toHaveCount(1);
    await expect.poll(() => pop.locator("img.metagent-portfolio-logo").evaluateAll((els) => els.every((i) => i.complete && i.naturalWidth > 0))).toBe(true);
    const img = pop.locator("img.metagent-portfolio-logo").first();
    await expect(img).toHaveAttribute("alt", "");
    await expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))).toEqual(before);
    expect(asked.length).toBe(1);
    // The browser logs the deliberate 404 image itself; no other error is allowed
    expect(pop.metagentErrors.filter((e) => !/Failed to load resource: .*404/.test(e))).toEqual([]);
  });

  test("saved Jupiter logos are in the first paint of the cards, without waiting for the logo request", async ({ context, extensionId, serviceWorker }) => {
    const lp = wallet({ seed: "pf7", closed: 0, extraOpen: 1 });
    await mockApis(context, [], { wallets: [lp] });
    let hold = false;
    let asked = 0;
    await context.route(/\/v1\/token-logos/, async (r) => {
      asked++;
      if (hold) return; // never answers on the second open
      const mints = new URL(r.request().url()).searchParams.get("mints").split(",");
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ logos: Object.fromEntries(mints.map((m) => [m, `https://static.datapi.jup.ag/token-icons/${m}.webp`])) }) });
    });
    const png = fs.readFileSync("assets/icons/logos/amethyst.png");
    await context.route(/static\.datapi\.jup\.ag/, (r) => r.fulfill({ status: 200, contentType: "image/png", body: png }));
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: lp.address, name: "Main Wallet" }], metagent_portfolio_selected: lp.address });
    const first = await openPopup(context, extensionId);
    await expect(first.locator("img.metagent-portfolio-logo")).toHaveCount(4);
    // The background saved them (batched write)
    await expect.poll(async () => Object.keys((await storageGet(serviceWorker, "metagent_token_logos"))?.metagent_token_logos || {}).length).toBeGreaterThan(0);
    await first.close();
    hold = true;
    const before = asked;
    // Records whether the first cards ever added to the page already had their logos
    await context.addInitScript(() => {
      new MutationObserver((_, mo) => {
        const card = document.querySelector(".metagent-portfolio-card");
        if (!card) return;
        window.__firstCardLogos = document.querySelectorAll("img.metagent-portfolio-logo").length;
        mo.disconnect();
      }).observe(document, { subtree: true, childList: true });
    });
    const pop = await openPopup(context, extensionId);
    await expect(pop.locator(".metagent-portfolio-card")).toHaveCount(2);
    expect(await pop.evaluate(() => window.__firstCardLogos)).toBe(4);
    expect(asked).toBe(before); // every mint was known: nothing asked
    expect(pop.metagentErrors).toEqual([]);
  });

  test("DLMM pools that open to their positions and DAMM v2 positions, in two groups, bins as bars, price flip; USD / SOL switch persists; no loading box", async ({ context, extensionId, serviceWorker }, info) => {
    const lp = wallet({ seed: "pf6", closed: 0, extraOpen: 1 });
    await mockApis(context, [], { wallets: [lp], delayMs: 400 });
    await storageSet(serviceWorker, { metagent_portfolio_wallets: [{ address: lp.address, name: "Main Wallet" }], metagent_portfolio_selected: lp.address });
    const pop = await openPopup(context, extensionId);
    // While loading: the refresh button is busy, no temporary box or skeleton appears
    await expect(pop.locator("#metagent-portfolio-refresh")).toHaveAttribute("aria-busy", "true");
    await expect(pop.getByText(/Loading (more )?positions…/)).toHaveCount(0);
    await expect(pop.locator(".is-skeleton")).toHaveCount(0);

    const list = pop.getByRole("list", { name: "Open positions" });
    const heads = list.locator(".metagent-portfolio-group-head");
    await expect(heads).toHaveCount(2);
    await expect(pop.locator("#metagent-portfolio-refresh")).toHaveAttribute("aria-busy", "false");
    const [dlmm, damm] = [heads.nth(0), heads.nth(1)];
    await expect(dlmm).toContainText("DLMM");
    await expect(dlmm).toContainText("2 positions");
    await expect(dlmm).toContainText("Fees $0.80"); // 0.4 unclaimed in each
    await expect(damm).toContainText("DAMM v2");
    await expect(dlmm).toHaveAttribute("aria-expanded", "true");
    await expect(damm).toHaveAttribute("aria-expanded", "true");
    // Positions moved up: the first group starts close under the hero; the SOL / USDC row (PF11) fills the gap, adds none
    const [panel, head] = [await pop.locator("#metagent-popup-panel-portfolio").boundingBox(), await dlmm.boundingBox()];
    expect(head.y - panel.y).toBeLessThanOrEqual(180);

    // Collapsed: one card per DLMM pool and one per DAMM v2 position, all one size (PF10)
    const pools = list.locator("article.metagent-portfolio-pool");
    await expect(pools).toHaveCount(1);
    const cards = list.locator(".metagent-portfolio-card");
    await expect(cards).toHaveCount(2);
    const boxes = await cards.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [r.width, r.height]));
    for (const [w, hgt] of boxes) {
      expect(Math.abs(hgt - boxes[0][1])).toBeLessThanOrEqual(1);
      expect(w).toBe(boxes[0][0]);
    }
    // Card surface: glass sample B0, the 50 % ink tint with a 4 px blur
    const surface = await cards.first().evaluate((el) => [getComputedStyle(el).backdropFilter, getComputedStyle(el).backgroundColor]);
    expect(surface).toEqual(["blur(4px)", "rgba(16, 10, 31, 0.5)"]);
    const pool = pools.first();
    const figs = (card) => card.locator(".metagent-portfolio-grid .metagent-portfolio-fig").evaluateAll((els) => els.map((el) => [
      el.querySelector(".metagent-portfolio-fig-label").textContent.trim(),
      el.querySelector(".metagent-portfolio-fig-value").textContent.trim(),
    ]));
    await expect(pool).toContainText("TEST / SOL");
    await expect(pool).toContainText("Bin step 80 · Fee 0.8%");
    expect(await figs(pool)).toEqual([
      ["PnL", "+$3.00"],
      ["Your liquidity", "$160.00"], // 120 + 40
      ["Claimable fees", "$0.80"],
      ["24h Fee/TVL", "0.40%"], // (120·0.48 + 40·0.16) / 160
      ["Pool price", "1.05 SOL/TEST"],
      ["Positions", "2 all in range"],
    ]);
    // No chart on a collapsed pool: its positions' bins are never merged
    await expect(pool.locator(".metagent-portfolio-summary .metagent-portfolio-chart")).toHaveCount(0);

    // Opened: one compact row per position, a small chart of its own bins on the left
    const poolHead = pool.locator(".metagent-portfolio-pool-head");
    await expect(poolHead).toHaveAttribute("aria-expanded", "false");
    await pool.locator(".metagent-portfolio-pair").click({ force: true }); // anywhere on the card opens it
    await expect(poolHead).toHaveAttribute("aria-expanded", "true");
    const rows = pool.locator("li.metagent-portfolio-pos");
    await expect(rows).toHaveCount(2);
    const row = rows.first();
    await expect(row).toContainText("1 - 1.172");
    await expect(row).toContainText("Opened");
    await expect(row).toContainText("Fee/TVL 0.48%");
    await expect(row).toContainText("Liquidity · $120.00");
    await expect(row).toContainText("60 TEST · 0.4 SOL");
    await expect(row).toContainText("Fees · $0.40");
    await expect(row.getByRole("link", { name: /Meteora/ })).toHaveAttribute("target", "_blank");
    const canvas = row.locator("canvas.metagent-portfolio-bins");
    await expect(canvas).toHaveAttribute("data-bars", /\d+/);
    const [chartBox, rowBox] = [await row.locator(".metagent-portfolio-chart").boundingBox(), await row.boundingBox()];
    expect(chartBox.width).toBeLessThan(rowBox.width / 2);
    await expect(row.locator(".metagent-portfolio-price-min")).toContainText("1");
    await expect(row.locator(".metagent-portfolio-price-max")).toContainText("1.172");

    // Flip: every price of the pool, without closing it
    const flip = pool.getByRole("button", { name: "Flip price" });
    await flip.click();
    await expect(flip).toHaveAttribute("aria-pressed", "true");
    await expect(poolHead).toHaveAttribute("aria-expanded", "true");
    expect((await figs(pool))[4]).toEqual(["Pool price", "0.9524 TEST/SOL"]);
    await expect(row).toContainText("0.8527 - 1"); // 1/1.008^20 … 1/1
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/pool-open-flipped-${info.project.name}.png` });
    await flip.click();
    await expect(row).toContainText("1 - 1.172");

    // DAMM v2: figures, unclaimed left with its tokens, total earned right; no bins, never opens
    const dammCard = list.locator("a.metagent-portfolio-card");
    expect(await figs(dammCard)).toEqual([
      ["PnL", "+$0.50"],
      ["Your liquidity", "$100.00"],
      ["24h Fee/TVL", "—"],
      ["Unclaimed", "$0.30"],
      ["Total fees earned", "$2.30"], // 2 claimed + 0.30 unclaimed
    ]);
    await expect(dammCard).toContainText("20 DAMMY · 0.0007 SOL");
    await expect(dammCard.locator(".metagent-portfolio-chart")).toHaveCount(0);
    await expect(dammCard).toHaveAttribute("target", "_blank");

    // Folding: one group at a time, the arrow turns up
    await dlmm.click();
    await expect(dlmm).toHaveAttribute("aria-expanded", "false");
    await expect(pools).toHaveCount(0);
    await expect(damm).toHaveAttribute("aria-expanded", "true");
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/groups-folded-${info.project.name}.png` });
    await dlmm.click();
    await expect(pools).toHaveCount(1);
    await expect(poolHead).toHaveAttribute("aria-expanded", "true"); // the opened pool stays open
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/groups-usd-${info.project.name}.png` });
    const axe = await new AxeBuilder({ page: pop }).include("#metagent-popup-panel-portfolio").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);

    // Free SOL and USDC under the total: fixed units (PF11)
    const [holdSol, holdUsdc] = [pop.locator("#metagent-portfolio-holding-sol"), pop.locator("#metagent-portfolio-holding-usdc")];
    await expect(holdSol).toHaveText(/SOL$/);
    await expect(holdUsdc).toHaveText(/^\$/);
    const held = [await holdSol.textContent(), await holdUsdc.textContent()];
    await damm.click(); // stays folded across the unit switch
    await pop.getByRole("button", { name: "SOL", exact: true }).click();
    await expect(pop.getByRole("button", { name: "SOL", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(pop.locator("#metagent-portfolio-total")).toContainText("SOL");
    await expect(list).not.toContainText("$");
    expect([await holdSol.textContent(), await holdUsdc.textContent()]).toEqual(held); // the switch leaves them alone
    expect((await storageGet(serviceWorker, ["metagent_portfolio_unit"])).metagent_portfolio_unit).toBe("sol");
    // A folded group stays folded across the switch
    await expect(damm).toHaveAttribute("aria-expanded", "false");
    await expect(dlmm).toHaveAttribute("aria-expanded", "true");
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/groups-sol-${info.project.name}.png` });

    const again = await openPopup(context, extensionId);
    await expect(again.getByRole("button", { name: "SOL", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("wallet drawer: full width, hover shows Copy and options; copy, rename, delete", async ({ context, extensionId, serviceWorker }, info) => {
    await mockApis(context, []);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const main = address("pf:main"), whale = address("pf:whale");
    await storageSet(serviceWorker, {
      metagent_portfolio_wallets: [{ address: main, name: "Main Wallet" }, { address: whale, name: "Whale" }],
      metagent_portfolio_selected: main,
    });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-portfolio-wallets").click();
    const drawer = pop.locator(".metagent-wd");
    await expect(drawer).toBeVisible();
    await pop.waitForTimeout(300); // the slide-in
    const [d, p] = [await drawer.boundingBox(), await pop.locator("#metagent-popup").boundingBox()];
    expect(Math.abs(d.width - p.width)).toBeLessThanOrEqual(2);
    await expect(drawer.getByRole("button", { name: "Edit" })).toHaveCount(0);

    const item = drawer.locator(".metagent-wd-item").first();
    const copy = drawer.getByRole("button", { name: "Copy address of Main Wallet" });
    const tools = item.locator(".metagent-wd-row-tools");
    // Normal state: the value shows; hover: Copy and options take its place
    await pop.mouse.move(0, 0);
    await expect(tools).toHaveCSS("opacity", "0");
    await expect(item.locator(".metagent-wd-row-value")).toHaveCSS("visibility", "visible");
    await item.hover();
    await expect(tools).toHaveCSS("opacity", "1");
    await expect(item.locator(".metagent-wd-row-value")).toHaveCSS("visibility", "hidden");
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/drawer-hover-${info.project.name}.png` });
    await copy.click();
    expect(await pop.evaluate(() => navigator.clipboard.readText())).toBe(main);
    // The toast from the top says so; the row keeps its short address
    await expect(pop.locator("#metagent-toast")).toHaveText("Address copied");
    await expect(item).not.toContainText("Copied");

    // Options → Rename
    const more = drawer.getByRole("button", { name: "Wallet options for Main Wallet" });
    await more.click();
    const menu = drawer.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText(["Rename wallet", "Delete wallet"]);
    if (process.env.PF_SHOTS) await pop.waitForTimeout(250); // the menu's drop-in
    if (process.env.PF_SHOTS) await pop.screenshot({ path: `${process.env.PF_SHOTS}/drawer-menu-${info.project.name}.png` });
    await pop.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(more).toBeFocused();
    await item.hover();
    await more.click();
    await menu.getByRole("menuitem", { name: "Rename wallet" }).click();
    await expect(drawer.getByRole("heading", { name: "Rename wallet" })).toBeVisible();
    await expect(drawer.getByLabel("Name", { exact: true })).toHaveValue("Main Wallet");
    await drawer.getByLabel("Name", { exact: true }).fill("Trading");
    await drawer.getByRole("button", { name: "Save", exact: true }).click();
    await expect(drawer.getByRole("button", { name: /^Trading,/ })).toBeVisible();
    await expect(pop.locator("#metagent-portfolio-wallets")).toHaveAttribute("aria-label", "Wallets: Trading");
    expect((await storageGet(serviceWorker, ["metagent_portfolio_wallets"])).metagent_portfolio_wallets[0].name).toBe("Trading");

    // Options → Delete the shown wallet: the other one is shown
    await drawer.locator(".metagent-wd-item").first().hover();
    await drawer.getByRole("button", { name: "Wallet options for Trading" }).click();
    await drawer.getByRole("menuitem", { name: "Delete wallet" }).click();
    await expect(drawer.locator(".metagent-wd-item")).toHaveCount(1);
    expect((await storageGet(serviceWorker, ["metagent_portfolio_wallets"])).metagent_portfolio_wallets.map((w) => w.address)).toEqual([whale]);
    await expect(pop.locator("#metagent-portfolio-wallets")).toHaveAttribute("aria-label", "Wallets: Whale");
    const axe = await new AxeBuilder({ page: pop }).include(".metagent-wd").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
    expect(pop.metagentErrors).toEqual([]);
  });
});

test.describe("popup discovery", () => {
  const PROXY_TOP = "https://metagent-proxy.metagent.workers.dev/v1/top-meteora-pools";
  const addr = (c) => c.repeat(43).slice(0, 43);
  const row = (c, base, dex, tvl, vol, ch) => ({
    attributes: { address: addr(c), name: `${base} / SOL`, reserve_in_usd: String(tvl), volume_usd: { h24: String(vol) }, price_change_percentage: { h24: String(ch) }, pool_created_at: "2026-12-10T08:00:00Z" },
    relationships: { dex: { data: { id: dex } }, base_token: { data: { id: `solana_${addr(c.toLowerCase())}` } }, quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } } },
  });
  const body = { data: [row("A", "BIG", "meteora", 2_000_000, 9_000_000, -2), row("B", "BUSY", "meteora", 100_000, 4_000_000, 12), row("C", "NEW", "meteora-damm-v2", 0, 1_000_000, 80), row("D", "GONE", "meteora-damm-v2", 0, 3_000_000, 50)] };
  // Meteora's own data: real TVL (NEW has 50K there, GeckoTerminal says 0), GONE is drained, NEW's token has 12 holders
  const SOL_SIDE = { address: "So11111111111111111111111111111111111111112", holders: 3_800_000, freeze_authority_disabled: true };
  const meteoraPool = { [addr("A")]: 2_000_000, [addr("B")]: 100_000, [addr("C")]: 50_000, [addr("D")]: 0 };
  const meteoraAnswer = (a) => ({ address: a, tvl: meteoraPool[a], created_at: Date.now() - 30 * 86_400_000, is_blacklisted: false, token_x: SOL_SIDE, token_y: { address: a.toLowerCase().replace(/[^1-9a-km-z]/g, "a"), holders: a === addr("C") ? 12 : 9000, freeze_authority_disabled: true } });
  const fulfil = (r, status, json) => r.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(json) });

  test("lists the busiest pools, sorts without asking again, and Retry recovers", async ({ context, extensionId }) => {
    let calls = 0;
    let ok = false;
    await context.route(PROXY_TOP, (r) => { calls++; return ok ? fulfil(r, 200, body) : fulfil(r, 500, {}); });
    await context.route(/https:\/\/(dlmm|damm-v2)\.datapi\.meteora\.ag\/pools\/.*/, (r) => {
      const a = new URL(r.request().url()).pathname.split("/").pop();
      return a in meteoraPool ? fulfil(r, 200, meteoraAnswer(a)) : fulfil(r, 404, { message: "Pool not found" });
    });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    await expect(pop.getByText("Couldn't load pools.")).toBeVisible({ timeout: 10000 });
    ok = true;
    await pop.getByRole("button", { name: "Retry" }).click();
    const rows = pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText("BIG / SOL");
    await expect(rows.nth(2)).toContainText("$50K"); // DAMM v2: TVL from Meteora, not GeckoTerminal's 0
    await expect(rows.nth(2)).toContainText("Caution"); // 12 holders
    await expect(pop.getByText("1 empty pool hidden")).toBeVisible(); // GONE: drained
    const before = calls;
    await pop.getByRole("radio", { name: "Vol/TVL" }).click();
    await expect(rows.first()).toContainText("BUSY / SOL");
    await expect(rows.last()).toContainText("BIG / SOL"); // lowest Vol/TVL
    await pop.getByRole("radio", { name: "Price move" }).click();
    await expect(rows.first()).toContainText("NEW / SOL");
    expect(calls).toBe(before);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("shows token logos, and the monogram when a logo is missing or fails to load", async ({ context, extensionId }) => {
    const LOGO = "https://coin-images.coingecko.com/coins/images/1/small/big.png";
    const withLogos = { ...body, included: [
      { attributes: { address: addr("a"), symbol: "BIG", image_url: "https://coin-images.coingecko.com/coins/images/1/large/big.png" } },
      { attributes: { address: addr("b"), symbol: "BUSY", image_url: "https://coin-images.coingecko.com/coins/images/2/large/busy.png" } },
      { attributes: { address: "So11111111111111111111111111111111111111112", symbol: "SOL", image_url: "https://assets.geckoterminal.com/images/missing.png" } },
    ] };
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    await context.route(PROXY_TOP, (r) => fulfil(r, 200, withLogos));
    await context.route(/https:\/\/(dlmm|damm-v2)\.datapi\.meteora\.ag\/pools\/.*/, (r) => {
      const a = new URL(r.request().url()).pathname.split("/").pop();
      return a in meteoraPool ? fulfil(r, 200, meteoraAnswer(a)) : fulfil(r, 404, { message: "Pool not found" });
    });
    await context.route(LOGO, (r) => r.fulfill({ status: 200, contentType: "image/png", body: png }));
    await context.route(/coin-images\.coingecko\.com\/coins\/images\/2\//, (r) => r.fulfill({ status: 404, body: "" }));
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    const rows = pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row");
    await expect(rows).toHaveCount(3);
    const big = rows.first().locator(".metagent-discovery-pair > *");
    await expect(big.first()).toHaveAttribute("src", LOGO);
    await expect(big.first()).toHaveAttribute("alt", "");
    await expect(big.nth(1)).toHaveText("SO"); // SOL's image is CoinGecko's "missing" placeholder
    const busy = rows.nth(1).locator(".metagent-discovery-pair > *");
    await expect(busy.first()).toHaveText("BU"); // its logo answered 404
    await expect(pop.locator("#metagent-popup-panel-discovery img.metagent-discovery-logo")).toHaveCount(1);
    expect(await rows.first().evaluate((r) => r.getBoundingClientRect().height)).toBe(await rows.nth(1).evaluate((r) => r.getBoundingClientRect().height));
  });

  test("the saved list shows at once while the fresh one loads; a failed refresh keeps it", async ({ context, extensionId, serviceWorker }) => {
    let release;
    const gate = new Promise((r) => { release = r; });
    let calls = 0;
    await context.route(PROXY_TOP, async (r) => { calls++; await gate; return calls === 1 ? fulfil(r, 200, body) : fulfil(r, 500, {}); });
    await context.route(/https:\/\/(dlmm|damm-v2)\.datapi\.meteora\.ag\/pools\/.*/, (r) => {
      const a = new URL(r.request().url()).pathname.split("/").pop();
      return a in meteoraPool ? fulfil(r, 200, meteoraAnswer(a)) : fulfil(r, 404, { message: "Pool not found" });
    });
    const saved = (sym, url = `https://app.meteora.ag/dlmm/${addr("Z")}`) => ({ address: addr("Z"), type: "DLMM", baseSymbol: sym, quoteSymbol: "SOL", baseMint: "", quoteMint: "", baseLogo: null, quoteLogo: null,
      volume24h: 5e6, tvl: 1e6, volTvl: 5, priceChange24h: 1, createdAt: null, meteoraUrl: url, fdvUsd: null, tvlSource: "meteora", risk: "low", riskReasons: [] });
    await storageSet(serviceWorker, { metagent_discovery_cache: { at: Date.now() - 5 * 60_000, pools: [saved("OLD"), { ...saved("BAD", "javascript:alert(1)"), address: addr("Y") }], hiddenEmpty: 0 } });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    const rows = pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row");
    const list = pop.locator("#metagent-popup-panel-discovery ol.metagent-discovery-list");
    // The proxy hasn't answered: the saved list, without the pool whose link isn't Meteora's
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("OLD / SOL");
    await expect(list).toHaveAttribute("aria-busy", "true");
    await expect(pop.locator(".metagent-discovery-caption")).toContainText("updating");
    release();
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText("BIG / SOL");
    await expect(list).toHaveAttribute("aria-busy", "false");
    await expect(pop.locator(".metagent-discovery-caption")).toHaveText("Sorted by Volume");
    // The fresh list was saved for next time
    await expect.poll(async () => ((await storageGet(serviceWorker, "metagent_discovery_cache"))?.metagent_discovery_cache?.pools || []).length).toBe(3);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("a failed refresh keeps the saved list on screen, captioned with its age", async ({ context, extensionId, serviceWorker }) => {
    await context.route(PROXY_TOP, (r) => fulfil(r, 500, {}));
    const pool = { address: addr("Z"), type: "DLMM", baseSymbol: "OLD", quoteSymbol: "SOL", baseMint: "", quoteMint: "", baseLogo: null, quoteLogo: null,
      volume24h: 5e6, tvl: 1e6, volTvl: 5, priceChange24h: 1, createdAt: null, meteoraUrl: `https://app.meteora.ag/dlmm/${addr("Z")}`, fdvUsd: null, tvlSource: "meteora", risk: "high", riskReasons: ["Few holders"] };
    await storageSet(serviceWorker, { metagent_discovery_cache: { at: Date.now() - 3 * 3600e3, pools: [pool], hiddenEmpty: 0 } });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    await expect(pop.locator(".metagent-discovery-caption")).toHaveText("Sorted by Volume · saved 3 h ago", { timeout: 10000 });
    const rows = pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("High risk");
    await expect(pop.getByText("Couldn't load pools.")).toHaveCount(0);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("a saved list older than 24 h is not shown", async ({ context, extensionId, serviceWorker }) => {
    await context.route(PROXY_TOP, () => {}); // never answers
    await storageSet(serviceWorker, { metagent_discovery_cache: { at: Date.now() - 25 * 3600e3, pools: [{ address: addr("Z"), type: "DLMM", baseSymbol: "OLD", quoteSymbol: "SOL", meteoraUrl: `https://app.meteora.ag/dlmm/${addr("Z")}` }], hiddenEmpty: 0 } });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").click();
    await expect(pop.getByText("Loading pools…")).toBeVisible();
    await pop.waitForTimeout(300);
    await expect(pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row")).toHaveCount(0);
  });

  test("hovering the nav tab starts the load; the click shares it (one proxy request)", async ({ context, extensionId }) => {
    let calls = 0;
    await context.route(PROXY_TOP, async (r) => { calls++; await new Promise((res) => setTimeout(res, 300)); return fulfil(r, 200, body); });
    await context.route(/https:\/\/(dlmm|damm-v2)\.datapi\.meteora\.ag\/pools\/.*/, (r) => {
      const a = new URL(r.request().url()).pathname.split("/").pop();
      return a in meteoraPool ? fulfil(r, 200, meteoraAnswer(a)) : fulfil(r, 404, { message: "Pool not found" });
    });
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-discovery").hover();
    await expect.poll(() => calls).toBe(1);
    await pop.locator("#metagent-popup-tab-discovery").click();
    await expect(pop.locator("#metagent-popup-panel-discovery a.metagent-discovery-row")).toHaveCount(3);
    expect(calls).toBe(1);
    expect(await pop.locator("img.metagent-discovery-logo[loading]").count()).toBe(0);
    expect(pop.metagentErrors).toEqual([]);
  });
});
