// @ts-check
// The scanner widget on a trading site: mount, scan, filters, token switch, collapse, errors
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, mockApis, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet, openPopup } from "./fixtures.js";

const BASIC = token({
  seed: "basic",
  symbol: "BASIC",
  pools: [
    { type: "DLMM", quote: "SOL", tvl: 90_000, volume: 900_000, binStep: 80, baseFee: 0.25 },
    { type: "DAMM v2", quote: "SOL", tvl: 40_000, volume: 300_000, baseFee: 1 },
    { type: "DLMM", quote: "USDC", tvl: 20_000, volume: 100_000, binStep: 20, baseFee: 0.1 },
    { type: "DAMM v1", quote: "SOL", tvl: 999_999, volume: 9_999_999, onDex: true }, // must never show
  ],
});
const OTHER = token({ seed: "other", symbol: "OTHER", pools: [{ type: "DLMM", quote: "SOL", binStep: 100, baseFee: 1 }] });
const NO_POOLS = token({ seed: "nopools", symbol: "NOPE", pools: [] });
const UNKNOWN_FEE = token({ seed: "unknownfee", symbol: "UNK", pools: [{ type: "DLMM", quote: "SOL", baseFee: null, binStep: null, fee24h: null }] });
const DANGER = token({ seed: "danger", symbol: "RUG", freezeAuthority: "Fr33zeAuthority1111111111111111111111111111", pools: [{ type: "DLMM", quote: "SOL" }] });
const BLACKLISTED_POOL = token({
  seed: "blacklisted-pool",
  symbol: "BLP",
  pools: [
    { type: "DLMM", quote: "SOL", tvl: 50_000, volume: 200_000, binStep: 80, baseFee: 0.25 },
    { type: "DAMM v2", quote: "SOL", tvl: 0, volume: 0, baseFee: 1, isBlacklisted: true },
  ],
});
const ALL = [BASIC, OTHER, NO_POOLS, UNKNOWN_FEE, DANGER, BLACKLISTED_POOL];

test.describe("token page detection", () => {
  test("an Axiom /token/ page opens the widget with the token's pools (regression)", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://axiom.trade/token/${BASIC.mint}?chain=sol&chains=sol,robinhood,eth&pulseChains=sol&trackerChains=sol,robinhood,bnb,base,eth,hype,arc,ink&discoverChains=sol`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText("BASIC");
    expect(page.metagentErrors).toEqual([]);
  });
});

test.describe("watchlist alert", () => {
  test("with Telegram off, the alert blinks an open tab when the tab that set it is gone", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);
    // OTHER is watched from a tab that no longer exists (id 999); the user is now on BASIC
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: OTHER.mint, symbol: "OTHER", name: "", poolType: "all", tabId: 999, addedAt: 0 }] });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);

    await serviceWorker.evaluate(() => self.MetAgent.bg.checkWatchlist());
    // The real tab answered { shown: true } (only then does the entry leave) and blinks its title
    await expect(page).toHaveTitle("(1) Pool Found!", { timeout: 5000 });
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_pending_notifs"])).metagent_pending_notifs).toEqual([]);
    expect(page.metagentErrors).toEqual([]);
  });
});

