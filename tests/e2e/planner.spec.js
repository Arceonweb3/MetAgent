// @ts-check
// LP Planner (new feature, built from 1 Dec 2026): open it from a pool card, read the plan, send the
// range to Quick Fill. The CoinGecko proxy answers with the JUP/SOL candles and trades saved on
// 4 Dec 2026 (tests/fixtures/coingecko/), re-addressed to this test's token, so the numbers match
// tests/lpmath.test.js: 80% for 1 day = −4.96% / +5.22%, 7 bins each side, held 35 of 48 times.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, mockApis, inShadow, waitForWidget, storageGet, storageSet } from "./fixtures.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(__dirname, "../fixtures/coingecko");
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"; // also the live test's token
const SHOTS = process.env.METAGENT_PLANNER_SHOTS; // a folder: save screenshots of the window there

const T = token({
  seed: "planner",
  symbol: "PLAN",
  pools: [
    // price in USD / SOL at 150 USD = 0.0034661 SOL, the fixture's price
    { type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.15, price: 0.0034661 * 150 },
    { type: "DAMM v2", quote: "SOL", baseFee: 1 },
  ],
});
const [DLMM, DAMM] = T.pools;

// The saved answers, with JUP's address swapped for this test's token
const saved = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8").replaceAll(JUP, T.mint));

async function mockPlanner(context, { candles = true } = {}) {
  const ohlcv = saved("jup-sol-ohlcv-token.json");
  const trades = saved("jup-sol-trades.json");
  // Registered after mockApis, so these run first; anything else falls through to its "not found"
  await context.route("https://metagent-proxy.metagent.workers.dev/v1/pool/**", async (route) => {
    const url = new URL(route.request().url());
    const [, , , pool, kind, tf] = url.pathname.split("/"); // "", "v1", "pool", address, kind, timeframe
    const body = pool === DLMM.address && candles
      ? kind === "ohlcv" ? ohlcv[tf] : kind === "trades" ? trades : null
      : null;
    if (!body) return route.fallback();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
}

async function openPlanner(page, context, pool = DLMM, opts = {}) {
  await mockApis(context, [T]);
  await mockPlanner(context, opts);
  await page.goto(`https://dexscreener.com/solana/${T.mint}`);
  await waitForWidget(page);
  await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
  const button = inShadow(page, `.metagent-quick-plan[data-plan-pool="${pool.address}"]`);
  await button.click();
  const dialog = inShadow(page, "#metagent-planner-overlay [role='dialog']");
  await expect(dialog).toBeVisible();
  return { dialog, button };
}

const tile = (page, label) => inShadow(page, `.metagent-plan-tile:has(.metagent-plan-tile-lbl:text-is("${label}")) .metagent-plan-tile-val`);

test.describe("LP Planner", () => {
  test("opens from a DLMM card with CoinGecko's candles and sends the range to Quick Fill", async ({ context, page }) => {
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    const { dialog, button } = await openPlanner(page, context);

    await expect(inShadow(page, "#metagent-plan-title")).toHaveText("LP Planner · PLAN / SOL");
    await expect(tile(page, "Range")).toHaveText("−4.96% / +5.22%");
    await expect(tile(page, "Bins")).toHaveText("15");
    await expect(tile(page, "Time in range")).toHaveText("73%");
    await expect(tile(page, "Volatility")).toHaveText("3.97%");
    await expect(tile(page, "Typical trade")).toHaveText("$4.49");
    await expect(inShadow(page, ".metagent-plan-svg")).toBeVisible();
    await expect(inShadow(page, ".metagent-plan-svg g")).toHaveCount(72);
    // No live bins in the mocked RPC: the fee estimate says why it is missing
    await expect(inShadow(page, ".metagent-plan-note")).toContainText(["share of the liquidity"]);
    await expect(dialog).toContainText("Estimates, not financial advice");
    await expect(inShadow(page, ".metagent-plan-fineprint a")).toHaveText("CoinGecko API");
    await expect(inShadow(page, ".metagent-plan-beta")).toHaveText("Beta");

    // 95% for 7 days: wider; 3 days of candles can't test a week
    await inShadow(page, "#metagent-planner-overlay button[data-value='95']").click();
    await inShadow(page, "#metagent-planner-overlay button[data-value='7']").click();
    await expect(tile(page, "Range")).toHaveText("−18.61% / +22.87%");
    await expect(inShadow(page, ".metagent-plan-notes")).toContainText("too short to test this period");

    // A manual range replaces the suggested one
    await inShadow(page, "#metagent-plan-down").fill("10");
    await inShadow(page, "#metagent-plan-up").fill("20");
    await expect(tile(page, "Range")).toHaveText("−10.00% / +20.00%");
    await inShadow(page, "#metagent-plan-up").fill("");
    await inShadow(page, "#metagent-plan-down").fill("");
    await inShadow(page, "#metagent-planner-overlay button[data-value='80']").click();
    await inShadow(page, "#metagent-planner-overlay button[data-value='1']").click();
    await expect(tile(page, "Range")).toHaveText("−4.96% / +5.22%");

    await inShadow(page, "#metagent-plan-send").click();
    await expect(inShadow(page, ".metagent-plan-msg-ok")).toContainText('Saved as "LP Planner"');
    const { metagent_quickfill: qf } = await storageGet(context.serviceWorkers()[0], "metagent_quickfill");
    const saved = qf.dlmm.find((s) => s.name === "LP Planner");
    expect(saved).toMatchObject({ rangeDown: "4.97", rangeUp: "5.23", shape: "Spot", solAmount: "1", autoStart: false });
    // Sending again updates the same strategy instead of adding another
    await inShadow(page, "#metagent-plan-send").click();
    await expect(inShadow(page, ".metagent-plan-msg-ok")).toContainText('Updated "LP Planner"');
    const again = await storageGet(context.serviceWorkers()[0], "metagent_quickfill");
    expect(again.metagent_quickfill.dlmm.filter((s) => s.name === "LP Planner")).toHaveLength(1);

    const axe = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = axe.violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    if (SHOTS) {
      // The UI is always dark (themed by presets); the page's light scheme must not change it
      for (const scheme of /** @type {const} */ (["light", "dark"])) {
        await page.emulateMedia({ colorScheme: scheme });
        await dialog.screenshot({ path: path.join(SHOTS, `planner-dlmm-1280-${scheme}.png`) });
      }
      // A preset with a light primary colour: the window takes its colours from the theme variables
      await storageSet(context.serviceWorkers()[0], { metagent_theme: "candy" });
      await page.waitForTimeout(300);
      await dialog.screenshot({ path: path.join(SHOTS, "planner-dlmm-1280-candy.png") });
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    expect(errors).toEqual([]);
  });

  test("keyboard: focus starts on the amount, Tab stays inside, focus is visible", async ({ context, page }) => {
    await openPlanner(page, context);
    const focused = () => page.evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return { id: el?.id || "", inside: !!el?.closest?.("#metagent-planner-overlay"), outline: el ? getComputedStyle(el).outlineStyle : "" };
    });
    expect((await focused()).id).toBe("metagent-plan-amount");
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      const f = await focused();
      expect(f.inside).toBe(true);
    }
    // A focused segment button shows an outline
    await inShadow(page, "#metagent-planner-overlay button[data-value='95']").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect((await focused()).outline).not.toBe("none");
  });

  test("a DAMM v2 pool without candles: not enough history, no Quick Fill button", async ({ context, page }) => {
    await openPlanner(page, context, DAMM);
    await expect(inShadow(page, ".metagent-plan-notes")).toContainText("Not enough price history yet");
    await expect(tile(page, "Range")).toHaveText("Full range");
    await expect(inShadow(page, "#metagent-plan-send")).toBeHidden();
    await expect(inShadow(page, "#metagent-plan-down")).toHaveCount(0);
  });

  test("@mobile fits a 375 px screen without sideways scroll", async ({ context, page }) => {
    const { dialog } = await openPlanner(page, context);
    await expect(tile(page, "Range")).toHaveText("−4.96% / +5.22%");
    const box = await dialog.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    const sideways = await page.evaluate(() => {
      const body = document.querySelector("metagent-host")?.shadowRoot?.querySelector(".metagent-plan-body");
      return body ? body.scrollWidth > body.clientWidth : true;
    });
    expect(sideways).toBe(false);
    if (SHOTS) await dialog.screenshot({ path: path.join(SHOTS, "planner-dlmm-375.png") });
  });
});

