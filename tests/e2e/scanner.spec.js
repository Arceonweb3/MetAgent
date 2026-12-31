// @ts-check
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, mockApis, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet, openPopup } from "./fixtures.js";

const BASIC = token({
  seed: "basic", symbol: "BASIC",
  pools: [
    { type: "DLMM", quote: "SOL", tvl: 90_000, volume: 900_000, binStep: 80, baseFee: 0.25 },
    { type: "DAMM v2", quote: "SOL", tvl: 40_000, volume: 300_000, baseFee: 1 },
    { type: "DLMM", quote: "USDC", tvl: 20_000, volume: 100_000, binStep: 20, baseFee: 0.1 },
    { type: "DAMM v1", quote: "SOL", tvl: 999_999, volume: 9_999_999, onDex: true },
  ],
});
const OTHER = token({ seed: "other", symbol: "OTHER", pools: [{ type: "DLMM", quote: "SOL", binStep: 100, baseFee: 1 }] });
const NO_POOLS = token({ seed: "nopools", symbol: "NOPE", pools: [] });
const UNKNOWN_FEE = token({ seed: "unknownfee", symbol: "UNK", pools: [{ type: "DLMM", quote: "SOL", baseFee: null, binStep: null, fee24h: null }] });
const DANGER = token({ seed: "danger", symbol: "RUG", freezeAuthority: "Fr33zeAuthority1111111111111111111111111111", pools: [{ type: "DLMM", quote: "SOL" }] });
const BLACKLISTED_POOL = token({
  seed: "blacklisted-pool", symbol: "BLP",
  pools: [
    { type: "DLMM", quote: "SOL", tvl: 50_000, volume: 200_000, binStep: 80, baseFee: 0.25 },
    { type: "DAMM v2", quote: "SOL", tvl: 0, volume: 0, baseFee: 1, isBlacklisted: true },
  ],
});
const PRO_MIX = token({
  seed: "pro-mix", symbol: "PROMIX",
  pools: [
    { type: "DLMM Pro", quote: "SOL", tvl: 120_000, volume: 600_000, binStep: 10, baseFee: 0.25 },
    { type: "DLMM", quote: "SOL", tvl: 40_000, volume: 100_000, binStep: 80, baseFee: 0.8 },
  ],
});
const ALL = [BASIC, OTHER, NO_POOLS, UNKNOWN_FEE, DANGER, BLACKLISTED_POOL, PRO_MIX];

async function checkAxeAndShots(page, testInfo, tag, width) {
  const axe = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
  const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
  expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const scheme of /** @type {const} */ (["light", "dark"])) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(150);
    await page.screenshot({ path: testInfo.outputPath(`${tag}-${width}-${scheme}.png`) });
  }
}

