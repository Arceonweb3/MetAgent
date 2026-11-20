// @ts-check
// Performance measurements (mocked APIs, so runs are comparable). These record numbers rather than
// enforce budgets: results go to test-results/perf.json and the test annotations.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, token, mockApis, inShadow, waitForWidget } from "./fixtures.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const results = {};
const record = (key, value) => { results[key] = value; test.info().annotations.push({ type: key, description: JSON.stringify(value) }); };
test.afterAll(() => {
  const file = path.resolve(__dirname, "../../test-results/perf.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  fs.writeFileSync(file, JSON.stringify({ ...prev, ...results, at: new Date().toISOString() }, null, 2));
});

const manyPools = (seed, n) => token({
  seed,
  symbol: seed.toUpperCase().slice(0, 10),
  pools: Array.from({ length: n }, (_, i) => ({
    type: i % 3 === 0 ? "DAMM v2" : "DLMM",
    quote: i % 4 === 0 ? "USDC" : "SOL",
    tvl: 1_000_000 / (i + 1), volume: 5_000_000 / (i + 1), binStep: [20, 50, 80, 100][i % 4], baseFee: [0.1, 0.25, 1, 2][i % 4],
  })),
});
const SMALL = manyPools("perf5", 5);
const MEDIUM = manyPools("perf50", 50);
const LARGE = manyPools("perf200", 200);
const SWITCH = Array.from({ length: 30 }, (_, i) => manyPools(`switch${i}`, 8));

// Long tasks and layout shifts, collected from page start
async function observe(context) {
  await context.addInitScript(() => {
    window.__perf = { longTasks: [], };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.longTasks.push(Math.round(e.duration)); })
      .observe({ type: "longtask", buffered: true });
  });
}

test.describe("performance", () => {
  test.describe.configure({ mode: "serial" });

  for (const [label, t] of [["5 pools", SMALL], ["50 pools", MEDIUM], ["200 pools", LARGE]]) {
    test(`time to first pool card, ${label}`, async ({ context, page }) => {
      await observe(context);
      const apis = await mockApis(context, [t], { delayMs: 40 });
      const t0 = Date.now();
      await page.goto(`https://dexscreener.com/solana/${t.mint}`);
      const tNav = Date.now();
      await waitForWidget(page);
      const tHost = Date.now();
      await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible({ timeout: 20000 });
      const tCard = Date.now();
      const perf = await page.evaluate(() => window.__perf);
      const scanReqs = apis.calls.length;
      // 10 s of live polling on screen
      await page.waitForTimeout(10_000);
      const perfAfter = await page.evaluate(() => window.__perf);
      const pollReqs = apis.calls.length - scanReqs;
      const byApi = apis.calls.reduce((m, c) => ({ ...m, [c.api]: (m[c.api] || 0) + 1 }), {});
      const dom = await page.evaluate(() => document.querySelector("metagent-host").shadowRoot.querySelectorAll("*").length);
      record(`firstCard ${label}`, {
        navMs: tNav - t0, hostVisibleMs: tHost - t0, firstCardMs: tCard - t0,
        scanRequests: scanReqs, requestsPer10sPolling: pollReqs, byApi,
        longTasksDuringScan: perf.longTasks, longTasksDuring10sPoll: perfAfter.longTasks.slice(perf.longTasks.length),
        shadowDomNodes: dom,
      });
      expect(page.metagentErrors).toEqual([]);
    });
  }

  test("render cost of the pool list (renderPoolsView via filter changes), 200 pools", async ({ context, page }) => {
    await mockApis(context, [LARGE]);
    await page.goto(`https://dexscreener.com/solana/${LARGE.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible();
    // Show all pools (Top N = all), then time open → apply round trips that re-render the list
    await page.keyboard.press("Alt+F");
    const all = inShadow(page, "[data-group='topN'] [data-val='all']");
    if (await all.count()) await all.click();
    await inShadow(page, "#metagent-btn-fapply").click();
    await expect.poll(() => inShadow(page, ".metagent-pool-card").count()).toBeGreaterThan(100);
    const cards = await inShadow(page, ".metagent-pool-card").count();
    const timings = [];
    for (const sort of ["fees", "tvl", "ratio", "volume"]) {
      await page.keyboard.press("Alt+F");
      await inShadow(page, `[data-group='sortBy'] [data-val='${sort}']`).click();
      const ms = await page.evaluate(() => new Promise((resolve) => {
        const root = document.querySelector("metagent-host").shadowRoot;
        const t0 = performance.now();
        root.querySelector("#metagent-btn-fapply").click();
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(performance.now() - t0))));
      }));
      timings.push({ sort, ms });
    }
    const dom = await page.evaluate(() => document.querySelector("metagent-host").shadowRoot.querySelectorAll("*").length);
    record("renderAll200", { cards, applyToPaintMs: timings, shadowDomNodes: dom });
  });

  test("memory and DOM over 30 token switches (leak check)", async ({ context, page }) => {
    await mockApis(context, SWITCH);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const metric = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      const { metrics } = await cdp.send("Performance.getMetrics");
      const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
      return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), nodes: m.Nodes, listeners: m.JSEventListeners };
    };
    await page.goto(`https://dexscreener.com/solana/${SWITCH[0].mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible();
    const start = await metric();
    const switchMs = [];
    for (let round = 0; round < 3; round++) {
      for (const t of SWITCH) {
        const s = Date.now();
        await page.evaluate((m) => window.go(`/solana/${m}`), t.mint);
        await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(t.symbol);
        switchMs.push(Date.now() - s);
      }
    }
    const end = await metric();
    const sorted = [...switchMs].sort((a, b) => a - b);
    record("tokenSwitch x90", {
      start, end,
      switchMs: { median: sorted[Math.floor(sorted.length / 2)], p95: sorted[Math.floor(sorted.length * 0.95)], max: sorted.at(-1) },
    });
    // Listener growth would mean handlers are added per render and never removed
    expect.soft(end.listeners - start.listeners, "event listeners grew over 90 switches").toBeLessThan(200);
  });

  test("service worker: memory after 60 scans", async ({ context, page, serviceWorker }) => {
    const tokens = Array.from({ length: 60 }, (_, i) => manyPools(`sw${i}`, 10));
    await mockApis(context, tokens);
    await page.goto(`https://dexscreener.com/solana/${tokens[0].mint}`);
    await waitForWidget(page);
    const t0 = Date.now();
    for (const t of tokens) {
      await page.evaluate((m) => window.go(`/solana/${m}`), t.mint);
      await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(t.symbol);
    }
    const totalMs = Date.now() - t0;
    await page.waitForTimeout(1500); // the warm-cache mirror saves ~1s after a change
    const warm = await serviceWorker.evaluate(() => chrome.storage.session.get(null).then((s) => {
      const c = s.metagent_warm_cache || {};
      return { bytes: JSON.stringify(s).length, rows: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.length])) };
    }));
    record("serviceWorker 60 scans", { totalMs, perScanMs: Math.round(totalMs / 60), warmCache: warm });
  });
});
