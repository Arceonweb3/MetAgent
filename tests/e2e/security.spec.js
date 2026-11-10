// @ts-check
// Token creators control names and symbols: none of it may become markup
const { test, expect, token, mockApis, inShadow, waitForWidget, storageSet } = require("./fixtures");

const XSS = `<img src=x onerror="window.__pwned=1">"'><svg onload=window.__pwned=2>`;
const EVIL = token({
  seed: "evil",
  symbol: XSS,
  name: `${XSS} name`,
  pools: [{ type: "DLMM", quote: "SOL" }, { type: "DAMM v2", quote: "SOL" }],
});
const EVIL_EMPTY = token({ seed: "evil-empty", symbol: XSS, name: XSS, pools: [] });

test.describe("untrusted token data", () => {
  test("hostile symbols and names render as text in cards, token bar and watchlist", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [EVIL, EVIL_EMPTY]);
    await page.goto(`https://dexscreener.com/solana/${EVIL.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(XSS);

    // A watchlist entry with the hostile name, rendered in the alerts window
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: EVIL_EMPTY.mint, symbol: XSS, name: XSS, poolType: "all", addedAt: Date.now() }] });
    await inShadow(page, "#metagent-btn-notifications").click();
    await inShadow(page, "#metagent-tab-btn-watchlist").click();
    await expect(inShadow(page, "#metagent-pending-notifs-list")).toContainText("<img", { timeout: 5000 });

    // The token-free page too
    await page.evaluate((m) => window.go(`/solana/${m}`), EVIL_EMPTY.mint);
    await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible();

    const injected = await page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      return {
        pwned: window.__pwned ?? null,
        imgs: root.querySelectorAll("img:not(.metagent-logo)").length,
        svgsWithOnload: root.querySelectorAll("svg[onload], [onerror]").length,
      };
    });
    expect(injected).toEqual({ pwned: null, imgs: 0, svgsWithOnload: 0 });
  });

  test("the Telegram alert escapes Markdown in token names", async ({ context, page, serviceWorker }) => {
    const md = token({ seed: "md", symbol: "A_*B`[x]", name: "n", pools: [{ type: "DLMM", quote: "SOL" }] });
    const apis = await mockApis(context, [md]);
    await storageSet(serviceWorker, {
      metagent_tg_token: "123:test-token",
      metagent_tg_chat_id: "42",
      metagent_tg_enabled: true,
      metagent_pending_notifs: [{ mint: md.mint, symbol: md.symbol, name: "n", poolType: "all", addedAt: Date.now() }],
    });
    await page.goto(`https://dexscreener.com/solana/${md.mint}`);
    await waitForWidget(page);
    await expect.poll(() => apis.calls.filter((c) => c.api === "telegram").length, { timeout: 15000 }).toBe(1);
    const sent = apis.calls.find((c) => c.api === "telegram").body;
    expect(sent.parse_mode).toBe("Markdown");
    expect(sent.text).toContain("$A\\_\\*B\\`\\[X]");
    // Delivered: the entry left the watchlist
    await expect.poll(async () => (await serviceWorker.evaluate(() => chrome.storage.local.get("metagent_pending_notifs"))).metagent_pending_notifs.length).toBe(0);
  });
});