test.describe("scanner widget", () => {
  test("site detection, BSC idle fold, strict CSP & watchlist background blink", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: OTHER.mint, symbol: "OTHER", name: "", poolType: "all", tabId: 999, addedAt: 0 }] });
    await page.goto(`https://axiom.trade/token/${BASIC.mint}?chain=sol&chains=sol,robinhood,eth&pulseChains=sol&discoverChains=sol`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText("BASIC");

    await serviceWorker.evaluate(() => self.MetAgent.bg.checkWatchlist());
    await expect(page).toHaveTitle("(1) Pool Found!", { timeout: 5000 });
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_pending_notifs"])).metagent_pending_notifs).toEqual([]);

    for (const url of [
      `https://birdeye.so/token/${BASIC.mint}?chain=solana`,
      `https://gmgn.ai/sol/token/${BASIC.mint}`,
      `https://pump.fun/coin/${BASIC.mint}`,
      `https://jup.ag/swap/SOL-${BASIC.mint}`,
    ]) {
      await page.goto(url);
      await expect(inShadow(page, ".metagent-pool-card"), url).toHaveCount(3, { timeout: 15000 });
    }

    await page.goto("https://dexscreener.com/bsc/0x1234567890abcdef1234567890abcdef12345678");
    await expect(inShadow(page, "#metagent-widget")).toBeAttached({ timeout: 15000 });
    await expect(inShadow(page, "#metagent-status")).toHaveText("Idle");
    await expect(inShadow(page, "#metagent-body")).toBeHidden();
    await expect(inShadow(page, ".metagent-empty-title")).toHaveText("BSC Token Detected");

    const csp = "default-src 'none'; img-src 'none'; style-src 'none'; script-src 'none'";
    await context.route(/^https:\/\/dexscreener\.com\//, (r) => r.request().resourceType() !== "document"
      ? r.fulfill({ status: 204, body: "" })
      : r.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": csp }, body: "<!doctype html><title>csp</title><h1>strict</h1>" }));
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    expect(await inShadow(page, "#metagent-widget img.metagent-logo").evaluate((img) => ({
      src: img.getAttribute("src"), loaded: img.complete && img.naturalWidth === 96,
    }))).toMatchObject({ src: expect.stringMatching(/\/assets\/icons\/logos\/default\.png$/), loaded: true });
    expect(await inShadow(page, "#metagent-widget").evaluate((el) => getComputedStyle(el).position)).toBe("fixed");
    expect(page.metagentErrors).toEqual([]);
  });

  test("shadow DOM pools, rug drawer DOM stability, Alt+C/Alt+1, SPA filter reset & host recovery", async ({ context, page, serviceWorker }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await mockApis(context, ALL);
    await context.route(/^https:\/\/app\.meteora\.ag\//, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Meteora</title>" }));
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    expect((await inShadow(page, ".metagent-type-badge").allTextContents()).sort()).toEqual(["DAMM v2", "DLMM", "DLMM"]);
    await expect(inShadow(page, ".metagent-pool-card").first()).toHaveClass(/metagent-pool-top/);
    expect(await page.evaluate(() => [...document.querySelectorAll("[id^='metagent'], [class*='metagent']")].length)).toBe(0);
    expect(await page.evaluate(() => document.querySelectorAll("metagent-host").length)).toBe(1);

    // Tag cards and open/close rug drawer: DOM nodes preserved.
    await page.evaluate(() => document.querySelector("metagent-host").shadowRoot.querySelectorAll(".metagent-pool-card").forEach((c, i) => { c.__marker = i + 1; }));
    await inShadow(page, "#metagent-rug-pill").click();
    await expect(inShadow(page, "#metagent-rug-drawer")).toBeVisible();
    expect(await page.evaluate(() => [...document.querySelector("metagent-host").shadowRoot.querySelectorAll(".metagent-pool-card")].map((c) => c.__marker ?? null))).toEqual([1, 2, 3]);
    await inShadow(page, "#metagent-rug-pill").click();
    await expect(inShadow(page, "#metagent-rug-drawer")).toHaveCount(0);
    expect(await page.evaluate(() => [...document.querySelector("metagent-host").shadowRoot.querySelectorAll(".metagent-pool-card")].map((c) => c.__marker ?? null))).toEqual([1, 2, 3]);

    // Alt+C copies pool & Alt+1 opens Meteora.
    const topPool = BASIC.pools[0];
    await page.keyboard.press("Alt+C");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(topPool.address);
    const [opened] = await Promise.all([context.waitForEvent("page"), page.keyboard.press("Alt+1")]);
    expect(new URL(opened.url())).toMatchObject({ origin: "https://app.meteora.ag", pathname: `/dlmm/${topPool.address}` });
    await opened.close();

    // Removing host recovers widget + cards + open modal; filter + SPA switch resets filter & unfolds collapsed widget.
    await page.keyboard.press("Alt+F");
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeVisible();
    await page.evaluate(() => document.querySelector("metagent-host").remove());
    await expect.poll(() => page.evaluate(() => document.querySelectorAll("metagent-host").length), { timeout: 2000 }).toBe(1);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeVisible();
    await inShadow(page, "#metagent-facc-head-poolType").click();
    await inShadow(page, "[data-group='poolType'] [data-val='damm']").first().click();
    await inShadow(page, "#metagent-btn-fapply").first().click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, "#metagent-filter-dot")).toBeVisible();
    await page.keyboard.press("Alt+M");
    await expect(inShadow(page, "#metagent-body")).toBeHidden();

    await page.evaluate((m) => window.go(`/solana/${m}`), OTHER.mint);
    await expect(inShadow(page, "#metagent-body")).toBeVisible();
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText("OTHER");
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-type-badge")).toHaveText("DLMM");
    expect((await storageGet(serviceWorker, ["metagent_widget_collapsed"])).metagent_widget_collapsed).toBe(false);
    expect(page.metagentErrors).toEqual([]);
  });

  test("unknown fee/bin dashes, no-pools & single-missing-type notify bar, rug gate & BLACKLISTED badge", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);

    await page.goto(`https://dexscreener.com/solana/${UNKNOWN_FEE.mint}`);
    await waitForWidget(page);
    const tiles = await inShadow(page, ".metagent-pool-card").first().locator(".metagent-tile").evaluateAll((els) =>
      Object.fromEntries(els.map((e) => [e.querySelector(".metagent-tile-lbl").textContent.trim(), e.querySelector(".metagent-tile-val").textContent.trim()])));
    expect([tiles["BASE FEE"], tiles["BIN STEP"]]).toEqual(["—", "—"]);

    await page.goto(`https://dexscreener.com/solana/${NO_POOLS.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible();
    await expect(inShadow(page, ".metagent-pool-row-name")).toHaveText(["DLMM", "DLMM Pro", "DAMM v2"]);
    expect(await inShadow(page, ".metagent-create-pool-btn").evaluateAll((a) => a.map((x) => x.href)))
      .toEqual(["/dlmm/standard", "", "/dammv2/standard"].map((p) => `https://app.meteora.ag/create${p}?metagent_mint=${NO_POOLS.mint}`));

    // One alert per token: a second bell moves it, the same bell removes it
    const bell = (type) => inShadow(page, `.metagent-empty-card .metagent-notify-btn[data-type="${type}"]`);
    const expectAlert = async (type) => {
      for (const t of ["dlmm", "dlmmPro", "damm", "all"]) await expect(bell(t)).toHaveAttribute("aria-pressed", String(t === type));
      await expect.poll(async () => ((await storageGet(serviceWorker, ["metagent_pending_notifs"])).metagent_pending_notifs || []).map((n) => n.poolType)).toEqual(type ? [type] : []);
    };
    await expectAlert(null);
    for (const type of ["dlmmPro", "damm", "all"]) { await bell(type).click(); await expectAlert(type); }
    await expect(bell("all")).toHaveText("Watching for any pool");
    await bell("all").focus();
    await page.keyboard.press("Enter");
    await expectAlert(null);
    await expect(bell("all")).toBeFocused();

    await page.goto(`https://dexscreener.com/solana/${OTHER.mint}`);
    await waitForWidget(page);
    const btn = inShadow(page, ".metagent-missing-pool-bar .metagent-notify-btn");
    await expect(btn).toHaveAttribute("data-type", "damm");
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: OTHER.mint, symbol: "OTHER", name: "OTHER", poolType: "all", addedAt: Date.now() }] });
    await expect(btn).toContainText("Scheduled (Any)");
    await expect(btn).toHaveAttribute("data-type", "all");
    await btn.click();
    await expect(btn).toContainText("Notify me (DAMM v2)");
    await expect(btn).toHaveAttribute("data-type", "damm");
    await btn.click();
    await expect(btn).toContainText("Scheduled (DAMM v2)");
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_pending_notifs"])).metagent_pending_notifs?.[0]?.poolType).toBe("damm");

    await page.goto(`https://dexscreener.com/solana/${DANGER.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-rug-gate")).toBeVisible();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(0);
    const popups = []; context.on("page", (p) => popups.push(p));
    await page.keyboard.press("Alt+1");
    await page.waitForTimeout(300);
    expect(popups).toHaveLength(0);
    await inShadow(page, "#metagent-rug-bypass").click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);

    await page.goto(`https://dexscreener.com/solana/${BLACKLISTED_POOL.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-rug-gate")).toHaveCount(0);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
    await expect(inShadow(page, ".metagent-blacklisted-badge")).toHaveText("BLACKLISTED");
    expect(page.metagentErrors).toEqual([]);
  });

  test("DLMM Pro pool card badge, TICK SPACING tile, dlmm-pro URL & poolType filter", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${PRO_MIX.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
    const proCard = inShadow(page, ".metagent-pool-card").filter({ hasText: "DLMM Pro" });
    await expect(proCard).toHaveCount(1);
    await expect(proCard.locator(".metagent-badge-dlmm-pro")).toHaveText("DLMM Pro");
    await expect(proCard.locator("a.metagent-quick-trade")).toHaveAttribute("href", `https://app.meteora.ag/dlmm-pro/${PRO_MIX.pools[0].address}`);
    const tiles = await proCard.locator(".metagent-tile").evaluateAll((els) =>
      Object.fromEntries(els.map((e) => [e.querySelector(".metagent-tile-lbl").textContent.trim(), e.querySelector(".metagent-tile-val").textContent.trim()])));
    expect(tiles["TICK SPACING"]).toBe("10");
    expect(tiles["BASE FEE"]).toBe("0.25%");

    await page.keyboard.press("Alt+F");
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeVisible();
    await inShadow(page, "#metagent-facc-head-poolType").click();
    await inShadow(page, "[data-group='poolType'] [data-val='dlmmPro']").first().click();
    await inShadow(page, "#metagent-btn-fapply").first().click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-type-badge")).toHaveText("DLMM Pro");
    expect(page.metagentErrors).toEqual([]);
  });

  test("API errors + Retry recovery, RPC Unchecked, 429 backoff & focus poll speed", async ({ context, page }) => {
    const opts = { fail: { dexscreener: 500, meteora: 500, rpc: true } };
    await mockApis(context, ALL, opts);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, "#metagent-retry")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-empty-sub")).toContainText("may still have pools");
    await expect.poll(async () => { const [v, w] = await computedVsExpected(inShadow(page, ".metagent-empty-title-error"), "color", "var(--metagent-danger, #F43F5E)"); return v === w || v; }, { timeout: 1500 }).toBe(true);
    await expect(inShadow(page, ".metagent-create-pool-btn, .metagent-notify-btn")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-status")).toHaveText("Error");
    await expect(inShadow(page, "#metagent-status")).toHaveAttribute("title", "Pool sources unavailable");
    opts.fail = null;
    await inShadow(page, "#metagent-retry").click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3, { timeout: 20000 });
    await expect(inShadow(page, "#metagent-status")).toHaveText("Active");

    // Partial 503 with 0 pools shows Retry, then live-polls into no-pools.
    opts.fail = { meteora: 503 };
    await page.goto(`https://dexscreener.com/solana/${NO_POOLS.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, "#metagent-retry")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-create-pool-btn")).toHaveCount(0);
    opts.fail = null;
    await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-create-pool-btn")).toHaveCount(3);

    // RPC down -> rug pill Unchecked & timed out note.
    opts.fail = { rpc: true };
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    const pill = inShadow(page, "#metagent-rug-pill");
    await expect(pill).toHaveText("Unchecked");
    await pill.click();
    await expect(inShadow(page, ".metagent-rug-drawer")).toContainText("TRANSFER TAX");
    await expect(inShadow(page, ".metagent-rug-note-info")).toContainText("timed out");

    // 429 throttle (uses BASIC, triggers 30s DexScreener cooldown in SW)
    const apis = await mockApis(context, ALL, { fail: { dexscreener: 429, retryAfter: 30 } });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await page.waitForTimeout(8000);
    expect(apis.calls.filter((c) => c.api === "dexscreener").length).toBeLessThanOrEqual(2);
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible();
  });

  test("unfocused window polls 4x slower and speeds up on focus", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible();
    // Counts the page's refresh requests: the background answers some of them from its short caches
    await serviceWorker.evaluate((type) => {
      globalThis.pollCount = 0;
      chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === type) globalThis.pollCount++; });
    }, "METAGENT_FETCH_POOLS");
    const polls = () => serviceWorker.evaluate(() => globalThis.pollCount);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    expect(await page.evaluate(() => document.hasFocus())).toBe(false);
    await page.waitForTimeout(2000);
    let before = (await polls());
    await page.waitForTimeout(6500);
    const unfocused = (await polls()) - before;
    await page.bringToFront();
    before = (await polls());
    await page.waitForTimeout(6500);
    const focused = (await polls()) - before;
    test.info().annotations.push({ type: "refreshes per 6.5s", description: `unfocused ${unfocused}, focused ${focused}` });
    expect(unfocused).toBeLessThanOrEqual(2);
    expect(focused).toBeGreaterThanOrEqual(4);
  });

  test("collapse persistence across tabs & window corner picker + keyboard arrows", async ({ context, page, serviceWorker, extensionId }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+M");
    await expect(inShadow(page, "#metagent-body")).toBeHidden();
    expect((await storageGet(serviceWorker, ["metagent_widget_collapsed"])).metagent_widget_collapsed).toBe(true);

    const second = await context.newPage();
    await second.goto(`https://dexscreener.com/solana/${OTHER.mint}`);
    await expect(second.locator("metagent-host #metagent-body")).toBeHidden();
    await storageSet(serviceWorker, { metagent_widget_collapsed: false });
    await expect(inShadow(page, "#metagent-body")).toBeVisible();
    await expect(second.locator("metagent-host #metagent-body")).toBeVisible();
    await second.close();

    const widget = inShadow(page, "#metagent-widget");
    const view = await page.evaluate(() => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight }));
    const edges = async () => {
      const b = await widget.boundingBox();
      return { top: Math.round(b.y), left: Math.round(b.x), right: Math.round(view.w - b.x - b.width), bottom: Math.round(view.h - b.y - b.height), height: Math.round(b.height) };
    };
    const pop = await openPopup(context, extensionId, { tab: "settings", section: "position" });
    const collapse = async (folded) => {
      await page.keyboard.press("Alt+M");
      if (folded) await expect(widget).toHaveClass(/metagent-is-collapsed/);
      else await expect(widget).not.toHaveClass(/metagent-is-collapsed/);
    };

    expect(await edges()).toMatchObject({ bottom: 0, right: 0 });
    await collapse(true); expect(await edges()).toMatchObject({ bottom: 0, right: 0, height: 34 }); await collapse(false);

    await pop.locator("#metagent-sw-corner-top-left").click();
    await expect(pop.locator("#metagent-sw-corner-top-left")).toHaveAttribute("aria-checked", "true");
    await page.bringToFront();
    expect((await storageGet(serviceWorker, ["metagent_widget_corner"])).metagent_widget_corner).toBe("top-left");
    await expect.poll(edges).toMatchObject({ top: 0, left: 0 });
    await collapse(true); expect(await edges()).toMatchObject({ top: 0, left: 0, height: 34 }); await collapse(false);

    await pop.bringToFront();
    await pop.locator("#metagent-sw-corner-top-left").focus();
    await pop.keyboard.press("ArrowRight"); await expect(pop.locator("#metagent-sw-corner-top-right")).toBeFocused();
    await pop.keyboard.press("ArrowDown"); await expect(pop.locator("#metagent-sw-corner-bottom-right")).toHaveAttribute("aria-checked", "true");
    await pop.keyboard.press("ArrowLeft"); await expect(pop.locator("#metagent-sw-corner-bottom-left")).toHaveAttribute("aria-checked", "true");
    await page.bringToFront();
    await expect.poll(edges).toMatchObject({ bottom: 0, left: 0 });

    await storageSet(serviceWorker, { metagent_widget_corner: "top-right" });
    await expect.poll(edges).toMatchObject({ top: 0, right: 0 });
    await page.reload(); await waitForWidget(page);
    expect(await edges()).toMatchObject({ top: 0, right: 0 });
    await storageSet(serviceWorker, { metagent_widget_corner: "<b>x</b>" });
    await expect.poll(edges).toMatchObject({ bottom: 0, right: 0 });
  });
});

