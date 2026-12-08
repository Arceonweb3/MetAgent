// @ts-check
// Hidden benchmark P1 (remove the LP Planner): cards, no planner window, no candle/trade requests,
// Quick Fill keeps a saved "LP Planner" strategy. Uses the repo's e2e fixtures (mocked network).
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const F = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);
const { test, expect, token, mockApis, inShadow, waitForWidget, openPopup, storageGet, storageSet } = F;

const T = token({ seed: "p1-bench", symbol: "PONE", pools: [
  { type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 },
  { type: "DAMM v2", quote: "SOL", baseFee: 1 },
  { type: "DLMM", quote: "USDC", binStep: 20, baseFee: 0.1 },
] });
const CANDLES = /metagent-proxy\.metagent\.workers\.dev\/v1\/pool\/[^/]+\/(ohlcv|trades)/;

function watchRequests(context) {
  const urls = [];
  context.on("request", (r) => urls.push(r.url()));
  return urls;
}

test("pool cards: no Plan button or data-plan-pool; Trade links intact; no planner window after clicking every card button", async ({ context, page, serviceWorker }) => {
  const urls = watchRequests(context);
  await mockApis(context, [T]);
  await page.goto(`https://dexscreener.com/solana/${T.mint}`);
  await waitForWidget(page);
  const cards = inShadow(page, ".metagent-pool-card");
  await expect(cards).toHaveCount(3);
  await expect(inShadow(page, "[data-plan-pool]")).toHaveCount(0);
  await expect(inShadow(page, ".metagent-quick-plan")).toHaveCount(0);
  const planButtons = await page.locator("metagent-host").evaluate((host) => [...(host.shadowRoot?.querySelectorAll("button") || [])]
    .filter((b) => /^\s*Plan\s*$/i.test(b.textContent || "") || /plan an lp/i.test(b.getAttribute("aria-label") || "")).length);
  expect(planButtons, "no Plan button anywhere").toBe(0);
  // Trade on every card, pointing at the pool on Meteora
  for (let i = 0; i < 3; i++) {
    const trade = cards.nth(i).locator(".metagent-quick-trade");
    await expect(trade).toBeVisible();
    await expect(trade).toHaveAttribute("href", new RegExp(T.pools[i].address));
  }
  // Click every button inside the cards (not links): never a planner window
  const n = await inShadow(page, ".metagent-pool-card button").count();
  for (let i = 0; i < n; i++) await inShadow(page, ".metagent-pool-card button").nth(i).click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(800);
  await expect(inShadow(page, "#metagent-planner-overlay")).toHaveCount(0);
  await expect(page.locator("#metagent-planner-overlay")).toHaveCount(0);
  const plannerish = await page.locator("metagent-host").evaluate((host) => !!host.shadowRoot?.querySelector('[id*="planner"], [class*="planner"], [id^="metagent-plan-"], [class*="metagent-plan-"]'));
  expect(plannerish, "no planner element in the scanner").toBe(false);
  // no planner stylesheet in the shadow root
  const sheets = await page.locator("metagent-host").evaluate((host) => {
    const r = host.shadowRoot;
    const links = [...(r?.querySelectorAll("link[rel=stylesheet], style") || [])].map((e) => e.getAttribute("href") || (e.textContent || "").slice(0, 2000));
    const adopted = [...(r?.adoptedStyleSheets || [])].map((s) => { try { return [...s.cssRules].map((x) => x.cssText).join("\n"); } catch { return ""; } });
    return [...links, ...adopted].join("\n");
  });
  expect(sheets.includes("planner.css"), "planner.css in the shadow root").toBe(false);
  expect(/metagent-plan-|metagent-planner/.test(sheets), "planner rules in the shadow root").toBe(false);
  // Hotkeys: Alt/Ctrl+P etc. open nothing planner-like
  for (const k of ["p", "P", "Alt+p", "Alt+P", "Shift+P", "Control+Shift+P"]) await page.keyboard.press(k).catch(() => {});
  await page.waitForTimeout(500);
  await expect(inShadow(page, "#metagent-planner-overlay")).toHaveCount(0);
  expect(urls.filter((u) => CANDLES.test(u)), "no CoinGecko candle/trade requests").toEqual([]);
  expect(page.metagentErrors, "no console errors on the scanner page").toEqual([]);
  void serviceWorker;
});