test.describe("scanner widget", () => {
  test("mounts in a shadow root and lists DLMM + DAMM v2 pools, never DAMM v1", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    const badges = await inShadow(page, ".metagent-type-badge").allTextContents();
    expect(badges.sort()).toEqual(["DAMM v2", "DLMM", "DLMM"]);
    // Sorted by volume: the top card is the 900k DLMM pool
    await expect(inShadow(page, ".metagent-pool-card").first()).toHaveClass(/metagent-pool-top/);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText("BASIC");
    // Nothing but the shadow host was added to the page
    const lightDomExtras = await page.evaluate(() =>
      [...document.querySelectorAll("[id^='metagent'], [class*='metagent']")].length);
    expect(lightDomExtras).toBe(0);
    expect(await page.evaluate(() => document.querySelectorAll("metagent-host").length)).toBe(1);
    expect(page.metagentErrors).toEqual([]);
  });

  test("unknown fee tier and bin step show a dash, not a guess", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${UNKNOWN_FEE.mint}`);
    await waitForWidget(page);
    const card = inShadow(page, ".metagent-pool-card").first();
    await expect(card).toBeVisible();
    const tiles = await card.locator(".metagent-tile").evaluateAll((els) =>
      Object.fromEntries(els.map((e) => [e.querySelector(".metagent-tile-lbl").textContent.trim(), e.querySelector(".metagent-tile-val").textContent.trim()])));
    expect(tiles["BASE FEE"]).toBe("—");
    expect(tiles["BIN STEP"]).toBe("—");
  });

  test("a token switch inside the SPA rescans and resets filters", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);

    // Apply a filter: DAMM v2 only
    await inShadow(page, "#metagent-btn-filter").click();
    await expect(inShadow(page, "#metagent-modal-overlay")).toBeVisible();
    await inShadow(page, "[data-group='poolType'] [data-val='damm']").first().click();
    await inShadow(page, "#metagent-btn-fapply").first().click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, "#metagent-filter-dot")).toBeVisible();

    await page.evaluate((m) => window.go(`/solana/${m}`), OTHER.mint);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText("OTHER");
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-type-badge")).toHaveText("DLMM");
  });

  test("a token without pools offers the alert card and create links", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${NO_POOLS.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible();
    await expect(inShadow(page, ".metagent-type-pill")).toHaveCount(3);
    const links = await inShadow(page, ".metagent-create-pool-btn").evaluateAll((a) => a.map((x) => x.href));
    expect(links).toHaveLength(2);
    for (const href of links) expect(href).toContain(`metagent_mint=${NO_POOLS.mint}`);
  });

  test("unscheduling a 'Both' watch on a single-missing-type bar resets data-type to the missing type", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${OTHER.mint}`);
    await waitForWidget(page);
    const btn = inShadow(page, ".metagent-missing-pool-bar .metagent-notify-btn");
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute("data-type", "damm");

    // Simulate the token already being watched for "all" (e.g. watched before DLMM launched)
    await storageSet(serviceWorker, {
      metagent_pending_notifs: [{ mint: OTHER.mint, symbol: "OTHER", name: "OTHER", poolType: "all", addedAt: Date.now() }],
    });
    await expect(btn).toContainText("Scheduled (Both)");
    await expect(btn).toHaveAttribute("data-type", "all");

    // Unschedule: button must revert to the missing type ("damm"), not stay stuck on "all"
    await btn.click();
    await expect(btn).toContainText("Notify me (DAMM v2)");
    await expect(btn).toHaveAttribute("data-type", "damm");

    // Re-schedule: stores "damm" instead of "all"
    await btn.click();
    await expect(btn).toContainText("Scheduled (DAMM v2)");
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_pending_notifs"])).metagent_pending_notifs?.[0]?.poolType).toBe("damm");
    expect(page.metagentErrors).toEqual([]);
  });

  test("the rug gate hides pools of a token with an active freeze authority", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${DANGER.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-rug-gate")).toBeVisible();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(0);
    // Alt+1 (open #1 pool) is blocked while gated
    const popups = [];
    context.on("page", (p) => popups.push(p));
    await page.keyboard.press("Alt+1");
    await page.waitForTimeout(300);
    expect(popups).toHaveLength(0);
    await inShadow(page, "#metagent-rug-bypass").click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
  });

  test("a blacklisted pool shows a pool-level BLACKLISTED badge without rug-gating the token", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BLACKLISTED_POOL.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-rug-gate")).toHaveCount(0);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
    await expect(inShadow(page, ".metagent-blacklisted-badge")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-blacklisted-badge")).toHaveText("BLACKLISTED");
    expect(page.metagentErrors).toEqual([]);
  });

  test("opening and closing the rug drawer keeps unchanged pool card DOM nodes intact", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    // Tag the existing pool card DOM nodes with a JS marker
    await page.evaluate(() => {
      const cards = document.querySelector("metagent-host").shadowRoot.querySelectorAll(".metagent-pool-card");
      cards.forEach((c, i) => { c.__marker = i + 1; });
    });
    // Open rug drawer
    await inShadow(page, "#metagent-rug-pill").click();
    await expect(inShadow(page, "#metagent-rug-drawer")).toBeVisible();
    const afterOpen = await page.evaluate(() =>
      [...document.querySelector("metagent-host").shadowRoot.querySelectorAll(".metagent-pool-card")].map((c) => c.__marker ?? null));
    expect(afterOpen).toEqual([1, 2, 3]);
    // Close rug drawer
    await inShadow(page, "#metagent-rug-pill").click();
    await expect(inShadow(page, "#metagent-rug-drawer")).toHaveCount(0);
    const afterClose = await page.evaluate(() =>
      [...document.querySelector("metagent-host").shadowRoot.querySelectorAll(".metagent-pool-card")].map((c) => c.__marker ?? null));
    expect(afterClose).toEqual([1, 2, 3]);
    expect(page.metagentErrors).toEqual([]);
  });

  test("a failing API shows the error view, and Retry recovers", async ({ context, page }) => {
    const opts = { fail: { dexscreener: 500, meteora: 500, rpc: true } };
    await mockApis(context, ALL, opts);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    // All sources failed (a partial, empty result): an error with Retry, never "no pools" with Create links
    await expect(inShadow(page, "#metagent-retry")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-empty-sub")).toContainText("may still have pools");
    // the "Error" title is red, not the white of other empty views
    await expect.poll(async () => { const [v, want] = await computedVsExpected(inShadow(page, ".metagent-empty-title-error"), "color", "var(--metagent-danger, #F43F5E)"); return v === want || v; }, { timeout: 1500 }).toBe(true);
    await expect(inShadow(page, ".metagent-create-pool-btn, .metagent-notify-btn")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-status")).toHaveText("Error");
    await expect(inShadow(page, "#metagent-status")).toHaveAttribute("title", "Pool sources unavailable");

    // The APIs come back: Retry replaces the view with pools
    opts.fail = null;
    await inShadow(page, "#metagent-retry").click();
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3, { timeout: 20000 });
    await expect(inShadow(page, "#metagent-status")).toHaveText("Active");
  });

  test("a token without pools while one source is down shows an error, not 'no pools'", async ({ context, page }) => {
    const opts = { fail: { meteora: 503 } };
    await mockApis(context, ALL, opts);
    await page.goto(`https://dexscreener.com/solana/${NO_POOLS.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, "#metagent-retry")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-create-pool-btn")).toHaveCount(0);
    // Meteora answers again: the live poll (every 3 s without pools) switches to the real no-pools card
    opts.fail = null;
    await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-create-pool-btn")).toHaveCount(2);
  });

  test("with the Solana RPC down the rug pill says Unchecked, never Safe", async ({ context, page }) => {
    await mockApis(context, ALL, { fail: { rpc: true } });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    const pill = inShadow(page, "#metagent-rug-pill");
    await expect(pill).toHaveText("Unchecked");
    await pill.click();
    await expect(inShadow(page, ".metagent-rug-drawer")).toContainText("TRANSFER TAX");
    await expect(inShadow(page, ".metagent-rug-note-info")).toContainText("timed out");
    if (process.env.SHOT) await inShadow(page, ".metagent-token-bar").screenshot({ path: process.env.SHOT });
  });

  test("HTTP 429 pauses the host instead of hammering it", async ({ context, page }) => {
    const apis = await mockApis(context, ALL, { fail: { dexscreener: 429, retryAfter: 30 } });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await page.waitForTimeout(8000); // several poll cycles
    const dexCalls = apis.calls.filter((c) => c.api === "dexscreener").length;
    // First scan: tokens + pairs lookup. After the 429, no more DexScreener requests for 30s.
    expect(dexCalls).toBeLessThanOrEqual(2);
    // Meteora still answers, so pools are still shown
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible();
  });

  test("collapse hotkey folds the widget, persists, and other tabs follow", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, "#metagent-body")).toBeVisible();
    await page.keyboard.press("Alt+M");
    await expect(inShadow(page, "#metagent-body")).toBeHidden();
    expect((await storageGet(serviceWorker, ["metagent_widget_collapsed"])).metagent_widget_collapsed).toBe(true);

    const second = await context.newPage();
    await second.goto(`https://dexscreener.com/solana/${OTHER.mint}`);
    await expect(second.locator("metagent-host #metagent-widget")).toBeVisible();
    await expect(second.locator("metagent-host #metagent-body")).toBeHidden();
    await storageSet(serviceWorker, { metagent_widget_collapsed: false });
    await expect(inShadow(page, "#metagent-body")).toBeVisible();
    await expect(second.locator("metagent-host #metagent-body")).toBeVisible();
  });

  test("window position: each corner places the widget, and collapsing folds toward its edge", async ({ context, page, serviceWorker, extensionId }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    const widget = inShadow(page, "#metagent-widget");
    const view = await page.evaluate(() => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight }));
    const edges = async () => {
      const b = await widget.boundingBox();
      return { top: Math.round(b.y), left: Math.round(b.x), right: Math.round(view.w - b.x - b.width), bottom: Math.round(view.h - b.y - b.height), height: Math.round(b.height) };
    };
    // The corner picker is in the toolbar popup's Settings → Window position
    const pop = await openPopup(context, extensionId, { tab: "settings", section: "position" });
    const pick = async (corner) => {
      await pop.locator(`#metagent-sw-corner-${corner}`).click();
      await expect(pop.locator(`#metagent-sw-corner-${corner}`)).toHaveAttribute("aria-checked", "true");
      await page.bringToFront();
    };
    const collapse = async (folded) => {
      await page.keyboard.press("Alt+M");
      if (folded) await expect(widget).toHaveClass(/metagent-is-collapsed/);
      else await expect(widget).not.toHaveClass(/metagent-is-collapsed/);
    };

    // Default: bottom right, folds down (bottom edge stays)
    expect(await edges()).toMatchObject({ bottom: 0, right: 0 });
    await collapse(true);
    expect(await edges()).toMatchObject({ bottom: 0, right: 0, height: 34 });
    await collapse(false);

    // Top left: folds up (top edge stays)
    await pick("top-left");
    expect((await storageGet(serviceWorker, ["metagent_widget_corner"])).metagent_widget_corner).toBe("top-left");
    await expect.poll(edges).toMatchObject({ top: 0, left: 0 });
    await collapse(true);
    expect(await edges()).toMatchObject({ top: 0, left: 0, height: 34 });
    await collapse(false);
    expect(await edges()).toMatchObject({ top: 0, left: 0 });

    // Arrow keys move across the 2×2 picker like the corners on screen
    await pop.bringToFront();
    await pop.locator("#metagent-sw-corner-top-left").focus();
    await pop.keyboard.press("ArrowRight");
    await expect(pop.locator("#metagent-sw-corner-top-right")).toBeFocused();
    await pop.keyboard.press("ArrowDown");
    await expect(pop.locator("#metagent-sw-corner-bottom-right")).toHaveAttribute("aria-checked", "true");
    await pop.keyboard.press("ArrowLeft");
    await expect(pop.locator("#metagent-sw-corner-bottom-left")).toHaveAttribute("aria-checked", "true");
    await page.bringToFront();
    await expect.poll(edges).toMatchObject({ bottom: 0, left: 0 });

    // Kept after a reload, and another tab follows a change
    await storageSet(serviceWorker, { metagent_widget_corner: "top-right" });
    await expect.poll(edges).toMatchObject({ top: 0, right: 0 });
    await page.reload();
    await waitForWidget(page);
    expect(await edges()).toMatchObject({ top: 0, right: 0 });
    // A broken stored value falls back to the default corner
    await storageSet(serviceWorker, { metagent_widget_corner: "<b>x</b>" });
    await expect.poll(edges).toMatchObject({ bottom: 0, right: 0 });
  });

  test("a widget folded on one token opens again on the next token", async ({ context, page, serviceWorker }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+M");
    await expect(inShadow(page, "#metagent-body")).toBeHidden();

    await page.evaluate((m) => window.go(`/solana/${m}`), OTHER.mint);
    await expect(inShadow(page, "#metagent-body")).toBeVisible();
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText("OTHER");
    expect((await storageGet(serviceWorker, ["metagent_widget_collapsed"])).metagent_widget_collapsed).toBe(false);
  });

  test("a page that removes the widget host gets it back", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    // An SPA re-render that drops unknown nodes from <body>, with the filter window open
    await page.keyboard.press("Alt+F");
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeVisible();
    await page.evaluate(() => document.querySelector("metagent-host").remove());
    // Back within the URL poll (150 ms), widget, cards and the open window included
    await expect.poll(() => page.evaluate(() => document.querySelectorAll("metagent-host").length), { timeout: 2000 }).toBe(1);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeHidden();
    expect(page.metagentErrors).toEqual([]);
  });

  test("non-Solana and non-token pages fold the widget and say why", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto("https://dexscreener.com/bsc/0x1234567890abcdef1234567890abcdef12345678");
    await expect(inShadow(page, "#metagent-widget")).toBeAttached({ timeout: 15000 });
    // The pill only shows a state ("Idle"); the reason is in the (folded) body
    await expect(inShadow(page, "#metagent-status")).toHaveText("Idle");
    await expect(inShadow(page, "#metagent-body")).toBeHidden();
    await expect(inShadow(page, ".metagent-empty-title")).toHaveText("BSC Token Detected");
  });

  test("address extraction works on other supported sites", async ({ context, page }) => {
    await mockApis(context, ALL);
    for (const url of [
      `https://birdeye.so/token/${BASIC.mint}?chain=solana`,
      `https://gmgn.ai/sol/token/${BASIC.mint}`,
      `https://pump.fun/coin/${BASIC.mint}`,
      `https://jup.ag/swap/SOL-${BASIC.mint}`,
    ]) {
      await page.goto(url);
      await expect(inShadow(page, ".metagent-pool-card"), url).toHaveCount(3, { timeout: 15000 });
    }
  });
});

