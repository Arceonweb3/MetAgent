// @ts-check
// The wallet view: a wallet or profile page shows the wallet's Meteora LP history (src/cards/wallet.js)
const AxeBuilder = require("@axe-core/playwright").default;
const { test, expect, token, wallet, mockApis, inShadow, waitForWidget } = require("./fixtures");

// 1 open DLMM + 1 open DAMM v2 + 24 closed DLMM (6 pools) + 3 closed DAMM v2 = 29 positions, 3 pages
const LP = wallet({ seed: "lp", symbols: ["TEST", "BONK"] });
const EMPTY = wallet({ seed: "empty", closed: 0 });
const HOSTILE = wallet({ seed: "hostile", closed: 4, symbols: ["<img src=x onerror=alert(1)>"] });
const TOKEN = token({ seed: "wallet-token", symbol: "TOK", pools: [{ type: "DLMM", quote: "SOL" }] });

const rows = (page) => inShadow(page, ".metagent-wallet-row-link");
const pairs = (page) => inShadow(page, ".metagent-wallet-pair").allTextContents();

async function openWallet(page, w, site = "pump.fun/profile") {
  await page.goto(`https://${site}/${w.address}`);
  await waitForWidget(page);
  await expect(inShadow(page, ".metagent-wallet")).toBeVisible();
}

