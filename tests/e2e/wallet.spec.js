// @ts-check
// The wallet view: a wallet or profile page shows the wallet's Meteora LP history (src/cards/wallet.js)
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, wallet, mockApis, inShadow, waitForWidget, storageGet, storageSet } from "./fixtures.js";

// Open: 1 DLMM + 1 DAMM v2. Closed: 24 DLMM (6 pools) + 3 DAMM v2 = 27, 6 pages of 5
const LP = wallet({ seed: "lp", symbols: ["TEST", "BONK"] });
const EMPTY = wallet({ seed: "empty", closed: 0 });
const BOT = wallet({ seed: "bot", closed: 4, empty: 3 }); // three open positions with nothing left in them
const HOSTILE = wallet({ seed: "hostile", closed: 4, symbols: ["<img src=x onerror=alert(1)>"] });
const TOKEN = token({ seed: "wallet-token", symbol: "TOK", pools: [{ type: "DLMM", quote: "SOL" }] });

const cards = (page) => inShadow(page, ".metagent-wallet-card");
const pairs = (page) => inShadow(page, ".metagent-wallet-pair").allTextContents();
const statValues = (page) => inShadow(page, ".metagent-wallet-stat-value");
const current = (page) => inShadow(page, ".metagent-wallet-page[aria-current='page']");

async function openWallet(page, w, site = "pump.fun/profile") {
  await page.goto(`https://${site}/${w.address}`);
  await waitForWidget(page);
  await expect(inShadow(page, ".metagent-wallet")).toBeVisible();
}

async function closedTab(page, count = 5) {
  await inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']").click();
  await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']")).toHaveAttribute("aria-pressed", "true");
  await expect(cards(page)).toHaveCount(count);
}

