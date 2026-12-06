// @ts-check
// Smoke tests against the real APIs (DexScreener, Meteora Data API, Solana RPC) and live
// app.meteora.ag pages. Telegram and Discord stay mocked.
// Run with: npm run test:e2e:live
import esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, mockTelegram, mockDiscord, inShadow, waitForWidget } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const JUP_DLMM_POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";

// Bundle the real src/quickfill/selectors.js once so live checks test the exact extension lookups
// with zero duplicated selector code and zero production global exposure.
const SELECTORS_IIFE = esbuild.buildSync({
  entryPoints: [path.join(ROOT, "src/quickfill/selectors.js")],
  bundle: true,
  format: "iife",
  globalName: "__metagentLiveSelectors",
  platform: "browser",
  target: ["chrome120"],
  write: false,
}).outputFiles[0].text;

// Runs a probe function `(dom) => ...` inside the live page using the real `dom` lookup object.
async function probeSelectors(page, fn) {
  await page.evaluate((code) => {
    if (!globalThis.__metagentLiveSelectors) (0, eval)(code);
  }, SELECTORS_IIFE);
  return page.evaluate((fnSrc) => {
    const dom = globalThis.__metagentLiveSelectors.dom;
    return (0, eval)(`(${fnSrc})`)(dom);
  }, fn.toString());
}

async function waitForSelectors(page, fn, { timeout = 30000 } = {}) {
  await expect.poll(async () => {
    const res = await probeSelectors(page, fn);
    return Object.entries(res).filter(([, ok]) => !ok).map(([name]) => name);
  }, { timeout, intervals: [250, 500, 1000] }).toEqual([]);
  return probeSelectors(page, fn);
}