test.describe("wallet view", () => {
  test("a profile page shows the summary and the 10 newest positions, linked to Meteora", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const names = await pairs(page);
    expect(names.slice(0, 2)).toEqual(["TEST / SOL", "DAMMY / SOL"]); // the two open ones, newest first
    await expect(inShadow(page, ".metagent-wallet-status").first()).toHaveText("In range");
    await expect(rows(page).first()).toHaveAttribute("href", /^https:\/\/app\.meteora\.ag\/dlmm\//);
    await expect(rows(page).first()).toHaveAttribute("target", "_blank");
    // Closed PnL: DLMM 42.5 + DAMM v2 -6
    await expect(inShadow(page, ".metagent-wallet-stat-value").first()).toHaveText("+$36.50");
    await expect(inShadow(page, ".metagent-wallet-addr-text")).toHaveText(`${LP.address.slice(0, 4)}...${LP.address.slice(-4)}`);
    // The pool filter button has nothing to do here
    await expect(inShadow(page, "#metagent-btn-filter")).toBeHidden();
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(Math.round(box?.width || 0)).toBe(320);
    expect(page.metagentErrors).toEqual([]);
  });

  test("older pages show on click, and a loaded page comes back without a request", async ({ context, page }) => {
    const { calls } = await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const older = inShadow(page, "button[aria-label='Older positions']");
    await older.click();
    await expect(inShadow(page, ".metagent-wallet-page[aria-current='page']")).toHaveText("2");
    await expect(rows(page)).toHaveCount(10);
    await older.click();
    await expect(inShadow(page, ".metagent-wallet-page[aria-current='page']")).toHaveText("3");
    await expect(rows(page)).toHaveCount(9);
    await expect(older).toBeDisabled();
    // List requests only: strategy lookups (events, transactions) of the pages shown may still arrive
    const listCalls = () => calls.filter((c) => c.api !== "rpc" && !c.path.includes("/historical")).length;
    const before = listCalls();
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 1']").click();
    await expect(inShadow(page, ".metagent-wallet-page[aria-current='page']")).toHaveText("1");
    expect((await pairs(page))[0]).toBe("TEST / SOL");
    expect(listCalls(), "page 1 again: no request").toBe(before);
  });

  test("the pager shows only pages with positions, the same on every page, and doesn't move", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const numbers = () => inShadow(page, ".metagent-wallet-pages .metagent-wallet-page").allTextContents();
    const current = inShadow(page, ".metagent-wallet-page[aria-current='page']");
    const pager = inShadow(page, "#metagent-wallet-pager");
    // 29 positions: 3 pages, known from page 1 on
    expect(await numbers()).toEqual(["1", "2", "3"]);
    await expect(current).toHaveText("1");
    // The footer sits on the window's bottom edge, scrolled or not
    const widget = inShadow(page, "#metagent-widget");
    const top = async () => Math.round((await pager.boundingBox())?.y || 0);
    const edge = async () => { const p = await pager.boundingBox(); const w = await widget.boundingBox(); return Math.round((w?.y || 0) + (w?.height || 0) - (p?.y || 0) - (p?.height || 0)); };
    await page.waitForTimeout(400); // the slide-in animation
    expect(await edge()).toBe(1); // the widget's 1px border
    const before = await top();
    await inShadow(page, "#metagent-content").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await top()).toBe(before);
    // Page 3 has 9 rows: the list keeps its height, so the pager stays put
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 3']").click();
    await expect(current).toHaveText("3");
    await expect(rows(page)).toHaveCount(9);
    expect(await numbers()).toEqual(["1", "2", "3"]);
    expect(await top()).toBe(before);
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 2']").click();
    await expect(current).toHaveText("2");
    expect(await numbers()).toEqual(["1", "2", "3"]);
    expect(await top()).toBe(before);
  });

  test("tokens can be hidden from a row or by ticker, and shown again", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    // The first row is TEST / SOL: its hide button hides every TEST position
    const first = inShadow(page, ".metagent-wallet-row").first();
    await first.hover();
    const hideBtn = first.locator(".metagent-wallet-row-hide");
    await expect(hideBtn).toHaveAttribute("aria-label", "Hide TEST positions");
    await hideBtn.click();
    await expect.poll(async () => { const n = await pairs(page); return n.length > 0 && !n.some((p) => p.startsWith("TEST /")); }).toBe(true);
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["TEST"]);
    await expect(inShadow(page, "#metagent-wallet-filter-caption")).toHaveText("hiding TEST");
    // By ticker in the input: BONK too
    const input = inShadow(page, "#metagent-wallet-hide");
    await input.fill("bonk");
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["TEST", "BONK"]);
    await expect.poll(async () => (await pairs(page)).some((p) => p.startsWith("TEST /") || p.startsWith("BONK /"))).toBe(false);
    // An invalid entry is marked and not added
    await input.fill("<b>");
    await input.press("Enter");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(inShadow(page, ".metagent-wallet-hidden-chip")).toHaveCount(2);
    // × on a chip shows that token again
    await inShadow(page, ".metagent-wallet-unhide[aria-label='Show TEST again']").click();
    await expect.poll(async () => (await pairs(page))[0]).toBe("TEST / SOL");
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["BONK"]);
    // Clear shows everything again
    await inShadow(page, "#metagent-wallet-clear").click();
    await expect(inShadow(page, ".metagent-wallet-hidden-chip")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(10);
    expect(page.metagentErrors).toEqual([]);
  });

  test("hiding a row from the keyboard leaves the focus on the row that takes its place", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const third = inShadow(page, ".metagent-wallet-row").nth(2);
    const label = await third.locator(".metagent-wallet-row-hide").getAttribute("data-label");
    await third.locator(".metagent-wallet-row-hide").focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await pairs(page)).some((p) => p.startsWith(`${label} /`))).toBe(false);
    // The focus is on a row link, the third one: not back at the top, not lost
    await expect.poll(() => page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      return [...root.querySelectorAll(".metagent-wallet-row-link")].indexOf(root.activeElement);
    })).toBe(2);
  });

  test("collapsed, the wallet window keeps its width", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const widget = inShadow(page, "#metagent-widget");
    await page.waitForTimeout(400); // the slide-in animation
    const open = await widget.boundingBox();
    await page.keyboard.press("Alt+M");
    await expect(widget).toHaveClass(/metagent-is-collapsed/);
    const folded = await widget.boundingBox();
    expect(Math.round(folded?.width || 0)).toBe(Math.round(open?.width || 0));
    expect(Math.round(folded?.height || 0)).toBe(34);
    await page.keyboard.press("Alt+M");
    await expect(widget).not.toHaveClass(/metagent-is-collapsed/);
  });

  test("the token filter matches the base token only, and the time range filters too", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const input = inShadow(page, "#metagent-wallet-token");
    await input.fill("bonk");
    await expect.poll(async () => (await pairs(page)).every((n) => n.startsWith("BONK /")) && (await pairs(page)).length > 0).toBe(true);
    await expect(inShadow(page, "#metagent-wallet-filter-state")).toBeVisible();
    // SOL is the quote of every pool here: no match
    await input.fill("SOL");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No positions match these filters");
    await inShadow(page, "#metagent-wallet-clear-empty").click();
    await expect(rows(page)).toHaveCount(10);
    await expect(input).toHaveValue("");
    await inShadow(page, ".metagent-wallet-chip[data-range='24h']").click();
    await expect(inShadow(page, ".metagent-wallet-chip[data-range='24h']")).toHaveAttribute("aria-pressed", "true");
    await expect(inShadow(page, "#metagent-wallet-filter-caption")).toHaveText("active in the last 24 hours");
    await expect(rows(page)).toHaveCount(10);
    // An invalid token is marked and not searched
    await input.fill("<b>");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    expect(page.metagentErrors).toEqual([]);
  });

  test("each DLMM position shows its strategy, read from its add transactions", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    // The open DLMM position added Spot; closed pool 0 Bid-Ask, pool 1 Spot (fixtures.js)
    const chip = (n) => rows(page).nth(n).locator(".metagent-wallet-strategy");
    await expect(chip(0)).toHaveText("Spot");
    await expect(chip(2)).toHaveText("Bid-Ask");
    await expect(chip(2)).toHaveAttribute("title", /Bid-Ask 100%/);
    await expect(rows(page).nth(1).locator(".metagent-wallet-strategy")).toHaveCount(0); // DAMM v2: no shapes
    await expect(rows(page).first()).toHaveAttribute("aria-label", /strategy Spot 100%/);
  });

  test("status and custom dates filter the list; a wrong range is explained", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    await inShadow(page, ".metagent-wallet-seg-btn[data-status='open']").click();
    await expect(rows(page)).toHaveCount(2);
    await expect(inShadow(page, "#metagent-wallet-filter-caption")).toHaveText("Open only");
    await inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']").click();
    await expect(rows(page)).toHaveCount(10);
    expect((await inShadow(page, ".metagent-wallet-status").allTextContents()).every((t) => t === "Closed")).toBe(true);
    // Custom dates: the panel opens with the last 7 days filled in
    await inShadow(page, "#metagent-wallet-custom-btn").click();
    await expect(inShadow(page, "#metagent-wallet-custom")).toBeVisible();
    await expect(inShadow(page, "#metagent-wallet-from")).not.toHaveValue("");
    await inShadow(page, "#metagent-wallet-from").fill("2026-11-10");
    await inShadow(page, "#metagent-wallet-to").fill("2026-11-01");
    await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom-hint")).toHaveText("The start date is after the end date.");
    const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    await inShadow(page, "#metagent-wallet-from").fill(today);
    await inShadow(page, "#metagent-wallet-to").fill(today);
    await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom")).toBeHidden();
    await expect(inShadow(page, "#metagent-wallet-custom-btn")).toHaveAttribute("aria-pressed", "true");
    await expect(inShadow(page, "#metagent-wallet-filter-caption")).toContainText("Closed only · active");
    await expect(rows(page)).toHaveCount(10);
    await inShadow(page, "#metagent-wallet-clear").click();
    await expect(inShadow(page, "#metagent-wallet-filter-state")).toBeHidden();
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='all']")).toHaveAttribute("aria-pressed", "true");
  });

  test("the window keeps one size while loading, loaded and filtered", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP], delayMs: 700 });
    await page.goto(`https://pump.fun/profile/${LP.address}`);
    await expect(inShadow(page, ".metagent-wallet-row-skel").first()).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-progress")).toBeVisible();
    const size = async () => { const b = await inShadow(page, "#metagent-widget").boundingBox(); return [Math.round(b?.width || 0), Math.round(b?.height || 0)]; };
    await page.waitForTimeout(400); // the slide-in animation
    const loading = await size();
    await expect(rows(page)).toHaveCount(10);
    expect(await size()).toEqual(loading);
    await inShadow(page, "#metagent-wallet-token").fill("nothing");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No positions match these filters");
    expect(await size()).toEqual(loading);
    expect(loading).toEqual([320, 560]);
  });

  test("a short history has one page in the footer, and a wallet without positions says so", async ({ context, page }) => {
    // EMPTY has only its open DLMM and DAMM v2 positions and 3 closed DAMM v2 ones; LP isn't known here
    await mockApis(context, [], { wallets: [EMPTY] });
    await openWallet(page, EMPTY, "solscan.io/account");
    await expect(rows(page)).toHaveCount(5);
    await expect(inShadow(page, ".metagent-wallet-pages .metagent-wallet-page")).toHaveText(["1"]);
    await expect(inShadow(page, "button[aria-label='Newer positions']")).toBeDisabled();
    await expect(inShadow(page, "button[aria-label='Older positions']")).toBeDisabled();
    await page.evaluate((w) => window.go(`/account/${w}`), LP.address);
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No Meteora LP positions");
  });

  test("pages cut short by the background read on and are never shown wrong; Keep searching goes on", async ({ context, page, serviceWorker }) => {
    // 40 closed DLMM pools; the 10 oldest moved 10 days back, so a date range on them must first read
    // through the 30 newer pools (30 and more requests: more than one reply's budget allows)
    const DEEP = wallet({ seed: "deep", closed: 160 });
    for (const pool of DEEP.dlmmClosed.slice(30)) {
      pool.meta.lastClosedAt -= 10 * 86400;
      for (const r of pool.rows) { r.closedAt -= 10 * 86400; r.createdAt -= 10 * 86400; }
    }
    await mockApis(context, [], { wallets: [LP, DEEP] });
    // One request per reply: every page arrives cut short first
    await serviceWorker.evaluate(() => { self.MetAgent.bg.WALLET_LP_REQUESTS_PER_REPLY = 1; });

    // The same pages as a complete read, and never an empty "No older positions" on the way
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    expect((await pairs(page)).slice(0, 2)).toEqual(["TEST / SOL", "DAMMY / SOL"]);
    const older = inShadow(page, "button[aria-label='Older positions']");
    for (const [n, count] of [[2, 10], [3, 9]]) {
      await older.click();
      await expect(inShadow(page, ".metagent-wallet-page[aria-current='page']")).toHaveText(String(n));
      await expect(rows(page)).toHaveCount(count);
      await expect(inShadow(page, ".metagent-wallet-empty")).toHaveCount(0);
    }
    await expect(older).toBeDisabled();

    // Too far for the automatic rounds: "Still searching", then Keep searching finds them
    await page.evaluate((w) => window.go(`/profile/${w}`), DEEP.address);
    await expect(rows(page)).toHaveCount(10);
    const day = (ago) => page.evaluate((n) => { const d = new Date(Date.now() - n * 86400e3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }, ago);
    await inShadow(page, "#metagent-wallet-custom-btn").click();
    await inShadow(page, "#metagent-wallet-from").fill(await day(14));
    await inShadow(page, "#metagent-wallet-to").fill(await day(5));
    await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("Still searching", { timeout: 15000 });
    await expect(inShadow(page, ".metagent-wallet-empty-title")).not.toHaveText("No positions match these filters");
    await inShadow(page, "#metagent-wallet-more").click();
    await expect(rows(page)).toHaveCount(10, { timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-more")).toHaveCount(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("when Meteora doesn't answer, Retry loads the history", async ({ context, page }) => {
    const opts = { wallets: [LP], fail: { meteora: 503 } };
    await mockApis(context, [], opts);
    await openWallet(page, LP, "gmgn.ai/sol/address");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("Couldn't load the LP history");
    opts.fail = {};
    await inShadow(page, "#metagent-wallet-retry").click();
    await expect(rows(page)).toHaveCount(10);
  });

  test("token names from the API are shown as text, never as markup", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [HOSTILE] });
    await openWallet(page, HOSTILE);
    await expect(inShadow(page, ".metagent-wallet-pair").filter({ hasText: "<img src=x onerror=alert(1)>" }).first()).toBeVisible();
    await expect(inShadow(page, ".metagent-wallet img")).toHaveCount(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("leaving the wallet page goes back to the token views", async ({ context, page }) => {
    await mockApis(context, [TOKEN], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    await page.evaluate((mint) => window.go(`/coin/${mint}`), TOKEN.mint);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-btn-filter")).toBeVisible();
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(Math.round(box?.width || 0)).toBe(290);
  });

  test("keyboard: the positions and the pager can be reached, with a visible focus ring", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    await inShadow(page, "#metagent-wallet-custom-btn").focus();
    await page.keyboard.press("Tab");
    const focused = () => page.evaluate(() => {
      const el = document.querySelector("metagent-host")?.shadowRoot?.activeElement;
      return el ? { cls: el.className, outline: getComputedStyle(el).outlineStyle } : null;
    });
    expect(await focused()).toEqual({ cls: "metagent-wallet-row-link", outline: "solid" });
    // Older › by keyboard keeps the focus on the pager
    await inShadow(page, "button[aria-label='Older positions']").focus();
    await page.keyboard.press("Enter");
    await expect(inShadow(page, ".metagent-wallet-page[aria-current='page']")).toHaveText("2");
    expect((await focused())?.cls).toContain("metagent-wallet-page");
  });

  test("accessibility: axe on the wallet view (serious + critical)", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const result = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });

  test("@mobile at 375px the wallet view fits the screen without sideways scrolling", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(rows(page)).toHaveCount(10);
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    const overflow = await inShadow(page, "#metagent-content").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
