// Screenshot capture (not a pass/fail check): 420×600 lists and sub-pages, default and Candy.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";
import { chromium } from "@playwright/test";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, "dist");
test("shots", async () => {
  test.skip(!process.env.BENCH_SHOTS);
  const context = await chromium.launchPersistentContext("", { channel: "chromium", headless: true, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] });
  let [sw] = context.serviceWorkers(); if (!sw) sw = await context.waitForEvent("serviceworker");
  const id = sw.url().split("/")[2];
  await sw.evaluate(() => chrome.storage.local.set({ metagent_pending_notifs: [{ mint: "So11111111111111111111111111111111111111112", symbol: "POP", name: "Pop", poolType: "dlmm", addedAt: Date.now() }], metagent_tg_token: "123456789:FAKE_test_token_not_a_real_bot_00", metagent_tg_chat_id: "42" }));
  const report = [];
  for (const theme of ["default", "candy"]) {
    await sw.evaluate((t) => chrome.storage.local.set({ metagent_theme: t }), theme);
    const pop = await context.newPage();
    await pop.setViewportSize({ width: 420, height: 600 });
    await pop.goto(`chrome-extension://${id}/popup.html`);
    await expect(pop.locator("#metagent-popup-tab-stats")).toBeVisible();
    const shot = async (name) => {
      await pop.waitForTimeout(400);
      await pop.screenshot({ path: path.join(HERE, "shots", `${theme}-${name}.png`) });
      report.push({ theme, name, ...(await pop.evaluate(() => {
        const clipped = [...document.querySelectorAll("body *")].filter((e) => e instanceof HTMLElement && e.getClientRects().length && e.children.length === 0 && (e.textContent || "").trim()
          && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible")).map((e) => (e.id || e.className) + ":" + e.textContent.trim().slice(0, 30));
        return { hScroll: document.documentElement.scrollWidth > innerWidth, clipped };
      })) });
    };
    await pop.locator("#metagent-popup-tab-settings").click(); await shot("settings-list");
    await pop.locator("#metagent-popup-row-dlmm").click(); await shot("settings-dlmm");
    await pop.locator("#metagent-popup-tab-alerts").click(); await shot("alerts-list");
    await pop.locator("#metagent-popup-row-telegram").click(); await shot("alerts-telegram");
    await pop.close();
  }
  console.log(JSON.stringify(report, null, 1));
  await context.close();
});