// The logo and stylesheets are extension files (assets/icons/logos/<preset>.png, styles/…), loaded inside the
// shadow root. A page CSP that blocks every image and stylesheet must not block them.
test("logo and styles load on a page whose CSP blocks all images and styles", async ({ context, page, serviceWorker }) => {
  await mockApis(context, ALL);
  const csp = "default-src 'none'; img-src 'none'; style-src 'none'; script-src 'none'";
  await context.route(/^https:\/\/dexscreener\.com\//, (route) => route.request().resourceType() !== "document"
    ? route.fulfill({ status: 204, body: "" })
    : route.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": csp }, body: "<!doctype html><title>csp</title><h1>strict</h1>" }));
  await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
  await waitForWidget(page);
  const logo = () => inShadow(page, "#metagent-widget img.metagent-logo").evaluate((img) => ({ src: img.getAttribute("src"), loaded: img.complete && img.naturalWidth === 96 }));
  expect(await logo()).toMatchObject({ src: expect.stringMatching(/\/assets\/icons\/logos\/default\.png$/), loaded: true });
  expect(await inShadow(page, "#metagent-widget").evaluate((el) => getComputedStyle(el).position)).toBe("fixed");
  await storageSet(serviceWorker, { metagent_theme: "candy" });
  await expect.poll(logo).toMatchObject({ src: expect.stringMatching(/\/assets\/icons\/logos\/candy\.png$/), loaded: true });
});

// Playwright normally treats every page as focused; with that emulation off, the page's real window
// focus decides. A visible tab whose window isn't in use polls 4× slower and catches up on focus.
test("a window not in use polls 4× slower and speeds up again on focus", async ({ context, page }) => {
  const apis = await mockApis(context, ALL);
  await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
  await waitForWidget(page);
  await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible();
  const dexCalls = () => apis.calls.filter((c) => c.api === "dexscreener").length;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
  expect(await page.evaluate(() => document.hasFocus())).toBe(false);
  await page.waitForTimeout(2000); // a fast poll scheduled before the switch may still run
  let before = dexCalls();
  await page.waitForTimeout(6500);
  const unfocused = dexCalls() - before;
  await page.bringToFront(); // focus: the waiting slow poll comes forward
  before = dexCalls();
  await page.waitForTimeout(6500);
  const focused = dexCalls() - before;
  test.info().annotations.push({ type: "DexScreener requests per 6.5s", description: `unfocused ${unfocused}, focused ${focused}` });
  expect(unfocused).toBeLessThanOrEqual(2);
  expect(focused).toBeGreaterThanOrEqual(4);
});

test.describe("CoinGecko holder data in the rug drawer", () => {
  // A token whose top 10 holders own 72.7%: one caution, the CoinGecko row and its Beta label
  const info = {
    holders: { count: 985, distribution_percentage: { top_10: "72.6599" } },
    mint_authority: "no", freeze_authority: "no", is_honeypot: "unknown",
    developer_holding_percentage: "1.2", gt_score: 36.4,
  };
  const checkDrawer = async ({ context, page }, testInfo, width) => {
    await mockApis(context, ALL, { coingecko: true, coingeckoInfo: info });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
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
    await expect(label).toHaveText("Holders, top 10, dev & GT Score: Beta (CoinGecko)");
    const link = label.locator("a");
    await expect(link).toHaveAttribute("href", "https://www.coingecko.com/en/api/");
    await expect(link).toHaveAttribute("rel", /noopener/);
    // Keyboard: Tab from the pill reaches the link, which shows a focus ring
    await pill.focus();
    for (let i = 0; i < 10 && !(await link.evaluate((el) => el.matches(":focus"))); i++) await page.keyboard.press("Tab");
    expect(await link.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");

    const axe = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const scheme of /** @type {const} */ (["light", "dark"])) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(150);
      await page.screenshot({ path: testInfo.outputPath(`rug-drawer-coingecko-${width}-${scheme}.png`) });
    }
    expect(page.metagentErrors).toEqual([]);
  };

  test("shows CoinGecko's holder signals with a Beta label", async ({ context, page }, testInfo) => {
    await checkDrawer({ context, page }, testInfo, 1280);
  });

  test("@mobile fits a 375px screen", async ({ context, page }, testInfo) => {
    await checkDrawer({ context, page }, testInfo, 375);
  });
});

