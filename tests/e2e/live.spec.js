// @ts-check
// Smoke tests against the real APIs (DexScreener, Meteora Data API, Solana RPC). Telegram stays
// mocked. Results depend on the market and on rate limits, so they only check that things work.
// Run with: npm run test:e2e:live
const { test, expect, mockTelegram, mockDiscord, inShadow, waitForWidget } = require("./fixtures");

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const JUP_DLMM_POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";

test.describe("live APIs @live", () => {
  test("a real token gets real Meteora pools @live", async ({ context, page }) => {
    await mockTelegram(context);
    await mockDiscord(context);
    const apiHosts = new Set();
    context.on("request", (r) => { const h = new URL(r.url()).host; if (/dexscreener|meteora|solana/.test(h)) apiHosts.add(h); });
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

  test("Quick Fill appears on a real Meteora DLMM pool page @live", async ({ context, page }) => {
    await mockTelegram(context);
    await mockDiscord(context);
    await page.goto(`https://app.meteora.ag/dlmm/${JUP_DLMM_POOL}`, { waitUntil: "domcontentloaded" });
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 30000 });
    const pill = await inShadow(page, ".metagent-qf-pill").textContent();
    test.info().annotations.push({ type: "live quick fill pill", description: pill });
    // The page's own errors are not ours; only report MetAgent-tagged ones
    expect(page.metagentErrors.filter((e) => /MetAgent/i.test(e))).toEqual([]);
  });
});
