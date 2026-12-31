// @ts-check
import esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, mockTelegram, mockDiscord, inShadow, waitForWidget, storageSet } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const JUP_DLMM_POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const SELECTORS_IIFE = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/quickfill/selectors.js")], bundle: true, format: "iife", globalName: "__metagentLiveSelectors", platform: "browser", target: ["chrome120"], write: false }).outputFiles[0].text;

/** Runs `fn(dom, arg)` in the page against the real selectors. */
const runInPage = (page, fn, arg = null) => page.evaluate(([code, src, a]) => {
  if (!globalThis.__metagentLiveSelectors) (0, eval)(code);
  return (0, eval)(`(${src})`)(globalThis.__metagentLiveSelectors.dom, a);
}, [SELECTORS_IIFE, fn.toString(), arg]);

async function waitSelectors(page, fn, arg = null) {
  const probe = () => runInPage(page, fn, arg);
  await expect.poll(async () => Object.entries(await probe()).filter(([, ok]) => !ok).map(([k]) => k), { timeout: 30000, intervals: [250, 500, 1000] }).toEqual([]);
  return probe();
}

test.describe("live APIs @live", () => {
  test("proxy new-pools feed and live DexScreener+Meteora token scan work @live", async ({ context, page, serviceWorker }) => {
    const res = await serviceWorker.evaluate(async () => {
      const r = await fetch("https://metagent-proxy.metagent.workers.dev/v1/new-meteora-pools", { headers: { "X-MetAgent-Client": "1" } });
      return { status: r.status, source: r.headers.get("x-data-source"), body: r.ok ? await r.json() : null };
    });
    expect(res.status).toBe(200);
    expect(res.source).toBe("Meteora");
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const p of res.body.data) expect(["meteora", "meteora-dlmm-pro", "meteora-damm-v2"]).toContain(p.relationships.dex.data.id);
    const created = res.body.data.map((p) => Date.parse(p.attributes.pool_created_at));
    expect((Date.now() - created[0]) / 60000).toBeLessThan(30);

    await mockTelegram(context); await mockDiscord(context);
    await page.goto(`https://dexscreener.com/solana/${JUP}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card").first()).toBeVisible({ timeout: 20000 });
    for (const t of await inShadow(page, ".metagent-type-badge").allTextContents()) expect(["DLMM", "DLMM Pro", "DAMM v2"]).toContain(t);
    expect(page.metagentErrors).toEqual([]);
  });

  for (const [label, urlFn, probeFn] of [
    ["DLMM pool", async () => `https://app.meteora.ag/dlmm/${JUP_DLMM_POOL}`, (dom) => ({
      createTabActive: dom.createPositionTabActive(), amountInputs: dom.amountInputs().length >= 2, autoFillToggle: Boolean(dom.autoFillToggle()),
      minRange: Boolean(dom.rangeInput("Min Price")), maxRange: Boolean(dom.rangeInput("Max Price")),
      spot: Boolean(dom.fieldButton("Strategy", "Spot")), curve: Boolean(dom.fieldButton("Strategy", "Curve")),
      bidAsk: Boolean(dom.fieldButton("Strategy", "Bid Ask")), startButton: Boolean(dom.startButton()),
    })],
    ["DAMM v2 pool", async () => {
      const r = await fetch("https://damm-v2.datapi.meteora.ag/pools?page=1&page_size=1&sort_by=tvl:desc");
      return `https://app.meteora.ag/dammv2/${(await r.json()).data[0].address}`;
    }, (dom) => ({ createTabActive: dom.createPositionTabActive(), amountInputs: dom.amountInputs().length >= 1, startButton: Boolean(dom.startButton()) })],
  ]) {
    test(`Quick Fill selectors resolve on live ${label} page @live`, async ({ context, page }) => {
      await context.unrouteAll({ behavior: "ignoreErrors" }); await mockTelegram(context); await mockDiscord(context);
      await page.goto(await /** @type {() => Promise<string>} */ (urlFn)(), { waitUntil: "domcontentloaded" });
      await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 30000 });
      if (label === "DLMM pool") {
        await page.waitForFunction(() => [...document.querySelectorAll('[role="tab"]')].length > 0 || document.querySelectorAll('input[placeholder="0.00"]').length >= 2, null, { timeout: 30000 });
        const tab = page.locator('[role="tab"]', { hasText: /^Create Position$/ });
        if (await tab.count() && (await tab.getAttribute("data-state")) !== "active") await tab.click();
      }
      const found = await waitSelectors(page, probeFn);
      test.info().annotations.push({ type: `live ${label}`, description: JSON.stringify(found) });
      expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
    });
  }

  // Meteora opens these forms as a dialog and rewrites the address to /create. Most fields stay locked
  // until a token pair is chosen, and the rest sit in "Advanced". Nothing is submitted, no wallet connected.
  for (const path of ["dlmm", "dammv2"]) {
    test(`a create link adds the token on live /create/${path} @live`, async ({ context, page }) => {
      await context.unrouteAll({ behavior: "ignoreErrors" }); await mockTelegram(context); await mockDiscord(context);
      await page.goto(`https://app.meteora.ag/create/${path}/standard?metagent_mint=${JUP}`, { waitUntil: "domcontentloaded" });
      await waitSelectors(page, (dom, mint) => ({ baseSelected: dom.textOf(dom.tokenField("Base Token")).includes(`${mint.slice(0, 4)}...${mint.slice(-4)}`), pickerClosed: !dom.tokenDialogSearch() }), JUP);
      await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-ok/);
    });
  }

  for (const [label, path, pill, probeFn] of [
    ["Create DLMM", "dlmm", "Create DLMM", (dom) => ({
      feePreset: Boolean(dom.feePresetTrigger()), feeModeQuote: Boolean(dom.fieldButton("Fee Collection Mode", "Quote")), feeModeBoth: Boolean(dom.fieldButton("Fee Collection Mode", "Base + Quote")),
    })],
    ["Create DAMM v2", "dammv2", "Create DAMM v2", (dom) => ({
      baseAmount: Boolean(dom.baseAmountInput()), feeTier: Boolean(dom.fieldButton("Fee Tier", "1%")), feeModeFixed: Boolean(dom.fieldButton("Base Fee Mode", "Fixed")),
      feeModeTime: Boolean(dom.fieldButton("Base Fee Mode", "Time Scheduler")), feeCollection: Boolean(dom.fieldButton("Fee Collection Mode", "Quote")), dynamicFee: Boolean(dom.fieldButton("Dynamic Fee", "Yes")),
    })],
  ]) {
    test(`Quick Fill selectors resolve on live ${label} page @live`, async ({ context, page }) => {
      await context.unrouteAll({ behavior: "ignoreErrors" }); await mockTelegram(context); await mockDiscord(context);
      await page.goto(`https://app.meteora.ag/create/${path}/standard`, { waitUntil: "domcontentloaded" });
      await waitSelectors(page, (dom) => ({
        dialogTitle: Boolean(dom.createDialogTitle()), basePicker: Boolean(dom.tokenPickerTrigger(dom.tokenField("Base Token"))), quoteToken: Boolean(dom.tokenField("Quote Token")),
        quoteSol: Boolean(dom.fieldButton("Quote Token", "SOL")), quoteUsdc: Boolean(dom.fieldButton("Quote Token", "USDC")),
      }));
      // The pill must survive the address rewrite
      await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText(pill, { timeout: 15000 });
      await expect(inShadow(page, "#metagent-qf")).toBeVisible();

      await runInPage(page, (dom) => dom.safeClick(dom.tokenPickerTrigger(dom.tokenField("Base Token"))));
      await waitSelectors(page, (dom) => ({ tokenSearch: Boolean(dom.tokenDialogSearch()) }));
      await runInPage(page, (dom, mint) => dom.setInputValue(dom.tokenDialogSearch(), mint), JUP);
      await waitSelectors(page, (dom, mint) => ({ tokenRow: Boolean(dom.tokenDialogRow(mint)) }), JUP);
      await runInPage(page, (dom, mint) => dom.safeClick(dom.tokenDialogRow(mint)), JUP);
      await waitSelectors(page, (dom, mint) => {
        const market = dom.marketPriceButton();
        return {
          baseSelected: dom.textOf(dom.tokenField("Base Token")).includes(`${mint.slice(0, 4)}...${mint.slice(-4)}`), initialPrice: Boolean(dom.initialPriceInput()), invertPrice: Boolean(dom.invertPriceButton()),
          marketPrice: Boolean(market) && /^Market Price:\s*[\d.,]+\s*SOL\s*\//.test(dom.marketPriceText(market)), advanced: Boolean(dom.advancedToggle()),
        };
      }, JUP);
      await runInPage(page, (dom) => { const t = dom.advancedToggle(); if (t.getAttribute("aria-expanded") !== "true") dom.safeClick(t); });
      const found = await waitSelectors(page, probeFn);
      test.info().annotations.push({ type: `live ${label}`, description: JSON.stringify(found) });

      if (path === "dlmm") {
        await runInPage(page, (dom) => dom.openMenu(dom.feePresetTrigger()));
        await waitSelectors(page, (dom) => ({
          presetItems: dom.menuItems(dom.feePresetTrigger()).some((i) => /Base Fee:\s*[\d.]+%[\s·]*Bin Step:\s*\d+$/.test(dom.textOf(i))), customPreset: dom.menuItems(dom.feePresetTrigger()).some((i) => dom.textOf(i) === "Custom"),
        }));
        await runInPage(page, (dom) => dom.safeClick(dom.menuItems(dom.feePresetTrigger()).find((i) => dom.textOf(i) === "Custom")));
        await waitSelectors(page, (dom) => ({ baseFee: Boolean(dom.dropdownTrigger("Base Fee")), binStep: Boolean(dom.dropdownTrigger("Bin Step")) }));
      }
      expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
    });
  }

  // The whole path a user takes: open the form from /create, enter the token, press the hotkey. Nothing is submitted.
  for (const [label, card, statusRe] of [
    ["Create DLMM", /^Create DLMM pool$/i, /price [\d.]+ SOL, 1% \/ bin 100\./], ["Create DAMM v2", /^Create DAMM v2 pool$/i, /price [\d.]+ SOL, no base tokens, Fixed 1%\./],
  ]) {
    test(`Quick Fill hotkey fills the live ${label} form @live`, async ({ context, page, serviceWorker }) => {
      await context.unrouteAll({ behavior: "ignoreErrors" }); await mockTelegram(context); await mockDiscord(context);
      await storageSet(serviceWorker, { metagent_quickfill: { createDamm: [{ name: "Damm", quote: "SOL", basePct: "0", collection: "Base + Quote", compoundPct: "50", schedulerType: "Linear", initialFee: "50", dynamicFee: false, feeMode: "Fixed", feeTier: "1" }] } });
      await page.goto("https://app.meteora.ag/create", { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: card }).click();
      await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText(label, { timeout: 15000 });
      await inShadow(page, "#metagent-qf-pill").click();
      await inShadow(page, "#metagent-qf-token").click();
      await page.keyboard.type(JUP);
      await page.keyboard.press("Tab");
      await page.locator('[role="dialog"] h2').first().click();
      await page.keyboard.press("Alt+1");
      await expect(inShadow(page, ".metagent-qf-status")).toHaveText(statusRe, { timeout: 20000 });
      const price = Number(await page.locator('[role="dialog"] input[aria-label^="Initial price in SOL per "]').inputValue());
      expect(price).toBeGreaterThan(0);
      expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
    });
  }
});