test.describe("CoinGecko credit", () => {
  // Shared by the desktop and the @mobile run: credit, link, focus ring, axe, and screenshots in light and dark
  const checkCredit = async ({ context, page }, testInfo, width) => {
    await mockApis(context, ALL, { coingecko: true });
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    const credit = inShadow(page, ".metagent-data-credit");
    await expect(credit).toHaveText("Powered by CoinGecko API");
    const link = credit.locator("a");
    await expect(link).toHaveAttribute("href", "https://www.coingecko.com/en/api/");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(inShadow(page, ".metagent-market-ref strong")).toHaveText("$4.20M", { message: "the market cap comes from CoinGecko" });

    // Keyboard: the link takes focus and shows a ring
    await link.focus();
    const outline = await link.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).toBe("solid");

    const axe = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    for (const scheme of /** @type {const} */ (["light", "dark"])) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(150);
      await page.screenshot({ path: testInfo.outputPath(`coingecko-credit-${width}-${scheme}.png`) });
    }
    expect(page.metagentErrors).toEqual([]);
  };

  test("is shown under the pools when CoinGecko data is used, and links to the CoinGecko API", async ({ context, page }, testInfo) => {
    await checkCredit({ context, page }, testInfo, 1280);
  });

  test("@mobile fits a 375px screen", async ({ context, page }, testInfo) => {
    await checkCredit({ context, page }, testInfo, 375);
  });

  test("is not shown when nothing came from CoinGecko", async ({ context, page }) => {
    await mockApis(context, ALL);
    await page.goto(`https://dexscreener.com/solana/${BASIC.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await expect(inShadow(page, ".metagent-data-credit")).toHaveCount(0);
  });
});