// Against the real proxy, Meteora and Solana RPC: npm run test:e2e:live -- tests/e2e/planner.spec.js
// A pool under a day old changes every day, so it comes from the environment:
//   METAGENT_YOUNG_MINT=<token mint> METAGENT_YOUNG_POOL=<its Meteora pool>
test.describe("LP Planner, live @live", () => {
  const JUP_DLMM_POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";

  async function openLive(page, mint, pool) {
    await page.goto(`https://dexscreener.com/solana/${mint}`);
    await waitForWidget(page);
    const button = inShadow(page, `.metagent-quick-plan[data-plan-pool="${pool}"]`);
    await expect(button).toBeVisible({ timeout: 30000 });
    await button.click();
    const dialog = inShadow(page, "#metagent-planner-overlay [role='dialog']");
    await expect(dialog).toBeVisible();
    await expect(inShadow(page, ".metagent-plan-loading")).toHaveCount(0, { timeout: 30000 });
    await expect(inShadow(page, ".metagent-plan-error")).toHaveCount(0);
    return dialog;
  }

  test("JUP/SOL gets a full plan from CoinGecko's candles and trades @live", async ({ context, page }) => {
    const dialog = await openLive(page, JUP, JUP_DLMM_POOL);
    // The scan itself came from CoinGecko through the proxy (its credit shows only then), not the
    // DexScreener fallback: catches a proxy that refuses the extension, as on 4 Dec 2026
    await expect(inShadow(page, "#metagent-content .metagent-data-credit")).toBeVisible();
    await expect(tile(page, "Range")).toHaveText(/^−\d+\.\d\d% \/ \+\d+\.\d\d%$/);
    await expect(tile(page, "Bins")).toHaveText(/^\d+$/);
    await expect(tile(page, "Time in range")).toHaveText(/^\d+%$/);
    await expect(tile(page, "Volatility")).toHaveText(/^\d+\.\d\d%$/);
    await expect(tile(page, "Typical trade")).toHaveText(/^\$/);
    await expect(tile(page, "Fees per day (est.)")).toHaveText(/SOL$/);
    expect(await inShadow(page, ".metagent-plan-svg g").count()).toBeGreaterThan(24);
    await expect(dialog).not.toContainText("Not enough price history");
    if (SHOTS) await dialog.screenshot({ path: path.join(SHOTS, "planner-live-jup.png") });
  });

  test("a pool under a day old says it has not enough history @live", async ({ context, page }) => {
    const mint = process.env.METAGENT_YOUNG_MINT, pool = process.env.METAGENT_YOUNG_POOL;
    test.skip(!mint || !pool, "set METAGENT_YOUNG_MINT and METAGENT_YOUNG_POOL");
    const dialog = await openLive(page, mint, pool);
    await expect(inShadow(page, ".metagent-plan-notes")).toContainText("Not enough price history yet");
    await expect(tile(page, "Volatility")).toHaveText("—");
    if (SHOTS) await dialog.screenshot({ path: path.join(SHOTS, "planner-live-young.png") });
  });
});
