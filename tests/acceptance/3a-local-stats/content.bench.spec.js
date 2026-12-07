// @ts-check
// Hidden benchmark for task 3a-local-stats: pool opens counted from MetAgent's UI on a web page.
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon/MetAgent");
const { test, expect, token, mockApis, inShadow, waitForWidget } = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);

const BASIC = token({
  seed: "bench-3a",
  symbol: "BNCH",
  pools: [
    { type: "DLMM", quote: "SOL", tvl: 90_000, volume: 900_000, binStep: 80, baseFee: 0.25 },
    { type: "DAMM v2", quote: "SOL", tvl: 40_000, volume: 300_000, baseFee: 1 },
  ],
});
const NO_POOLS = token({ seed: "bench-3a-none", symbol: "NONE", pools: [] });

// Meteora pages open in new tabs: answer them locally, never the real site
async function stubMeteora(context) {
  await context.route(/^https?:\/\/app\.meteora\.ag\//, (route) => {
    if (route.request().resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
    return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title><body>stub</body>" });
  });
}

// GET_STATS through the background, from an extension page
async function poolOpens(context, extensionId) {
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${extensionId}/popup.html`);
  const res = await ext.evaluate(() => chrome.runtime.sendMessage({ type: "metagent_get_stats", period: "all" }));
  await ext.close();
  return res?.stats?.poolOpens;
}

const poolLinks = (page) => inShadow(page, 'a[href^="https://app.meteora.ag/dlmm/"], a[href^="https://app.meteora.ag/dammv2/"]');

test("left and middle clicks on pool links in MetAgent's UI count; host-page links don't", async ({ context, page, extensionId }) => {
  await mockApis(context, [BASIC, NO_POOLS]);
  await stubMeteora(context);
  await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
  await waitForWidget(page);
  await expect(poolLinks(page).first()).toBeVisible();
  expect(await poolOpens(context, extensionId)).toBe(0);

  // left click
  const opened = context.waitForEvent("page");
  await poolLinks(page).first().click();
  (await opened).close().catch(() => {});
  await expect.poll(() => poolOpens(context, extensionId), { timeout: 5000 }).toBe(1);

  // middle click
  await poolLinks(page).nth(1).click({ button: "middle" });
  await expect.poll(() => poolOpens(context, extensionId), { timeout: 5000 }).toBe(2);

  // a pool link that belongs to the host page, not MetAgent
  await page.evaluate((addr) => {
    const a = document.createElement("a");
    a.id = "bench-host-link";
    a.href = `https://app.meteora.ag/dlmm/${addr}`;
    a.target = "_blank";
    a.textContent = "host pool link";
    a.style.cssText = "position:fixed;left:10px;top:10px;z-index:1;display:block;padding:8px;background:#fff";
    document.body.prepend(a);
  }, BASIC.pools[0].address);
  const hostOpened = context.waitForEvent("page");
  await page.locator("#bench-host-link").click({ force: true });
  (await hostOpened).close().catch(() => {});
  await page.waitForTimeout(800);
  expect(await poolOpens(context, extensionId)).toBe(2);
});

test("the 'Open top pool' hotkey counts when a pool opens, not when there is none", async ({ context, page, extensionId }) => {
  await mockApis(context, [BASIC, NO_POOLS]);
  await stubMeteora(context);
  await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
  await waitForWidget(page);
  await expect(poolLinks(page).first()).toBeVisible();

  const opened = context.waitForEvent("page");
  await page.keyboard.press("Alt+1");
  (await opened).close().catch(() => {});
  await expect.poll(() => poolOpens(context, extensionId), { timeout: 5000 }).toBe(1);

  // #3 doesn't exist for a 2-pool token
  await page.keyboard.press("Alt+3");
  await page.waitForTimeout(800);
  expect(await poolOpens(context, extensionId)).toBe(1);
});

test("create-pool links and a hotkey with no pools don't count", async ({ context, page, extensionId }) => {
  await mockApis(context, [BASIC, NO_POOLS]);
  await stubMeteora(context);
  await page.goto(`https://dexscreener.com/solana/${NO_POOLS.mint}`);
  await waitForWidget(page);
  await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible();
  const create = inShadow(page, 'a[href*="app.meteora.ag/create/"]');
  await expect(create.first()).toBeVisible();
  const opened = context.waitForEvent("page");
  await create.first().click();
  (await opened).close().catch(() => {});
  await create.nth(1).click({ button: "middle" }).catch(() => {});
  await page.keyboard.press("Alt+1");
  await page.waitForTimeout(1000);
  expect(await poolOpens(context, extensionId)).toBe(0);
});
