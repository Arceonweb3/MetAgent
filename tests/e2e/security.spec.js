// @ts-check
// Token creators control names and symbols: none of it may become markup
import { test, expect, token, mockApis, inShadow, waitForWidget, storageSet, openPopup } from "./fixtures.js";

const XSS = `<img src=x onerror="window.__pwned=1">"'><svg onload=window.__pwned=2>`;
const EVIL = token({
  seed: "evil",
  symbol: XSS,
  name: `${XSS} name`,
  pools: [{ type: "DLMM", quote: "SOL" }, { type: "DAMM v2", quote: "SOL" }],
});
const EVIL_EMPTY = token({ seed: "evil-empty", symbol: XSS, name: XSS, pools: [] });

test.describe("untrusted token data", () => {
  test("hostile symbols and names render as text in cards, token bar and watchlist", async ({ context, page, serviceWorker, extensionId }) => {
    await mockApis(context, [EVIL, EVIL_EMPTY]);
    await page.goto(`https://dexscreener.com/solana/${EVIL.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(XSS);

    // A watchlist entry with the hostile name, rendered in the popup's Alerts tab
    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: EVIL_EMPTY.mint, symbol: XSS, name: XSS, poolType: "all", addedAt: Date.now() }] });
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await pop.locator("#metagent-popup-row-watchlist").click();
    await expect(pop.locator("#metagent-pending-notifs-list")).toContainText("<img", { timeout: 5000 });
    expect(await pop.evaluate(() => ({
      pwned: window.__pwned ?? null,
      imgs: document.querySelectorAll("#metagent-pending-notifs-list img, [onerror], svg[onload]").length,
    }))).toEqual({ pwned: null, imgs: 0 });
    await page.bringToFront();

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

  test("the Telegram alert uses HTML mode and escapes HTML entities safely", async ({ context, page, serviceWorker }) => {
    const md = token({ seed: "md", symbol: "A_*B\\`[x]<&>", name: "n", pools: [{ type: "DLMM", quote: "SOL" }] });
    const apis = await mockApis(context, [md]);
    await storageSet(serviceWorker, {
      metagent_tg_token: "123456789:FAKE_test_token_not_a_real_bot_00",
      metagent_tg_chat_id: "42",
      metagent_tg_enabled: true,
      metagent_pending_notifs: [{ mint: md.mint, symbol: md.symbol, name: "n", poolType: "all", addedAt: Date.now() }],
    });
    await page.goto(`https://dexscreener.com/solana/${md.mint}`);
    await waitForWidget(page);
    await expect.poll(() => apis.calls.filter((c) => c.api === "telegram").length, { timeout: 15000 }).toBe(1);
    const sent = apis.calls.find((c) => c.api === "telegram").body;
    expect(sent.parse_mode).toBe("HTML");
    expect(sent.text).toContain("$A_*B\\`[X]&lt;&amp;&gt;");
    expect(sent.text).toContain(`<code>${md.mint}</code>`);
    // Delivered: the entry left the watchlist
    await expect.poll(async () => (await serviceWorker.evaluate(() => chrome.storage.local.get("metagent_pending_notifs"))).metagent_pending_notifs.length).toBe(0);
  });

  test("the Discord alert escapes Markdown in token names and mentions nobody", async ({ context, page, serviceWorker }) => {
    const md = token({ seed: "dcmd", symbol: "@everyone*_", name: "n", pools: [{ type: "DLMM", quote: "SOL" }] });
    const apis = await mockApis(context, [md]);
    const dcToken = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
    await storageSet(serviceWorker, {
      metagent_dc_token: dcToken,
      metagent_dc_user_id: "123456789012345678",
      metagent_dc_enabled: true,
      metagent_dc_identified: [dcToken.split(".")[0]], // logged in before: no Gateway connection
      metagent_pending_notifs: [{ mint: md.mint, symbol: md.symbol, name: "n", poolType: "all", addedAt: Date.now() }],
    });
    await page.goto(`https://dexscreener.com/solana/${md.mint}`);
    await waitForWidget(page);
    const messages = () => apis.calls.filter((c) => c.api === "discord" && c.path.endsWith("/messages"));
    await expect.poll(() => messages().length, { timeout: 15000 }).toBe(1);
    const sent = messages()[0].body;
    expect(sent.content).toContain("$\\@EVERYONE\\*\\_");
    expect(sent.allowed_mentions).toEqual({ parse: [] });
    await expect.poll(async () => (await serviceWorker.evaluate(() => chrome.storage.local.get("metagent_pending_notifs"))).metagent_pending_notifs.length).toBe(0);
  });
});
