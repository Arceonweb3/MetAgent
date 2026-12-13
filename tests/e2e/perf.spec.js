// @ts-check
// Performance measurements (mocked APIs, so runs are comparable). These record numbers rather than
// enforce budgets: results go to test-results/perf.json and the test annotations.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, token, wallet, mockApis, inShadow, waitForWidget, openPopup } from "./fixtures.js";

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
    // Each setting is a closed accordion section until its header is clicked
    await inShadow(page, "#metagent-facc-head-topN").click();
    const all = inShadow(page, "[data-group='topN'] [data-val='all']");
    if (await all.count()) await all.click();
    await inShadow(page, "#metagent-btn-fapply").click();
    await expect.poll(() => inShadow(page, ".metagent-pool-card").count()).toBeGreaterThan(100);
    const cards = await inShadow(page, ".metagent-pool-card").count();
    const timings = [];
    for (const sort of ["fees", "tvl", "ratio", "volume"]) {
      await page.keyboard.press("Alt+F");
      await inShadow(page, "#metagent-facc-head-sortBy").click();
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

// The Account tab against the account server at a realistic latency (the live server answers in
// ~100ms before any database work). Loaded = plan status, Time saved and the devices count shown.
test.describe("account tab", () => {
  test.describe.configure({ mode: "serial" });
  const LATENCY_MS = Number(process.env.ACCOUNT_LATENCY_MS ?? 150);

  test("time to a loaded Account tab, and to a period switch", async ({ context, extensionId, serviceWorker }) => {
    test.setTimeout(90_000);
    await context.route("https://metagent-api.metagent.workers.dev/**", async (route) => {
      await new Promise((r) => setTimeout(r, LATENCY_MS));
      await route.fallback();
    });
    const errors = [];
    // In-page: ms until the Account tab is loaded, checked every frame (expect's retries back off)
    const untilLoaded = (popup, clickSelector = null) => popup.evaluate((sel) => new Promise((resolve) => {
      const isLoaded = () => {
        const panel = document.getElementById("metagent-popup-panel-account");
        const hero = panel?.querySelector(".metagent-account-stats-value.is-hero");
        const devices = document.querySelector("#metagent-popup-account-row-devices .metagent-popup-row-value");
        return !!panel?.querySelector(".metagent-popup-status.is-ok") && !!hero && hero.textContent !== "…" && /browser/.test(devices?.textContent || "");
      };
      const t0 = sel ? performance.now() : 0;
      if (sel) /** @type {HTMLElement} */ (document.querySelector(sel)).click();
      const tick = () => (isLoaded() ? resolve(Math.round(performance.now() - t0)) : requestAnimationFrame(tick));
      tick();
    }), clickSelector);
    const openOnAccount = async () => {
      const p = await context.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.setViewportSize({ width: 420, height: 600 });
      await serviceWorker.evaluate(() => chrome.storage.session.set({ metagent_popup_tab: { tab: "account" } }));
      await p.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: "commit" });
      return p;
    };

    // 0. A new install: the popup opened straight on Account signs up, then loads (from navigation start)
    const first = await openOnAccount();
    const firstInstallMs = await untilLoaded(first);
    await first.close();
    await new Promise((r) => setTimeout(r, 1000));
    const calls0 = context.accountApi.calls.length;

    // 1. A new popup (opens on Portfolio), then the Account tab is clicked
    const tClick = Date.now();
    const popup = await openPopup(context, extensionId);
    const clickMs = await untilLoaded(popup, "#metagent-popup-tab-account");

    // 2. The tab shown again in the same popup (Portfolio, then Account)
    await popup.locator("#metagent-popup-tab-portfolio").click();
    const againMs = await untilLoaded(popup, "#metagent-popup-tab-account");

    // 3. A period switch: from the click until Time saved is written again
    const switchMs = await popup.evaluate(() => new Promise((resolve) => {
      const hero = document.querySelector("#metagent-popup-panel-account .metagent-account-stats-value.is-hero");
      const t0 = performance.now();
      new MutationObserver((_, obs) => { obs.disconnect(); resolve(Math.round(performance.now() - t0)); })
        .observe(hero, { childList: true, characterData: true, subtree: true });
      /** @type {HTMLElement} */ (document.querySelector(".metagent-account-stats-period[data-period='30d']")).click();
    }));
    await popup.close();
    await new Promise((r) => setTimeout(r, 200));

    // 4. A popup opened straight on Account (as the page's links do): from navigation start
    const direct = await openOnAccount();
    const directMs = await untilLoaded(direct);
    await direct.close();

    // 5. The same after more than 30 s (kept server answers have expired): shown values, then fresh ones
    await new Promise((r) => setTimeout(r, 31_000));
    const callsStale = context.accountApi.calls.length;
    const stale = await openOnAccount();
    const staleMs = await untilLoaded(stale);
    // Fresh: every server read of this popup has answered
    await expect.poll(() => context.accountApi.calls.length - callsStale, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
    await stale.waitForTimeout(LATENCY_MS * 3);
    const staleCalls = context.accountApi.calls.slice(callsStale).map((c) => c.path);
    await stale.close();
    const calls = context.accountApi.calls.slice(calls0).map((c) => `${c.method} ${c.path} @${c.at - tClick}`);
    record("accountTab", { latencyMs: LATENCY_MS, firstInstallMs, clickMs, againMs, switchMs, directOpenMs: directMs, after30sOpenMs: staleMs, after30sServerCalls: staleCalls, serverCalls: calls.length, calls });
    expect(errors).toEqual([]);
  });
});

// The wallet view (LP history) with every API answer delayed like a cold Meteora answer (~0.5 s
// measured live, 11 Dec 2026): ms from navigation to the Open tab's cards, and from a click on
// Closed to its cards, measured in the page every frame.
test.describe("wallet history", () => {
  test.describe.configure({ mode: "serial" });
  const DELAY_MS = Number(process.env.WALLET_DELAY_MS ?? 500);
  const W = wallet({ seed: "perf-wallet", closed: 40 });

  test("time to the Open tab's cards, then to the Closed tab's cards", async ({ context, page }) => {
    const apis = await mockApis(context, [], { wallets: [W], delayMs: DELAY_MS });
    await page.goto(`https://pump.fun/profile/${W.address}`);
    const openMs = await page.evaluate(() => new Promise((resolve) => {
      const tick = () => {
        const root = document.querySelector("metagent-host")?.shadowRoot;
        const cards = root?.querySelectorAll(".metagent-wallet-card").length || 0;
        if (cards > 0) resolve(Math.round(performance.now()));
        else requestAnimationFrame(tick);
      };
      tick();
    }));
    await expect(inShadow(page, ".metagent-wallet-card")).toHaveCount(2);
    // A user reads the open positions for a moment before switching tabs
    await page.waitForTimeout(2500);
    const before = apis.calls.length;
    const closedMs = await page.evaluate(() => new Promise((resolve) => {
      const root = document.querySelector("metagent-host").shadowRoot;
      const t0 = performance.now();
      root.querySelector(".metagent-wallet-seg-btn[data-status='closed']").click();
      const tick = () => {
        const list = root.querySelector(".metagent-wallet-list[data-status='closed']");
        const cards = list?.querySelectorAll(".metagent-wallet-card").length || 0;
        if (cards === 5) resolve(Math.round(performance.now() - t0));
        else requestAnimationFrame(tick);
      };
      tick();
    }));
    record("walletHistory", { delayMs: DELAY_MS, openFromNavMs: openMs, closedAfterClickMs: closedMs, requestsAfterClosedClick: apis.calls.length - before });
    expect(page.metagentErrors).toEqual([]);
  });
});
