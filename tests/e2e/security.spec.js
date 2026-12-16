// @ts-check
import { test, expect, token, mockApis, inShadow, waitForWidget, storageSet, openPopup } from "./fixtures.js";

const XSS = `<img src=x onerror="window.__pwned=1">"'><svg onload=window.__pwned=2>`;
const EVIL = token({ seed: "evil", symbol: XSS, name: `${XSS} name`, pools: [{ type: "DLMM", quote: "SOL" }, { type: "DAMM v2", quote: "SOL" }] });
const EVIL_EMPTY = token({ seed: "evil-empty", symbol: XSS, name: XSS, pools: [] });

test.describe("untrusted token data", () => {
  test("hostile symbols and names render as text in cards, token bar, empty view and watchlist", async ({ context, page, serviceWorker, extensionId }) => {
    await mockApis(context, [EVIL, EVIL_EMPTY]);
    await page.goto(`https://dexscreener.com/solana/${EVIL.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(2);
    await expect(inShadow(page, ".metagent-token-addr-label strong")).toHaveText(XSS);

    await storageSet(serviceWorker, { metagent_pending_notifs: [{ mint: EVIL_EMPTY.mint, symbol: XSS, name: XSS, poolType: "all", addedAt: Date.now() }] });
    const pop = await openPopup(context, extensionId, { tab: "alerts" });
    await pop.locator("#metagent-popup-row-watchlist").click();
    await expect(pop.locator("#metagent-pending-notifs-list")).toContainText("<img", { timeout: 5000 });
    expect(await pop.evaluate(() => ({ pwned: window.__pwned ?? null, imgs: document.querySelectorAll("#metagent-pending-notifs-list img, [onerror], svg[onload]").length }))).toEqual({ pwned: null, imgs: 0 });
    await page.bringToFront();

    await page.evaluate((m) => window.go(`/solana/${m}`), EVIL_EMPTY.mint);
    await expect(inShadow(page, ".metagent-no-pools-view")).toBeVisible();
    expect(await page.evaluate(() => {
      const r = document.querySelector("metagent-host").shadowRoot;
      return { pwned: window.__pwned ?? null, imgs: r.querySelectorAll("img:not(.metagent-logo)").length, svgs: r.querySelectorAll("svg[onload], [onerror]").length };
    })).toEqual({ pwned: null, imgs: 0, svgs: 0 });
  });

  test("Telegram & Discord alerts escape HTML/Markdown and clear watchlist safely", async ({ context, page, serviceWorker }) => {
    const md = token({ seed: "md", symbol: "A_*B\\`[x]<&>@everyone", name: "n", pools: [{ type: "DLMM", quote: "SOL" }] });
    const apis = await mockApis(context, [md]);
    const dcTok = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
    await storageSet(serviceWorker, {
      metagent_tg_token: "123456789:FAKE_test_token_not_a_real_bot_00", metagent_tg_chat_id: "42", metagent_tg_enabled: true,
      metagent_dc_token: dcTok, metagent_dc_user_id: "123456789012345678", metagent_dc_enabled: true, metagent_dc_identified: [dcTok.split(".")[0]],
      metagent_pending_notifs: [{ mint: md.mint, symbol: md.symbol, name: "n", poolType: "all", addedAt: Date.now() }],
    });
    await page.goto(`https://dexscreener.com/solana/${md.mint}`);
    await waitForWidget(page);
    await expect.poll(() => apis.calls.filter((c) => c.api === "telegram").length, { timeout: 15000 }).toBe(1);
    const tg = apis.calls.find((c) => c.api === "telegram").body;
    expect(tg.parse_mode).toBe("HTML");
    expect(tg.text).toContain("$A_*B\\`[X]&lt;&amp;&gt;@EVERYONE");
    expect(tg.text).toContain(`<code>${md.mint}</code>`);

    const dcMsgs = () => apis.calls.filter((c) => c.api === "discord" && c.path.endsWith("/messages"));
    await expect.poll(() => dcMsgs().length, { timeout: 15000 }).toBe(1);
    expect(dcMsgs()[0].body.content).toContain("\\@EVERYONE");
    expect(dcMsgs()[0].body.allowed_mentions).toEqual({ parse: [] });
    await expect.poll(async () => (await serviceWorker.evaluate(() => chrome.storage.local.get("metagent_pending_notifs"))).metagent_pending_notifs.length).toBe(0);
  });
});
