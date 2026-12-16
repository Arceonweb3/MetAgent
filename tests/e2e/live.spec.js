// @ts-check
import esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, mockTelegram, mockDiscord, inShadow, waitForWidget } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const JUP_DLMM_POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const SELECTORS_IIFE = esbuild.buildSync({ entryPoints: [path.join(ROOT, "src/quickfill/selectors.js")], bundle: true, format: "iife", globalName: "__metagentLiveSelectors", platform: "browser", target: ["chrome120"], write: false }).outputFiles[0].text;

async function waitSelectors(page, fn) {
  const probe = () => page.evaluate(([code, src]) => {
    if (!globalThis.__metagentLiveSelectors) (0, eval)(code);
    return (0, eval)(`(${src})`)(globalThis.__metagentLiveSelectors.dom);
  }, [SELECTORS_IIFE, fn.toString()]);
  await expect.poll(async () => Object.entries(await probe()).filter(([, ok]) => !ok).map(([k]) => k), { timeout: 30000, intervals: [250, 500, 1000] }).toEqual([]);
  return probe();
}

test.describe("live APIs @live", () => {
  test("proxy new-pools feed and live DexScreener+Meteora token scan work @live", async ({ context, page, serviceWorker }) => {
    const res = await serviceWorker.evaluate(async () => {
      const r = await fetch("https://metagent-proxy.metagent.workers.dev/v1/new-meteora-pools", { headers: { "X-MetAgent-Install": crypto.randomUUID() } });
      return { status: r.status, source: r.headers.get("x-data-source"), body: r.ok ? await r.json() : null };
    });
    expect(res.status).toBe(200);
    expect(res.source).toBe("CoinGecko");
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const p of res.body.data) expect(["meteora", "meteora-damm-v2"]).toContain(p.relationships.dex.data.id);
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
    ["Create DLMM", async () => "https://app.meteora.ag/create/dlmm/standard", (dom) => {
      const b = dom.tokenField("Base Token");
      return { baseToken: Boolean(b), basePicker: Boolean(dom.tokenPickerTrigger(b)), quoteToken: Boolean(dom.tokenField("Quote Token")), quoteSol: Boolean(dom.fieldButton("Quote Token", "SOL")), quoteUsdc: Boolean(dom.fieldButton("Quote Token", "USDC")), initialPrice: Boolean(dom.fieldInput("Initial Price")), baseFee: Boolean(dom.dropdownTrigger("Base Fee")), binStep: Boolean(dom.dropdownTrigger("Bin Step")), feeMode: Boolean(dom.fieldButton("Fee Collection Mode", "Quote")), liquidityMining: Boolean(dom.fieldButton("Liquidity Mining Support", "Yes")) };
    }],
    ["Create DAMM v2", async () => "https://app.meteora.ag/create/dammv2/standard", (dom) => {
      const b = dom.tokenField("Base Token");
      return { baseToken: Boolean(b), basePicker: Boolean(dom.tokenPickerTrigger(b)), quoteToken: Boolean(dom.tokenField("Quote Token")), quoteSol: Boolean(dom.fieldButton("Quote Token", "SOL")), initialPrice: Boolean(dom.fieldInput("Initial Price")), baseAmount: Boolean(dom.fieldInput("Base Token Amount")), feeModeFixed: Boolean(dom.fieldButton("Base Fee Mode", "Fixed")), feeTier: Boolean(dom.fieldButton("Fee Tier", "1%")), feeCollection: Boolean(dom.fieldButton("Fee Collection Mode", "Quote")), dynamicFee: Boolean(dom.fieldButton("Dynamic Fee", "Yes")) };
    }],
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
});
