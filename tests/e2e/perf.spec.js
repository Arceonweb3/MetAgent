// @ts-check
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, token, wallet, mockApis, inShadow, waitForWidget, openPopup } from "./fixtures.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const results = {};
const record = (k, v) => { results[k] = v; test.info().annotations.push({ type: k, description: JSON.stringify(v) }); };
test.afterAll(() => {
  const file = path.resolve(__dirname, "../../test-results/perf.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  fs.writeFileSync(file, JSON.stringify({ ...prev, ...results, at: new Date().toISOString() }, null, 2));
});

const manyPools = (seed, n) => token({
  seed, symbol: seed.toUpperCase().slice(0, 10),
  pools: Array.from({ length: n }, (_, i) => ({ type: i % 3 === 0 ? "DAMM v2" : "DLMM", quote: i % 4 === 0 ? "USDC" : "SOL", tvl: 1e6 / (i + 1), volume: 5e6 / (i + 1), binStep: [20, 50, 80, 100][i % 4], baseFee: [0.1, 0.25, 1, 2][i % 4] })),
});

test.describe("performance", () => {
  test.describe.configure({ mode: "serial" });

  for (const [label, t] of [["5 pools", manyPools("perf5", 5)], ["50 pools", manyPools("perf50", 50)], ["200 pools", manyPools("perf200", 200)]]) {
    test(`time to first pool card, ${label}`, async ({ context, page }) => {
      await context.addInitScript(() => { window.__perf = { longTasks: [] }; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__perf.longTasks.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: true }); });
      const apis = await mockApis(context, [t], { delayMs: 40 }), t0 = Date.now();
      await page.goto(`https://dexscreener.com/solana/${t.mint}`);
      await waitForWidget(page);
      await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible({ timeout: 20000 });
      const tCard = Date.now(), perf0 = await page.evaluate(() => window.__perf), scanReqs = apis.calls.length;
      await page.waitForTimeout(10_000);
      record(`firstCard ${label}`, { firstCardMs: tCard - t0, scanReqs, pollReqs: apis.calls.length - scanReqs, longTasks: perf0.longTasks });
      expect(page.metagentErrors).toEqual([]);
    });
  }

  test("render 200 pools, switch leak check & SW 60 scans", async ({ context, page, serviceWorker }) => {
    const LARGE = manyPools("perf200", 200), SWITCH = Array.from({ length: 30 }, (_, i) => manyPools(`sw${i}`, 8));
    await mockApis(context, [LARGE, ...SWITCH]);
    await page.goto(`https://dexscreener.com/solana/${LARGE.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+F");
    await inShadow(page, "#metagent-facc-head-topN").click();
    const all = inShadow(page, "[data-group='topN'] [data-val='all']");
    if (await all.count()) await all.click();
    await inShadow(page, "#metagent-btn-fapply").click();
    await expect.poll(() => inShadow(page, ".metagent-pool-card").count()).toBeGreaterThan(100);
    const timings = [];
    for (const sort of ["fees", "tvl", "ratio", "volume"]) {
      await page.keyboard.press("Alt+F");
      await inShadow(page, "#metagent-facc-head-sortBy").click();
      await inShadow(page, `[data-group='sortBy'] [data-val='${sort}']`).click();
      timings.push({ sort, ms: await page.evaluate(() => new Promise((r) => { const t0 = performance.now(); document.querySelector("metagent-host").shadowRoot.querySelector("#metagent-btn-fapply").click(); requestAnimationFrame(() => requestAnimationFrame(() => r(Math.round(performance.now() - t0)))); })) });
    }
    record("renderAll200", { cards: await inShadow(page, ".metagent-pool-card").count(), applyToPaintMs: timings });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const metric = async () => { await cdp.send("HeapProfiler.collectGarbage"); const { metrics } = await cdp.send("Performance.getMetrics"); return Object.fromEntries(metrics.map((x) => [x.name, x.value])); };
    await page.evaluate((m) => window.go(`/solana/${m}`), SWITCH[0].mint);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(SWITCH[0].symbol);
    const start = await metric();
    for (let r = 0; r < 3; r++) for (const t of SWITCH) { await page.evaluate((m) => window.go(`/solana/${m}`), t.mint); await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(t.symbol); }
    const end = await metric();
    record("tokenSwitch x90", { start, end });
    expect.soft(end.JSEventListeners - start.JSEventListeners, "event listeners grew over 90 switches").toBeLessThan(200);

    await page.waitForTimeout(1500);
    record("swWarmCache", await serviceWorker.evaluate(() => chrome.storage.session.get(null).then((s) => ({ bytes: JSON.stringify(s).length }))));
  });
});

test.describe("account & wallet performance", () => {
  test.describe.configure({ mode: "serial" });

  test("account tab loads on click, direct open, period switch & after 30s expiry", async ({ context, extensionId, serviceWorker }) => {
    test.setTimeout(90_000);
    const LATENCY_MS = Number(process.env.ACCOUNT_LATENCY_MS ?? 150);
    await context.route("https://metagent-api.metagent.workers.dev/**", async (r) => { await new Promise((x) => setTimeout(x, LATENCY_MS)); await r.fallback(); });
    const errors = [];
    const untilLoaded = (popup, sel = null) => popup.evaluate((s) => new Promise((res) => {
      const ok = () => !!document.getElementById("metagent-popup-panel-account")?.querySelector(".metagent-popup-status.is-ok") && /browser/.test(document.querySelector("#metagent-popup-account-row-devices .metagent-popup-row-value")?.textContent || "");
      const t0 = s ? performance.now() : 0; if (s) /** @type {HTMLElement} */ (document.querySelector(s)).click();
      const tick = () => (ok() ? res(Math.round(performance.now() - t0)) : requestAnimationFrame(tick)); tick();
    }), sel);
    const openAcc = async () => { const p = await context.newPage(); p.on("pageerror", (e) => errors.push(e.message)); await p.setViewportSize({ width: 420, height: 600 }); await serviceWorker.evaluate(() => chrome.storage.session.set({ metagent_popup_tab: { tab: "account" } })); await p.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: "commit" }); return p; };

    const tok = "p".repeat(43), segs = ["ABCD", "EFGH", "JKMN", "PQRS", "TVWX", "YZ01"], key = ["MA", ...segs].join("-");
    context.accountApi.accounts.set("acc_perf", { id: "acc_perf", key: segs.join(""), plan: "free" });
    context.accountApi.devices.set("dev_perf", { id: "dev_perf", accountId: "acc_perf", installId: "perf-install", label: "Chrome · macOS", token: tok, firstSeen: Date.now(), lastSeen: Date.now(), country: "US", removed: false });
    await serviceWorker.evaluate((acc) => chrome.storage.local.set({ metagent_account: acc }), { accountId: "acc_perf", deviceId: "dev_perf", deviceToken: tok, accountKey: key, origin: "signup" });

    const p0 = await openAcc(), firstInstallMs = await untilLoaded(p0); await p0.close();
    const pop = await openPopup(context, extensionId), clickMs = await untilLoaded(pop, "#metagent-popup-tab-account");
    const switchMs = await pop.evaluate(() => new Promise((res) => {
      const h = document.querySelector("#metagent-popup-panel-account .metagent-account-stats-value.is-hero"), t0 = performance.now();
      new MutationObserver((_, o) => { o.disconnect(); res(Math.round(performance.now() - t0)); }).observe(h, { childList: true, characterData: true, subtree: true });
      /** @type {HTMLElement} */ (document.querySelector(".metagent-account-stats-period[data-period='30d']")).click();
    }));
    await pop.close();
    await new Promise((r) => setTimeout(r, 31_000));
    const cBefore = context.accountApi.calls.length, stale = await openAcc(), staleMs = await untilLoaded(stale);
    await expect.poll(() => context.accountApi.calls.length - cBefore, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
    await stale.close();
    record("accountTab", { firstInstallMs, clickMs, switchMs, staleMs });
    expect(errors).toEqual([]);
  });

  test("wallet open & closed tabs under simulated cold Meteora delay", async ({ context, page }) => {
    const W = wallet({ seed: "perf-wallet", closed: 40 });
    await mockApis(context, [], { wallets: [W], delayMs: Number(process.env.WALLET_DELAY_MS ?? 500) });
    await page.goto(`https://pump.fun/profile/${W.address}`);
    const openMs = await page.evaluate(() => new Promise((res) => { const tick = () => (document.querySelector("metagent-host")?.shadowRoot?.querySelectorAll(".metagent-wallet-card").length ? res(Math.round(performance.now())) : requestAnimationFrame(tick)); tick(); }));
    await expect(inShadow(page, ".metagent-wallet-card")).toHaveCount(2);
    const closedMs = await page.evaluate(() => new Promise((res) => {
      const r = document.querySelector("metagent-host").shadowRoot, t0 = performance.now();
      /** @type {HTMLElement} */ (r.querySelector(".metagent-wallet-seg-btn[data-status='closed']")).click();
      const tick = () => ((r.querySelector(".metagent-wallet-list[data-status='closed']")?.querySelectorAll(".metagent-wallet-card").length || 0) === 5 ? res(Math.round(performance.now() - t0)) : requestAnimationFrame(tick)); tick();
    }));
    record("walletHistory", { openMs, closedMs });
    expect(page.metagentErrors).toEqual([]);
  });
});