test.describe("wallet view", () => {
  test("a profile page opens on the open positions, each a card with status, range, strategy and PnL", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='open']")).toHaveAttribute("aria-pressed", "true");
    await expect(cards(page)).toHaveCount(2);
    expect(await pairs(page)).toEqual(["TEST / SOL", "DAMMY / SOL"]); // newest opened first
    const dlmm = cards(page).first();
    await expect(dlmm.locator(".metagent-wallet-status")).toHaveText("In range");
    await expect(dlmm.locator(".metagent-wallet-strategy")).toHaveText("Spot");
    // Entry at bin -500 of -510 … -490: the range reaches 7.7% down and 8.3% up from it
    await expect(dlmm.locator(".metagent-wallet-range-down")).toHaveText("↓ −7.7%");
    await expect(dlmm.locator(".metagent-wallet-range-up")).toHaveText("↑ +8.3%");
    // The bin chart (on-chain accounts, mocked): 21 bins, SOL below the active bin -504, TEST above, both in it
    const bins = dlmm.locator(".metagent-wallet-bin");
    await expect(bins).toHaveCount(21);
    await expect(bins.first()).toHaveClass(/is-y/);
    await expect(bins.nth(6)).toHaveClass(/is-mixed/);
    await expect(bins.last()).toHaveClass(/is-x/);
    await expect(dlmm.locator(".metagent-wallet-bins")).toHaveAttribute("aria-label",
      "Liquidity in 21 bins: SOL below the price, TEST above. Price now 31% of the way up the range.");
    await expect(dlmm.locator(".metagent-wallet-bins-now")).toHaveAttribute("style", "left: 31.0%");
    await expect(dlmm.locator(".metagent-wallet-range-bar")).toHaveCount(0);
    await expect(dlmm.locator(".metagent-wallet-facts")).toHaveText("In $250.00 → now $120.00 · Fees $3.60 · bin 80 · 0.8%");
    await expect(dlmm.locator(".metagent-wallet-time-ago")).toHaveText(/^Opened 10m ago$/);
    const link = dlmm.locator(".metagent-wallet-open");
    await expect(link).toHaveAttribute("href", /^https:\/\/app\.meteora\.ag\/dlmm\//);
    await expect(link).toHaveAttribute("target", "_blank");
    // DAMM v2: no strategy shapes and no bin range
    await expect(cards(page).nth(1).locator(".metagent-wallet-strategy")).toHaveCount(0);
    await expect(cards(page).nth(1).locator(".metagent-wallet-range")).toContainText("— (DAMM v2)");
    await expect(cards(page).nth(1).locator(".metagent-wallet-chart")).toHaveText("No bins in DAMM v2");
    // No hover tooltips any more
    await expect(inShadow(page, ".metagent-wallet-list [title]")).toHaveCount(0);
    // Unrealized: DLMM 1.5 + DAMM v2 0.5; value $120 + $100; 1 of 1 DLMM in range
    await expect(statValues(page)).toHaveText(["+$2.00", "$220.00", "1/1"]);
    await expect(inShadow(page, ".metagent-wallet-addr-text")).toHaveText(`${LP.address.slice(0, 4)}...${LP.address.slice(-4)}`);
    await expect(inShadow(page, "#metagent-btn-filter")).toBeHidden();
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(Math.round(box?.width || 0)).toBe(320);
    expect(page.metagentErrors).toEqual([]);
  });

  // pump.fun's profile header, shaped like the live page (checked 21 Nov 2026): the wallet is only in
  // the markup, in the alt text of the picture inside the avatar button, and the <h1> holds the username.
  const pumpProfileHeader = (username, address) => `
    <div data-testid="profile-identity-column">
      <div data-testid="profile-banner"></div>
      <div><div><div data-testid="profile-avatar-decorated">
        <button type="button" data-testid="profile-avatar-lightbox-trigger">
          <img alt="Profilbild von ${address}" width="96" height="96">
        </button>
      </div></div>
      <div><h1>${username}</h1></div></div>
    </div>`;

  // The header renders after the page load, so this also covers the watch that waits for it
  const renderProfileHeader = (page, username, address) =>
    page.evaluate((html) => document.body.insertAdjacentHTML("afterbegin", html), pumpProfileHeader(username, address));

  test("a pump.fun profile addressed by name reads its wallet from the profile header", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await page.goto("https://pump.fun/profile/someuser");
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0); // no wallet view until the header renders
    await renderProfileHeader(page, "someuser", LP.address);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-wallet")).toBeVisible();
    await expect(inShadow(page, ".metagent-wallet-addr-text")).toHaveText(`${LP.address.slice(0, 4)}...${LP.address.slice(-4)}`);
    await expect(cards(page)).toHaveCount(2);
  });

  test("another profile's header is never read as this profile's wallet", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await page.goto("https://pump.fun/profile/someuser");
    await renderProfileHeader(page, "otheruser", LP.address);
    await page.waitForTimeout(1500);
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0);
  });

  test("open cards are taller for the chart; when the RPC is down the plain range bar stands in", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP], fail: { rpc: true } });
    await openWallet(page, LP);
    const dlmm = cards(page).first();
    await expect(dlmm.locator(".metagent-wallet-range-bar")).toBeVisible();
    await expect(dlmm.locator(".metagent-wallet-bin")).toHaveCount(0);
    const open = await dlmm.boundingBox();
    expect(Math.round(open?.height || 0)).toBe(136);
    await inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']").click();
    await expect(cards(page).first().locator(".metagent-wallet-chart")).toHaveCount(0);
    const closed = await cards(page).first().boundingBox();
    expect(Math.round(closed?.height || 0)).toBe(102);
    expect(page.metagentErrors).toEqual([]);
  });

  test("screenshots of the open cards (bin chart) in every colour preset", async ({ context, page, serviceWorker }, testInfo) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(cards(page).first().locator(".metagent-wallet-bin")).toHaveCount(21);
    for (const theme of ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight", "delta"]) {
      await storageSet(serviceWorker, { metagent_theme: theme });
      await page.waitForTimeout(400);
      await inShadow(page, "#metagent-widget").screenshot({ path: testInfo.outputPath(`wallet-open-${theme}.png`) });
    }
    expect(page.metagentErrors).toEqual([]);
  });

  test("empty open positions are hidden and named; the Hidden panel shows them again", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [BOT] });
    await openWallet(page, BOT);
    await expect(cards(page)).toHaveCount(2);
    expect(await pairs(page)).toEqual(["TEST / SOL", "DAMMY / SOL"]);
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    const toggle = inShadow(page, "#metagent-wallet-hide-empty");
    await expect(toggle).toBeChecked();
    await expect(inShadow(page, "#metagent-wallet-empty-count")).toHaveText("(3)");
    await toggle.uncheck();
    await expect(cards(page)).toHaveCount(5);
    await expect(inShadow(page, "#metagent-wallet-empty-count")).toHaveText("");
    await page.keyboard.press("Escape");
    // The setting stays when the filters are cleared, like the tab and the unit
    await inShadow(page, "#metagent-wallet-token").fill("SOL");
    await inShadow(page, "#metagent-wallet-clear-empty").click();
    await expect(cards(page)).toHaveCount(5);
    await expect(inShadow(page, "#metagent-wallet-hide-empty")).not.toBeChecked();
    expect(page.metagentErrors).toEqual([]);
  });

  test("USD / SOL switches every amount; SOL PnL can have the other sign", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(cards(page)).toHaveCount(2);
    const dlmmPnl = cards(page).first().locator(".metagent-wallet-pnl");
    await expect(dlmmPnl).toContainText("+$1.50");
    await expect(dlmmPnl).toHaveClass(/metagent-green/);
    await inShadow(page, ".metagent-wallet-seg-btn[data-unit='sol']").click();
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-unit='sol']")).toHaveAttribute("aria-pressed", "true");
    // Gained in USD, lost in SOL (SOL fell while it was open)
    await expect(dlmmPnl).toContainText("-0.012 SOL");
    await expect(dlmmPnl).toHaveClass(/metagent-red/);
    await expect(cards(page).first().locator(".metagent-wallet-facts")).toHaveText("In 1.70 SOL → now 0.800 SOL · Fees 0.025 SOL · bin 80 · 0.8%");
    // A DAMM v2 row without amount_*_sol fields: its PnL in SOL, its amounts "—"
    await expect(cards(page).nth(1).locator(".metagent-wallet-pnl")).toContainText("-0.020 SOL");
    await expect(cards(page).nth(1).locator(".metagent-wallet-facts")).toContainText("In — → now —");
    await expect(inShadow(page, ".metagent-wallet-note")).toContainText("Some DAMM v2 positions come without SOL amounts");
    // The summary follows: the SOL value is unknown with a DAMM v2 position in it
    await expect(statValues(page).nth(1)).toHaveText("—");
    await inShadow(page, ".metagent-wallet-seg-btn[data-unit='usd']").click();
    await expect(dlmmPnl).toContainText("+$1.50");
  });

  test("Closed: the all-time summary is the APIs' totals, a time range sums its own positions", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    expect((await inShadow(page, ".metagent-wallet-status").allTextContents()).every((t) => t === "Closed")).toBe(true);
    // DLMM 42.5 + DAMM v2 -6; 24 + 3 positions
    await expect(statValues(page).first()).toHaveText("+$36.50");
    await expect(statValues(page).nth(2)).toHaveText("27");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").first()).toContainText("all time");
    // Fees from the closed-pool list's per-pool totals at once, no counting (24 × 3.2 + 3 × 2)
    await expect(statValues(page).nth(1)).toHaveText("$82.80");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(1)).toHaveText("trading fees");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(2)).toHaveText("all time");
    // 24H: the positions closed in it, added up (6 pools × (1.5 − 0.8 + 1.5 + 1.5) − 3 × 2)
    await inShadow(page, ".metagent-wallet-chip[data-range='24h']").click();
    await expect(inShadow(page, ".metagent-wallet-stat-sub").first()).toContainText("24H");
    await expect(statValues(page).first()).toHaveText("+$16.20");
    await expect(statValues(page).nth(1)).toHaveText("$82.80"); // fees: 24 × 3.2 + 3 × 2
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(2)).toHaveText("18 won in USD");
  });

  test("older pages show on click, and a loaded page comes back without a request", async ({ context, page }) => {
    const { calls } = await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    const older = inShadow(page, "button[aria-label='Older positions']");
    await older.click();
    await expect(current(page)).toHaveText("2");
    await expect(cards(page)).toHaveCount(5);
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 5']").click();
    await expect(current(page)).toHaveText("5");
    await older.click();
    await expect(current(page)).toHaveText("6");
    await expect(cards(page)).toHaveCount(2);
    await expect(older).toBeDisabled();
    // List requests only: strategy lookups (events, transactions) of the pages shown may still arrive
    const listCalls = () => calls.filter((c) => c.api !== "rpc" && !c.path.includes("/historical")).length;
    const before = listCalls();
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 1']").click();
    await expect(current(page)).toHaveText("1");
    expect(listCalls(), "page 1 again: no request").toBe(before);
  });

  test("the pager shows only pages with positions and doesn't move", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    const numbers = () => inShadow(page, ".metagent-wallet-pages .metagent-wallet-page").allTextContents();
    const pager = inShadow(page, "#metagent-wallet-pager");
    expect(await numbers()).toEqual(["1", "2", "3", "4", "5"]);
    const widget = inShadow(page, "#metagent-widget");
    const top = async () => Math.round((await pager.boundingBox())?.y || 0);
    const edge = async () => { const p = await pager.boundingBox(); const w = await widget.boundingBox(); return Math.round((w?.y || 0) + (w?.height || 0) - (p?.y || 0) - (p?.height || 0)); };
    await page.waitForTimeout(400); // the slide-in animation
    expect(await edge()).toBe(1); // the widget's 1px border
    const before = await top();
    await inShadow(page, "#metagent-content").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await top()).toBe(before);
    // Page 6 has 2 cards: the list keeps its height, so the pager stays put
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 5']").click();
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 6']").click();
    await expect(current(page)).toHaveText("6");
    await expect(cards(page)).toHaveCount(2);
    expect(await top()).toBe(before);
  });

  test("tokens are hidden from a card or in the Hidden dropdown, and the filter bar never changes height", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    const bar = inShadow(page, "#metagent-wallet-filters");
    const height = async () => Math.round((await bar.boundingBox())?.height || 0);
    const start = await height();
    // The first card is TEST / SOL: its Hide button hides every TEST position
    const hideBtn = cards(page).first().locator(".metagent-wallet-row-hide");
    await expect(hideBtn).toHaveAttribute("aria-label", "Hide TEST positions");
    await expect(hideBtn).toBeVisible(); // a real button, not one that appears on hover
    await hideBtn.click();
    await expect.poll(async () => { const n = await pairs(page); return n.length > 0 && !n.some((p) => p.startsWith("TEST /")); }).toBe(true);
    await expect(inShadow(page, "#metagent-wallet-hide-count")).toHaveText("Hidden · 1");
    expect(await height()).toBe(start);
    // The dropdown: add BONK by ticker
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    await expect(inShadow(page, "#metagent-wallet-hide-panel")).toBeVisible();
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["TEST"]);
    const input = inShadow(page, "#metagent-wallet-hide");
    await expect(input).toBeFocused();
    await input.fill("bonk");
    await input.press("Enter");
    await expect(input).toHaveValue("");
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["TEST", "BONK"]);
    await expect.poll(async () => (await pairs(page)).some((p) => p.startsWith("TEST /") || p.startsWith("BONK /"))).toBe(false);
    for (const more of ["AAA", "BBB", "CCC", "DDD"]) {
      await input.fill(more);
      await input.press("Enter");
    }
    await expect(inShadow(page, ".metagent-wallet-hidden-chip")).toHaveCount(6);
    expect(await height(), "six hidden tokens: the bar is as tall as before").toBe(start);
    // An invalid entry is marked and not added
    await input.fill("<b>");
    await input.press("Enter");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    // × on a chip shows that token again; Escape closes the dropdown and returns to its button
    await inShadow(page, ".metagent-wallet-unhide[aria-label='Show TEST again']").click();
    await expect.poll(async () => (await pairs(page))[0]).toBe("TEST / SOL");
    await page.keyboard.press("Escape");
    await expect(inShadow(page, "#metagent-wallet-hide-panel")).toBeHidden();
    await expect(inShadow(page, "#metagent-wallet-hide-btn")).toBeFocused();
    // Show all: everything shows again
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    await inShadow(page, "#metagent-wallet-unhide-all").click();
    await expect(inShadow(page, "#metagent-wallet-hide-count")).toHaveText("Hidden · 0");
    await expect(cards(page)).toHaveCount(5);
    expect(await height()).toBe(start);
    expect(page.metagentErrors).toEqual([]);
  });

  test("hiding a card from the keyboard leaves the focus on the card that takes its place", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    const third = cards(page).nth(2);
    const label = await third.locator(".metagent-wallet-row-hide").getAttribute("data-label");
    await third.locator(".metagent-wallet-row-hide").focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await pairs(page)).some((p) => p.startsWith(`${label} /`))).toBe(false);
    await expect.poll(() => page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      const card = root.activeElement?.closest(".metagent-wallet-card");
      return [...root.querySelectorAll(".metagent-wallet-card")].indexOf(card);
    })).toBe(2);
  });

  test("collapsed, the wallet window keeps its width", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(cards(page)).toHaveCount(2);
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

  test("the token filter matches the base token only", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    const input = inShadow(page, "#metagent-wallet-token");
    await input.fill("bonk");
    await expect.poll(async () => (await pairs(page)).every((n) => n.startsWith("BONK /")) && (await pairs(page)).length > 0).toBe(true);
    // SOL is the quote of every pool here: no match
    await input.fill("SOL");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No closed positions match these filters");
    await inShadow(page, "#metagent-wallet-clear-empty").click();
    await expect(cards(page)).toHaveCount(5);
    await expect(input).toHaveValue("");
    // An invalid token is marked and not searched
    await input.fill("<b>");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    expect(page.metagentErrors).toEqual([]);
  });

  test("custom dates filter the list; a wrong range is explained; All keeps the tab", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    await inShadow(page, "#metagent-wallet-custom-btn").click();
    await expect(inShadow(page, "#metagent-wallet-custom")).toBeVisible();
    // Opens on the last 7 days, written out as DD.MM.YYYY, with the start date selected for typing over
    const from = inShadow(page, "#metagent-wallet-from");
    const to = inShadow(page, "#metagent-wallet-to");
    await expect(from).toHaveValue(/^\d{2}\.\d{2}\.\d{4}$/);
    await expect(from).toBeFocused();
    const day = (ago) => page.evaluate((n) => { const d = new Date(Date.now() - n * 86400e3); return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`; }, ago);
    const padded = (ago) => page.evaluate((n) => { const d = new Date(Date.now() - n * 86400e3); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; }, ago);
    // Not a real day: named, and the field is marked
    await from.fill("31.02.2026");
    await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom-hint")).toHaveText("The start date isn't a real day. Type it as DD.MM.YYYY.");
    await expect(from).toHaveAttribute("aria-invalid", "true");
    await from.fill(await day(2));
    await to.fill(await day(5));
    await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom-hint")).toHaveText("The start date is after the end date.");
    // Leaving a field writes the day it was read as
    await to.fill(await day(0));
    await to.press("Tab");
    await expect(to).toHaveValue(await padded(0));
    await from.fill(await day(0));
    await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom")).toBeHidden();
    await expect(inShadow(page, "#metagent-wallet-custom-btn")).toHaveAttribute("aria-pressed", "true");
    await inShadow(page, ".metagent-wallet-chip[data-range='all']").click();
    await expect(inShadow(page, "#metagent-wallet-custom-btn")).toHaveAttribute("aria-pressed", "false");
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']")).toHaveAttribute("aria-pressed", "true");
  });

  test("the window keeps one size while loading, loaded and filtered", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP], delayMs: 700 });
    await page.goto(`https://pump.fun/profile/${LP.address}`);
    await expect(inShadow(page, ".metagent-wallet-row-skel").first()).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-progress")).toBeVisible();
    const size = async () => { const b = await inShadow(page, "#metagent-widget").boundingBox(); return [Math.round(b?.width || 0), Math.round(b?.height || 0)]; };
    await page.waitForTimeout(400); // the slide-in animation
    const loading = await size();
    await expect(cards(page)).toHaveCount(2);
    expect(await size()).toEqual(loading);
    await inShadow(page, "#metagent-wallet-token").fill("nothing");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No open positions match these filters");
    expect(await size()).toEqual(loading);
    expect(loading).toEqual([320, 680]);
  });

  test("a short history has one page in the footer, and a wallet without positions says so", async ({ context, page }) => {
    // EMPTY has only its open DLMM and DAMM v2 positions and 3 closed DAMM v2 ones; LP isn't known here
    await mockApis(context, [], { wallets: [EMPTY] });
    await openWallet(page, EMPTY, "solscan.io/account");
    await closedTab(page, 3);
    await expect(inShadow(page, ".metagent-wallet-pages .metagent-wallet-page")).toHaveText(["1"]);
    await expect(inShadow(page, "button[aria-label='Newer positions']")).toBeDisabled();
    await expect(inShadow(page, "button[aria-label='Older positions']")).toBeDisabled();
    await page.evaluate((w) => window.go(`/account/${w}`), LP.address);
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No open Meteora LP positions");
  });

  test("pages cut short by the background read on and are never shown wrong; Keep searching goes on", async ({ context, page, serviceWorker }) => {
    // 40 closed DLMM pools; the 10 oldest moved 10 days back, so a date range on them must first read
    // through the 30 newer pools (30 and more requests: more than one reply's budget allows)
    const makeDeep = (seed) => {
      const w = wallet({ seed, closed: 160 });
      for (const pool of w.dlmmClosed.slice(30)) {
        pool.meta.lastClosedAt -= 10 * 86400;
        for (const r of pool.rows) { r.closedAt -= 10 * 86400; r.createdAt -= 10 * 86400; }
      }
      return w;
    };
    const DEEP = makeDeep("deep");
    // Second wallet so cross-range closedPools cache from DEEP doesn't short-circuit the counting-failure check
    const DEEP2 = makeDeep("deep2");
    await mockApis(context, [], { wallets: [LP, DEEP, DEEP2] });
    // One request per reply: every page arrives cut short first
    await serviceWorker.evaluate(() => { self.MetAgent.bg.WALLET_LP_REQUESTS_PER_REPLY = 1; });

    // The same pages as a complete read, and never an empty "No older positions" on the way
    await openWallet(page, LP);
    await closedTab(page);
    const older = inShadow(page, "button[aria-label='Older positions']");
    for (const [n, count] of [[2, 5], [3, 5], [4, 5], [5, 5], [6, 2]]) {
      await older.click();
      await expect(current(page)).toHaveText(String(n));
      await expect(cards(page)).toHaveCount(count);
      await expect(inShadow(page, ".metagent-wallet-empty")).toHaveCount(0);
    }
    await expect(older).toBeDisabled();

    // Too far for the automatic rounds: the summary's counting reads on and fills the page by itself
    const day = (ago) => page.evaluate((n) => { const d = new Date(Date.now() - n * 86400e3); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; }, ago);
    const deepRange = async (target, from) => {
      await page.evaluate((w) => window.go(`/profile/${w}`), target.address);
      await closedTab(page);
      await inShadow(page, "#metagent-wallet-custom-btn").click();
      await inShadow(page, "#metagent-wallet-from").fill(await day(from));
      await inShadow(page, "#metagent-wallet-to").fill(await day(5));
      await inShadow(page, "#metagent-wallet-apply").click();
    };
    await deepRange(DEEP, 14);
    await expect(cards(page)).toHaveCount(5, { timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-more")).toHaveCount(0);

    // When counting gets no answer (tried again, then given up), it stops, says so, and Keep searching goes on
    await serviceWorker.evaluate(() => {
      const bg = self.MetAgent.bg;
      const history = bg.walletLpHistory;
      bg.walletLpHistory = (req) => (req.countAll ? Promise.reject(new Error("no answer")) : history(req));
    });
    await deepRange(DEEP2, 15);
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("Still searching", { timeout: 15000 });
    // 3 retries, 5s apart
    await expect(inShadow(page, ".metagent-wallet-note").last()).toContainText("stopped counting", { timeout: 30000 });
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(1)).toHaveText("partial");
    await inShadow(page, "#metagent-wallet-more").click();
    await expect(cards(page)).toHaveCount(5, { timeout: 15000 });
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
    await expect(cards(page)).toHaveCount(2);
  });

  test("token names from the API are shown as text, never as markup", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [HOSTILE] });
    await openWallet(page, HOSTILE);
    await closedTab(page, 5);
    await expect(inShadow(page, ".metagent-wallet-pair").filter({ hasText: "<img src=x onerror=alert(1)>" }).first()).toBeVisible();
    await expect(inShadow(page, ".metagent-wallet img")).toHaveCount(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("leaving the wallet page goes back to the token views", async ({ context, page }) => {
    await mockApis(context, [TOKEN], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(cards(page)).toHaveCount(2);
    await page.evaluate((mint) => window.go(`/coin/${mint}`), TOKEN.mint);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-btn-filter")).toBeVisible();
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(Math.round(box?.width || 0)).toBe(290);
  });

  test("keyboard: the cards' buttons and the pager can be reached, with a visible focus ring", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    await inShadow(page, "#metagent-wallet-custom-btn").focus();
    // Clear filters is disabled (nothing filtered), so Tab goes on to the first card's Hide button
    await page.keyboard.press("Tab");
    const focused = () => page.evaluate(() => {
      const el = document.querySelector("metagent-host")?.shadowRoot?.activeElement;
      return el ? { cls: el.className, outline: getComputedStyle(el).outlineStyle } : null;
    });
    expect(await focused()).toEqual({ cls: "metagent-wallet-btn metagent-wallet-row-hide", outline: "solid" });
    await page.keyboard.press("Tab");
    expect(await focused()).toEqual({ cls: "metagent-wallet-btn metagent-wallet-open", outline: "solid" });
    // Older › by keyboard keeps the focus on the pager
    await inShadow(page, "button[aria-label='Older positions']").focus();
    await page.keyboard.press("Enter");
    await expect(current(page)).toHaveText("2");
    expect((await focused())?.cls).toContain("metagent-wallet-page");
  });

  test("keyboard: wallet filter buttons let global MetAgent hotkeys work while inputs shield page shortcuts", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page); // focus sits on the Closed filter button inside #metagent-wallet-filters
    await page.keyboard.press("Alt+M");
    await expect(inShadow(page, "#metagent-widget")).toHaveClass(/metagent-is-collapsed/);
    await page.keyboard.press("Alt+M");
    await expect(inShadow(page, "#metagent-widget")).not.toHaveClass(/metagent-is-collapsed/);

    // Typing inside the token filter input must still shield the host page from "/" shortcuts
    await page.evaluate(() => {
      window.__pageKeys = [];
      window.addEventListener("keydown", (e) => window.__pageKeys.push(e.key));
    });
    const input = inShadow(page, "#metagent-wallet-token");
    await input.focus();
    await page.keyboard.type("/");
    expect(await page.evaluate(() => window.__pageKeys)).toEqual([]);
  });

  test("accessibility: axe on the wallet view (serious + critical)", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    for (const tab of ["open", "closed"]) {
      await inShadow(page, `.metagent-wallet-seg-btn[data-status='${tab}']`).click();
      await expect(cards(page)).toHaveCount(tab === "open" ? 2 : 5);
      await inShadow(page, "#metagent-wallet-hide-btn").click(); // the dropdown open too
      const result = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
      const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${tab} ${v.id}: ${v.nodes.length}`)).toEqual([]);
      await page.keyboard.press("Escape");
    }
  });

  test("@mobile at 375px the wallet view fits the screen without sideways scrolling", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    const overflow = await inShadow(page, "#metagent-content").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const panel = await inShadow(page, "#metagent-wallet-hide-panel").boundingBox();
    expect(panel && panel.x >= 0 && panel.x + panel.width <= 375).toBe(true);
  });

  test("EVM wallet page (BaseScan) renders open positions, ladder rungs, closed coverage note, unit toggle, session-only prefs & passes axe", async ({ context, page, serviceWorker }) => {
    const EVM_W = "0x23805c96b6a53073c28528f2bd41f9668a22cafe";
    const TOK_A = "0x1111111111111111111111111111111111111111";
    const TOK_DUST = "0x2222222222222222222222222222222222222222";
    const USDC_B = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    const WETH_B = "0x4200000000000000000000000000000000000006";
    const POOL_A = "0x5555555555555555555555555555555555555555";
    const POOL_DUST = "0x6666666666666666666666666666666666666666";
    const TX_HASH = "0x" + "aa".repeat(32);

    await mockApis(context, []);
    // Inject a realistic shared-model EVM walletOpenPositions payload via the service worker test hook
    await serviceWorker.evaluate(({ w, tokA, tokDust, usdc, poolA, poolDust, txHash }) => {
      const openLadder = {
        id: `base:v4:${poolA}:ladder`,
        address: poolA,
        chain: "base",
        venue: "delta",
        version: "v4",
        type: "Uniswap V4",
        source: "ladder",
        status: "open",
        inRange: true,
        pool: poolA,
        poolAddress: poolA,
        poolUrl: `https://deltaliquidity.app/base/pools/${tokA}?v4pool=${poolA}`,
        deltaUrl: `https://deltaliquidity.app/base/pools/${tokA}?v4pool=${poolA}`,
        pairName: "TEST / USDC",
        name: "TEST / USDC",
        baseAddr: tokA,
        quoteAddr: usdc,
        baseSymbol: "TEST",
        quoteSymbol: "USDC",
        feeTierPct: 0.3,
        valueUsd: 600,
        unclaimedUsd: 12.5,
        baseAmount: 200,
        quoteAmount: 200,
        unclaimedBase: 4,
        unclaimedQuote: 4.5,
        rungCount: 4,
        shape: "Curve",
        downPct: -8.5,
        upPct: 9.2,
        nowPct: 48,
        bars: [
          { h: 35, side: "quote", quoteShare: 100 },
          { h: 100, side: "mixed", quoteShare: 50 },
          { h: 95, side: "base", quoteShare: 0 },
          { h: 35, side: "base", quoteShare: 0 },
        ],
        tokens: {
          base: { address: tokA, symbol: "TEST", amount: 200 },
          quote: { address: usdc, symbol: "USDC", amount: 200 },
          name: "TEST / USDC",
        },
        value: { usd: 600, native: 0.2, depositUsd: null, depositNative: null, withdrawUsd: null, withdrawNative: null, feesUsd: 12.5, feesNative: 0.00416, unclaimedBase: 4, unclaimedQuote: 4.5 },
        pnl: null,
        range: {
          kind: "rungs", downPct: -8.5, upPct: 9.2, nowPct: 48, shape: "Curve", rungCount: 4, source: "ladder", feeTierPct: 0.3,
          bars: [
            { h: 35, side: "quote", quoteShare: 100 },
            { h: 100, side: "mixed", quoteShare: 50 },
            { h: 95, side: "base", quoteShare: 0 },
            { h: 35, side: "base", quoteShare: 0 },
          ],
        },
      };
      const dustPos = {
        id: `base:v3:${poolDust}:direct`,
        address: poolDust,
        chain: "base",
        venue: "delta",
        version: "v3",
        type: "Uniswap V3",
        source: "direct",
        status: "open",
        inRange: false,
        pool: poolDust,
        poolAddress: poolDust,
        poolUrl: `https://deltaliquidity.app/base/pools/${tokDust}?pool=${poolDust}`,
        deltaUrl: `https://deltaliquidity.app/base/pools/${tokDust}?pool=${poolDust}`,
        pairName: "DUST / USDC",
        name: "DUST / USDC",
        baseAddr: tokDust,
        quoteAddr: usdc,
        baseSymbol: "DUST",
        quoteSymbol: "USDC",
        feeTierPct: 1,
        valueUsd: 0.25,
        unclaimedUsd: 0,
        baseAmount: 1,
        quoteAmount: 0,
        rungCount: 1,
        shape: null,
        downPct: -20,
        upPct: -5,
        nowPct: 100,
        bars: [],
        tokens: {
          base: { address: tokDust, symbol: "DUST", amount: 1 },
          quote: { address: usdc, symbol: "USDC", amount: 0 },
          name: "DUST / USDC",
        },
        value: { usd: 0.25, native: 0.00008, depositUsd: null, depositNative: null, withdrawUsd: null, withdrawNative: null, feesUsd: 0, feesNative: 0 },
        pnl: null,
        range: { kind: "rungs", downPct: -20, upPct: -5, nowPct: 100, shape: null, rungCount: 1, source: "direct", feeTierPct: 1, bars: [] },
      };
      const closedEvt = {
        id: `base:v3:${poolA}:${txHash}`,
        address: poolA,
        chain: "base",
        venue: "delta",
        version: "v3",
        type: "Uniswap V3",
        source: "ladder",
        status: "closed",
        eventKind: "closed",
        inRange: null,
        pool: poolA,
        poolAddress: poolA,
        poolUrl: `https://deltaliquidity.app/base/pools/${tokA}?pool=${poolA}`,
        deltaUrl: `https://deltaliquidity.app/base/pools/${tokA}?pool=${poolA}`,
        pairName: "TEST / USDC",
        name: "TEST / USDC",
        baseAddr: tokA,
        quoteAddr: usdc,
        baseSymbol: "TEST",
        quoteSymbol: "USDC",
        feeTierPct: 0.3,
        txHash,
        blockNumber: 61472752,
        rungCount: 2,
        baseAmount: 50,
        quoteAmount: 100,
        feeBase: 0,
        feeQuote: 3.5,
        withdrawnUsd: 200,
        feesUsd: 3.5,
        valueUsd: 203.5,
        tokens: {
          base: { address: tokA, symbol: "TEST", amount: 50 },
          quote: { address: usdc, symbol: "USDC", amount: 100 },
          name: "TEST / USDC",
        },
        value: { usd: 203.5, native: 0.0678, depositUsd: null, depositNative: null, withdrawUsd: 200, withdrawNative: 0.0666, feesUsd: 3.5, feesNative: 0.00116, feeBase: 0, feeQuote: 3.5 },
        pnl: null,
        range: { kind: "rungs", downPct: null, upPct: null, nowPct: null, bars: [], shape: null, rungCount: 2, source: "ladder", feeTierPct: 0.3 },
      };
      self.MetAgent.bg.walletOpenPositions = async (_wallet, { chain = "all" } = {}) => ({
        wallet: w,
        chain,
        positions: [openLadder, dustPos],
        recentClosed: [closedEvt],
        chainNativePrices: { base: 3000 },
        summary: {
          totalUsd: 600.25, totalUnclaimedUsd: 12.5, positionCount: 2, rungCount: 5,
          inRangeCount: 1, outOfRangeCount: 1, closedCount: 1, closedWithdrawnUsd: 200, closedFeesUsd: 3.5,
        },
        coverage: {
          kind: "blocks",
          label: "last 180,000 blocks (~4d)",
          blocks: 180000,
          text: "Closed events cover the last 180,000 blocks (~4d) on Base, valued at current prices.",
        },
        walletView: {
          chain,
          address: w,
          positions: [openLadder, dustPos, closedEvt],
          totals: { totalUsd: 600.25, totalUnclaimedUsd: 12.5, positionCount: 2 },
          coverage: { kind: "blocks", label: "last 180,000 blocks (~4d)", text: "Closed events cover the last 180,000 blocks (~4d) on Base, valued at current prices." },
        },
        chainsScanned: chain === "all" ? ["robinhood", "base", "bsc", "arc", "elysium"] : [chain],
        partialLogs: true,
        scannedAt: Date.now(),
      });
    }, { w: EVM_W, tokA: TOK_A, tokDust: TOK_DUST, usdc: USDC_B, weth: WETH_B, poolA: POOL_A, poolDust: POOL_DUST, txHash: TX_HASH });

    await page.goto(`https://basescan.org/address/${EVM_W}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-wallet")).toBeVisible();
    await expect(cards(page)).toHaveCount(2);
    expect(await pairs(page)).toEqual(["TEST / USDC", "DUST / USDC"]);

    // Shared summary shows "—" for unavailable EVM PnL, live open value & in-range count
    await expect(statValues(page).nth(0)).toHaveText("—");
    await expect(statValues(page).nth(1)).toHaveText("$600.25");
    await expect(statValues(page).nth(2)).toHaveText("1/2");

    // Multi-rung ladder renders the shared bin/rung chart + strategy pill + zero-referral Delta link
    const firstCard = cards(page).first();
    await expect(firstCard.locator(".metagent-type-badge")).toHaveText("Uni V4");
    await expect(firstCard.locator(".metagent-wallet-strategy")).toHaveText("Curve");
    await expect(firstCard.locator(".metagent-wallet-bin")).toHaveCount(4);
    const deltaHref = await firstCard.locator(".metagent-wallet-open").getAttribute("href");
    expect(deltaHref).toContain("https://deltaliquidity.app/base/pools/");
    expect(deltaHref).not.toContain("referral");

    // Unit toggle switches to ETH (Base native symbol)
    const nativeBtn = inShadow(page, ".metagent-wallet-seg-btn[data-unit='native']");
    await expect(nativeBtn).toHaveText("ETH");
    await nativeBtn.click();
    await expect(firstCard.locator(".metagent-wallet-pnl")).toContainText("0.2000 ETH");

    // Hide dust (<$1) filters out the $0.25 position (session-only)
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    await inShadow(page, "#metagent-wallet-hide-empty").check();
    await expect(cards(page)).toHaveCount(1);
    await page.keyboard.press("Escape");

    // Closed tab shows closed event, Realized: —, tx link, and honest block-window coverage note
    await inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']").click();
    await expect(cards(page)).toHaveCount(1);
    await expect(statValues(page).nth(0)).toHaveText("—");
    await expect(inShadow(page, ".metagent-wallet-tx-link")).toContainText("Tx 0xaa");
    await expect(inShadow(page, ".metagent-wallet-note")).toContainText("last 180,000 blocks");

    // Session-only guarantee: no wallet preference key was persisted in storage.local
    const stored = await storageGet(serviceWorker, null);
    expect(Object.keys(stored).filter((k) => k.includes("wallet"))).toEqual([]);

    // Axe accessibility check on both tabs
    for (const tab of ["open", "closed"]) {
      await inShadow(page, `.metagent-wallet-seg-btn[data-status='${tab}']`).click();
      const result = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
      const bad = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${tab} ${v.id}: ${v.nodes.length}`)).toEqual([]);
    }
    expect(page.metagentErrors).toEqual([]);
  });

  test("EVM wallet chain chips respect the chain allowlist", async ({ context, page, serviceWorker }) => {
    const EVM_W = "0x23805c96b6a53073c28528f2bd41f9668a22cafe";
    await mockApis(context, []);
    await storageSet(serviceWorker, {
      metagent_enabled_chains: { solana: true, robinhood: true, base: false, bsc: true, arc: true, elysium: true },
    });
    await serviceWorker.evaluate(() => {
      self.MetAgent.bg.walletOpenPositions = async (wallet, { chain = "all" } = {}) => ({
        wallet, chain, positions: [], recentClosed: [], chainNativePrices: {},
        summary: { totalUsd: null, totalUnclaimedUsd: null, positionCount: 0, rungCount: 0, inRangeCount: 0, outOfRangeCount: 0, closedCount: 0, closedWithdrawnUsd: null, closedFeesUsd: null },
        coverage: { kind: "blocks", label: "last N blocks", text: "Closed events cover recent blocks." },
        walletView: { chain, address: wallet, positions: [], totals: {}, coverage: { kind: "blocks", label: "last N blocks", text: "Closed events cover recent blocks." } },
        chainsScanned: ["robinhood", "bsc", "arc", "elysium"],
        partialLogs: false,
        scannedAt: Date.now(),
      });
    });

    await page.goto(`https://debank.com/profile/${EVM_W}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-wallet")).toBeVisible();
    const chips = await inShadow(page, "#metagent-wallet-chains .metagent-wallet-chip").allTextContents();
    expect(chips).toEqual(["All", "RH", "BNB", "ARC", "ELY"]);
    expect(chips).not.toContain("BASE");
    expect(page.metagentErrors).toEqual([]);
  });
});