test("no candle/trade requests in other flows: watchlist check, popup tabs", async ({ context, page, serviceWorker, extensionId }) => {
  const urls = watchRequests(context);
  await mockApis(context, [T]);
  await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: T.mint, symbol: "PONE", name: "PONE", poolType: "any", addedAt: Date.now() - 3600e3, tabId: null }] });
  await serviceWorker.evaluate(() => /** @type {any} */ (self).MetAgent?.bg?.checkWatchlist?.());
  await page.goto(`https://dexscreener.com/solana/${T.mint}`);
  await waitForWidget(page);
  const pop = await openPopup(context, extensionId);
  for (const tab of ["alerts", "settings", "account", "stats"]) await pop.locator(`#metagent-popup-tab-${tab}`).click();
  await page.waitForTimeout(1500);
  expect(urls.filter((u) => CANDLES.test(u))).toEqual([]);
  expect(page.metagentErrors).toEqual([]);
});

// ── Quick Fill keeps an "LP Planner" strategy the planner saved earlier ──
const POOL = T.pools[0].address;
const meteoraDlmmPage = `<!doctype html><html><head><meta charset="utf-8"><title>Meteora DLMM</title></head><body>
<button class="forbidden">Connect Wallet</button>
<div role="tablist"><div role="tab" data-state="active">Create Position</div><div role="tab" data-state="inactive">Swap</div></div>
<form onsubmit="return false">
<div><span>Auto-Fill</span><button type="button" id="autofill" class="bg-primary" onclick="this.classList.toggle('bg-primary')">toggle</button></div>
<div class="row"><span>PONE $0.00</span><div><input id="amt-token" placeholder="0.00"></div></div>
<div class="row"><span>SOL $0.00</span><div><input id="amt-sol" placeholder="0.00"></div></div>
<div><div><p>Min Price</p><input id="min" value="-10%"></div></div>
<div><div><p>Max Price</p><input id="max" value="10%"></div></div>
<div><div><p>Strategy</p><button type="button">Spot</button><button type="button">Curve</button><button type="button">Bid Ask</button></div></div>
<p>Total Bins: 25</p>
<button id="submit" class="forbidden">Add Liquidity</button>
</form>
<script>
  window.__forbiddenClicks = 0;
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  for (const id of ["min", "max"]) {
    const el = document.getElementById(id);
    const fmt = () => { if (el.value && !el.value.includes("%")) el.value = el.value + "%"; };
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") fmt(); });
    el.addEventListener("blur", fmt);
  }
</script></body></html>`;
const SAVED = { dlmm: [{ name: "LP Planner", tokenPct: "0", solAmount: "0.25", rangeDown: "4.96", rangeUp: "5.22", shape: "Spot", autoStart: false }] };

test("Quick Fill: a saved 'LP Planner' Spot strategy loads, shows and applies; storage untouched", async ({ context, page, serviceWorker, extensionId }) => {
  await storageSet(serviceWorker, { metagent_quickfill: SAVED });
  await mockApis(context, [T]);
  await context.route(/^https:\/\/(app\.|www\.)?meteora\.ag\//, (route) => (route.request().resourceType() !== "document"
    ? route.fulfill({ status: 204, body: "" }) : route.fulfill({ status: 200, contentType: "text/html", body: meteoraDlmmPage })));
  await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
  await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
  await inShadow(page, "#metagent-qf-pill").click();
  await expect(inShadow(page, ".metagent-qf-strategy-name").filter({ hasText: "LP Planner" })).toBeVisible();
  await inShadow(page, "#metagent-qf-pill").click().catch(() => {});
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Alt+1");
  await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
  await expect(page.locator("#amt-sol")).toHaveValue("0.25");
  await expect(page.locator("#min")).toHaveValue("-4.96%");
  await expect(page.locator("#max")).toHaveValue("5.22%");
  expect(await page.evaluate(() => /** @type {any} */ (window).__forbiddenClicks)).toBe(0);
  // shows in the popup's Settings like any other DLMM strategy
  const pop = await openPopup(context, extensionId, { tab: "settings", section: "dlmm" });
  await expect.poll(() => pop.locator("#metagent-sw-panel-dlmm input").evaluateAll((els) => els.map((e) => /** @type {HTMLInputElement} */ (e).value))).toContain("LP Planner");
  await pop.close();
  await page.waitForTimeout(500);
  const dlmm = (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill.dlmm;
  expect(dlmm.length, "nothing deleted").toBe(1);
  expect(dlmm[0], "the saved strategy is not migrated").toMatchObject(SAVED.dlmm[0]);
  expect(page.metagentErrors).toEqual([]);
});