test.describe("live APIs @live", () => {
  // Phase 5: the shared new-pool feed the 1-min watchlist check reads. Called from the extension's
  // service worker (no Origin header, like the real check), through the deployed proxy.
  test("the proxy's new Meteora pools feed is fresh and Meteora-only @live", async ({ serviceWorker }) => {
    const res = await serviceWorker.evaluate(async () => {
      const r = await fetch("https://metagent-proxy.metagent.workers.dev/v1/new-meteora-pools", {
        headers: { "X-MetAgent-Install": crypto.randomUUID() },
      });
      return { status: r.status, source: r.headers.get("x-data-source"), body: r.ok ? await r.json() : null };
    });
    expect(res.status).toBe(200);
    expect(res.source).toBe("CoinGecko");
    const pools = res.body.data;
    expect(pools.length).toBeGreaterThan(0);
    for (const p of pools) expect(["meteora", "meteora-damm-v2"]).toContain(p.relationships.dex.data.id);
    const created = pools.map((p) => Date.parse(p.attributes.pool_created_at));
    expect(created).toEqual([...created].sort((a, b) => b - a)); // newest first
    const newestMin = (Date.now() - created[0]) / 60000;
    const pageSpanMin = (created[0] - created[created.length - 1]) / 60000;
    test.info().annotations.push({ type: "live result", description: JSON.stringify({ pools: pools.length, newestMin, pageSpanMin }) });
    expect(newestMin).toBeLessThan(30); // Meteora gets about one new pool a minute
  });

  test("a real token gets real Meteora pools @live", async ({ context, page }) => {
    await mockTelegram(context);
    await mockDiscord(context);
    const t0 = Date.now();
    await page.goto(`https://dexscreener.com/solana/${JUP}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible({ timeout: 20000 });
    const firstCardMs = Date.now() - t0;
    const cards = await inShadow(page, ".metagent-pool-card").count();
    const names = await inShadow(page, ".metagent-pool-name").allTextContents();
    const types = await inShadow(page, ".metagent-type-badge").allTextContents();
    const rug = await inShadow(page, ".metagent-rug-pill").textContent().catch(() => null);
    test.info().annotations.push({ type: "live result", description: JSON.stringify({ firstCardMs, cards, names, types, rug }) });
    for (const t of types) expect(["DLMM", "DAMM v2"]).toContain(t);
    expect(page.metagentErrors).toEqual([]);
  });

  test("Quick Fill selectors resolve on a real Meteora DLMM pool page @live", async ({ context, page }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await mockTelegram(context);
    await mockDiscord(context);
    await page.goto(`https://app.meteora.ag/dlmm/${JUP_DLMM_POOL}`, { waitUntil: "domcontentloaded" });
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 30000 });
    const pill = await inShadow(page, ".metagent-qf-pill").textContent();

    // If the page opens on another tab, click Create Position before probing the form controls
    await page.waitForFunction(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      return tabs.length > 0 || document.querySelectorAll('input[placeholder="0.00"]').length >= 2;
    }, null, { timeout: 30000 });
    const createTab = page.locator('[role="tab"]', { hasText: /^Create Position$/ });
    if (await createTab.count() && (await createTab.getAttribute("data-state")) !== "active") {
      await createTab.click();
    }

    const found = await waitForSelectors(page, (dom) => ({
      createTabActive: dom.createPositionTabActive(),
      amountInputs: dom.amountInputs().length >= 2,
      autoFillToggle: Boolean(dom.autoFillToggle()),
      minRange: Boolean(dom.rangeInput("Min Price")),
      maxRange: Boolean(dom.rangeInput("Max Price")),
      spot: Boolean(dom.fieldButton("Strategy", "Spot")),
      curve: Boolean(dom.fieldButton("Strategy", "Curve")),
      bidAsk: Boolean(dom.fieldButton("Strategy", "Bid Ask")),
      startButton: Boolean(dom.startButton()),
    }));
    test.info().annotations.push({ type: "live dlmm selectors", description: JSON.stringify({ pill, found }) });
    expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
  });

  test("Quick Fill selectors resolve on a real Meteora DAMM v2 pool page @live", async ({ context, page }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await mockTelegram(context);
    await mockDiscord(context);
    const res = await fetch("https://damm-v2.datapi.meteora.ag/pools?page=1&page_size=1&sort_by=tvl:desc");
    expect(res.ok, "Meteora DAMM v2 top pool lookup").toBe(true);
    const pool = (await res.json())?.data?.[0]?.address;
    expect(pool, "DAMM v2 pool address").toBeTruthy();

    await page.goto(`https://app.meteora.ag/dammv2/${pool}`, { waitUntil: "domcontentloaded" });
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 30000 });

    const found = await waitForSelectors(page, (dom) => ({
      createTabActive: dom.createPositionTabActive(),
      amountInputs: dom.amountInputs().length >= 1,
      startButton: Boolean(dom.startButton()),
    }));
    test.info().annotations.push({ type: "live dammv2 selectors", description: JSON.stringify({ pool, found }) });
    expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
  });

  test("Quick Fill selectors resolve on live Create DLMM page @live", async ({ context, page }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await mockTelegram(context);
    await mockDiscord(context);
    await page.goto("https://app.meteora.ag/create/dlmm/standard", { waitUntil: "domcontentloaded" });
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 30000 });

    const found = await waitForSelectors(page, (dom) => {
      const base = dom.tokenField("Base Token");
      return {
        baseToken: Boolean(base),
        basePicker: Boolean(dom.tokenPickerTrigger(base)),
        quoteToken: Boolean(dom.tokenField("Quote Token")),
        quoteSol: Boolean(dom.fieldButton("Quote Token", "SOL")),
        quoteUsdc: Boolean(dom.fieldButton("Quote Token", "USDC")),
        initialPrice: Boolean(dom.fieldInput("Initial Price")),
        baseFee: Boolean(dom.dropdownTrigger("Base Fee")),
        binStep: Boolean(dom.dropdownTrigger("Bin Step")),
        feeMode: Boolean(dom.fieldButton("Fee Collection Mode", "Quote")),
        liquidityMining: Boolean(dom.fieldButton("Liquidity Mining Support", "Yes")),
      };
    });
    test.info().annotations.push({ type: "live create-dlmm selectors", description: JSON.stringify(found) });
    expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
  });

  test("Quick Fill selectors resolve on live Create DAMM v2 page @live", async ({ context, page }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await mockTelegram(context);
    await mockDiscord(context);
    await page.goto("https://app.meteora.ag/create/dammv2/standard", { waitUntil: "domcontentloaded" });
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 30000 });

    const found = await waitForSelectors(page, (dom) => {
      const base = dom.tokenField("Base Token");
      return {
        baseToken: Boolean(base),
        basePicker: Boolean(dom.tokenPickerTrigger(base)),
        quoteToken: Boolean(dom.tokenField("Quote Token")),
        quoteSol: Boolean(dom.fieldButton("Quote Token", "SOL")),
        initialPrice: Boolean(dom.fieldInput("Initial Price")),
        baseAmount: Boolean(dom.fieldInput("Base Token Amount")),
        feeModeFixed: Boolean(dom.fieldButton("Base Fee Mode", "Fixed")),
        feeTier: Boolean(dom.fieldButton("Fee Tier", "1%")),
        feeCollection: Boolean(dom.fieldButton("Fee Collection Mode", "Quote")),
        dynamicFee: Boolean(dom.fieldButton("Dynamic Fee", "Yes")),
      };
    });
    test.info().annotations.push({ type: "live create-damm selectors", description: JSON.stringify(found) });
    expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
  });
});