test.describe("token data signals & credit", () => {
  const info = {
    holders: { count: 985, distribution_percentage: { top_10: "72.6599" } },
    mint_authority: "no", freeze_authority: "no", developer_holding_percentage: "1.2",
  };
  const checkAll = async (context, page, testInfo, width) => {
    await mockApis(context, ALL, { tokenInfo: info, tokenScore: { gtScore: 36.4, honeypot: null } });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);

    await expect(inShadow(page, ".metagent-market-ref strong")).toHaveText("$4.20M");

    // Holder signals + source links + Tab focus ring + axe + screenshots
    const pill = inShadow(page, "#metagent-rug-pill");
    await expect(pill).toHaveText("Warn (1)");
    await pill.click();
    const drawer = inShadow(page, "#metagent-rug-drawer");
    await expect(drawer).toBeVisible();
    const tile = (label) => drawer.locator(".metagent-tile", { hasText: label }).locator(".metagent-tile-val");
    await expect(tile("HOLDERS")).toHaveText("985 ✓");
    await expect(tile("TOP 10")).toHaveText("72.7% !");
    await expect(tile("DEV HOLDS")).toHaveText("1.2%");
    await expect(tile("GT SCORE")).toHaveText("36/100");
    await expect(drawer.locator(".metagent-rug-note-caution")).toContainText("The 10 largest holders own 72.7%");
    const label = drawer.locator(".metagent-rug-source");
    await expect(label).toHaveText("Holders, top 10, dev: Jupiter · GT Score: Powered by CoinGecko API");
    await expect(label.locator("a").first()).toHaveAttribute("href", "https://jup.ag/");
    const creditLink = label.locator("a").last();
    await expect(creditLink).toHaveAttribute("href", "https://www.coingecko.com/en/api/");
    await expect(creditLink).toHaveAttribute("rel", /noopener/);
    await pill.focus();
    for (let i = 0; i < 10 && !(await creditLink.evaluate((el) => el.matches(":focus"))); i++) await page.keyboard.press("Tab");
    expect(await creditLink.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    expect(await creditLink.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
    await checkAxeAndShots(page, testInfo, "rug-drawer-token-data", width);
    expect(page.metagentErrors).toEqual([]);
  };

  test("holder signals & source links", async ({ context, page }, testInfo) => {
    await checkAll(context, page, testInfo, 1280);
  });

  for (const [tag, width] of /** @type {const} */ ([["", 1280], ["@mobile ", 375]])) {
    test(`${tag}no-pools card fits, is accessible and shows focus`, async ({ context, page }, testInfo) => {
      await mockApis(context, ALL);
      await page.goto(`https://dexscreener.com/solana/${NO_POOLS.mint}`);
      await waitForWidget(page);
      await inShadow(page, '.metagent-pool-row-bell[data-type="dlmmPro"]').click();
      await expect(inShadow(page, '.metagent-pool-row-bell[data-type="dlmmPro"]')).toHaveAttribute("aria-pressed", "true");
      // Still under the pointer: an alert that was just turned on must not look like an error
      await expect(inShadow(page, '.metagent-pool-row-bell[data-type="dlmmPro"]')).toHaveCSS("color", "rgb(52, 211, 153)");
      await page.keyboard.press("Tab");
      const link = inShadow(page, '.metagent-create-pool-btn[data-type="dlmmPro"]');
      await expect(link).toBeFocused();
      expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
      expect(await inShadow(page, "#metagent-content").evaluate((el) => [el.scrollWidth <= el.clientWidth, el.scrollHeight <= el.clientHeight])).toEqual([true, true]);
      await checkAxeAndShots(page, testInfo, "no-pools", width);
      expect(page.metagentErrors).toEqual([]);
    });
  }

  test("source line absent when the proxy has no data", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await inShadow(page, "#metagent-rug-pill").click();
    await expect(inShadow(page, "#metagent-rug-drawer")).toBeVisible();
    await expect(inShadow(page, ".metagent-rug-source")).toHaveCount(0);
  });

  test("@mobile fits a 375px screen", async ({ context, page }, testInfo) => {
    await checkAll(context, page, testInfo, 375);
  });
});
