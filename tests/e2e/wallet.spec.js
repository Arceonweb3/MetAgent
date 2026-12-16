// @ts-check
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, wallet, mockApis, inShadow, waitForWidget, address } from "./fixtures.js";

const LP = wallet({ seed: "lp", symbols: ["TEST", "BONK"] });
const EMPTY = wallet({ seed: "empty", closed: 0 });
const BOT = wallet({ seed: "bot", closed: 4, empty: 3 });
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
  test("open cards, bin chart, USD/SOL switch, collapse width, shot, axe & leaving to token view", async ({ context, page }, testInfo) => {
    await mockApis(context, [TOKEN], { wallets: [LP] });
    await openWallet(page, LP);
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='open']")).toHaveAttribute("aria-pressed", "true");
    await expect(cards(page)).toHaveCount(2);
    expect(await pairs(page)).toEqual(["TEST / SOL", "DAMMY / SOL"]);

    const dlmm = cards(page).first();
    await expect(dlmm.locator(".metagent-wallet-status")).toHaveText("In range");
    await expect(dlmm.locator(".metagent-wallet-strategy")).toHaveText("Spot");
    await expect(dlmm.locator(".metagent-wallet-range-down")).toHaveText("↓ −7.7%");
    await expect(dlmm.locator(".metagent-wallet-range-up")).toHaveText("↑ +8.3%");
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
    await expect(dlmm.locator(".metagent-wallet-open")).toHaveAttribute("href", /^https:\/\/app\.meteora\.ag\/dlmm\//);
    await expect(dlmm.locator(".metagent-wallet-open")).toHaveAttribute("target", "_blank");
    await expect(cards(page).nth(1).locator(".metagent-wallet-strategy")).toHaveCount(0);
    await expect(cards(page).nth(1).locator(".metagent-wallet-range")).toContainText("— (DAMM v2)");
    await expect(cards(page).nth(1).locator(".metagent-wallet-chart")).toHaveText("No bins in DAMM v2");
    await expect(inShadow(page, ".metagent-wallet-list [title]")).toHaveCount(0);
    await expect(statValues(page)).toHaveText(["+$2.00", "$220.00", "1/1"]);
    await expect(inShadow(page, ".metagent-wallet-addr-text")).toHaveText(`${LP.address.slice(0, 4)}...${LP.address.slice(-4)}`);
    await expect(inShadow(page, "#metagent-btn-filter")).toBeHidden();

    // Screenshot & collapse width check
    await page.waitForTimeout(400);
    const widget = inShadow(page, "#metagent-widget");
    await widget.screenshot({ path: testInfo.outputPath("wallet-open.png") });
    const openBox = await widget.boundingBox();
    expect(Math.round(openBox?.width || 0)).toBe(320);
    await page.keyboard.press("Alt+M");
    await expect(widget).toHaveClass(/metagent-is-collapsed/);
    const folded = await widget.boundingBox();
    expect(Math.round(folded?.width || 0)).toBe(320);
    expect(Math.round(folded?.height || 0)).toBe(34);
    await page.keyboard.press("Alt+M");
    await expect(widget).not.toHaveClass(/metagent-is-collapsed/);

    // USD / SOL unit toggle
    const dlmmPnl = dlmm.locator(".metagent-wallet-pnl");
    await expect(dlmmPnl).toContainText("+$1.50");
    await expect(dlmmPnl).toHaveClass(/metagent-green/);
    await inShadow(page, ".metagent-wallet-seg-btn[data-unit='sol']").click();
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-unit='sol']")).toHaveAttribute("aria-pressed", "true");
    await expect(dlmmPnl).toContainText("-0.012 SOL");
    await expect(dlmmPnl).toHaveClass(/metagent-red/);
    await expect(dlmm.locator(".metagent-wallet-facts")).toHaveText("In 1.70 SOL → now 0.800 SOL · Fees 0.025 SOL · bin 80 · 0.8%");
    await expect(cards(page).nth(1).locator(".metagent-wallet-pnl")).toContainText("-0.020 SOL");
    await expect(cards(page).nth(1).locator(".metagent-wallet-facts")).toContainText("In — → now —");
    await expect(inShadow(page, ".metagent-wallet-note")).toContainText("Some DAMM v2 positions come without SOL amounts");
    await expect(statValues(page).nth(1)).toHaveText("—");
    await inShadow(page, ".metagent-wallet-seg-btn[data-unit='usd']").click();
    await expect(dlmmPnl).toContainText("+$1.50");

    // Axe open & closed + hide dropdown open
    for (const tab of ["open", "closed"]) {
      await inShadow(page, `.metagent-wallet-seg-btn[data-status='${tab}']`).click();
      await expect(cards(page)).toHaveCount(tab === "open" ? 2 : 5);
      await inShadow(page, "#metagent-wallet-hide-btn").click();
      const res = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(res.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${tab} ${v.id}:${v.nodes.length}`)).toEqual([]);
      await page.keyboard.press("Escape");
    }

    // Leaving wallet page restores token view (290px)
    await page.evaluate((mint) => window.go(`/coin/${mint}`), TOKEN.mint);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0);
    await expect(inShadow(page, "#metagent-btn-filter")).toBeVisible();
    expect(Math.round((await widget.boundingBox())?.width || 0)).toBe(290);
    expect(page.metagentErrors).toEqual([]);
  });

  test("pump.fun named profile header matching & ignores wrong profile", async ({ context, page }) => {
    const hdr = (u, a) => `<div data-testid="profile-identity-column"><div data-testid="profile-banner"></div><div><div><div data-testid="profile-avatar-decorated"><button type="button" data-testid="profile-avatar-lightbox-trigger"><img alt="Profilbild von ${a}" width="96" height="96"></button></div></div><div><h1>${u}</h1></div></div></div>`;
    await mockApis(context, [], { wallets: [LP] });
    await page.goto("https://pump.fun/profile/someuser");
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0);
    await page.evaluate((html) => document.body.insertAdjacentHTML("afterbegin", html), hdr("someuser", LP.address));
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-wallet-addr-text")).toHaveText(`${LP.address.slice(0, 4)}...${LP.address.slice(-4)}`);
    await expect(cards(page)).toHaveCount(2);

    await page.goto("https://pump.fun/profile/someuser");
    await page.evaluate((html) => document.body.insertAdjacentHTML("afterbegin", html), hdr("otheruser", LP.address));
    await page.waitForTimeout(1500);
    await expect(inShadow(page, ".metagent-wallet")).toHaveCount(0);
  });

  test("Closed: summary, 24h range, pagination cache, fixed pager, keyboard Tab & Alt+M/input guard", async ({ context, page }) => {
    const { calls } = await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    expect((await inShadow(page, ".metagent-wallet-status").allTextContents()).every((t) => t === "Closed")).toBe(true);
    await expect(statValues(page).first()).toHaveText("+$36.50");
    await expect(statValues(page).nth(1)).toHaveText("$82.80");
    await expect(statValues(page).nth(2)).toHaveText("27");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").first()).toContainText("all time");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(1)).toHaveText("trading fees");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(2)).toHaveText("all time");

    await inShadow(page, ".metagent-wallet-chip[data-range='24h']").click();
    await expect(inShadow(page, ".metagent-wallet-stat-sub").first()).toContainText("24H");
    await expect(statValues(page).first()).toHaveText("+$16.20");
    await expect(statValues(page).nth(1)).toHaveText("$82.80");
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(2)).toHaveText("18 won in USD");
    await inShadow(page, ".metagent-wallet-chip[data-range='all']").click();

    // Fixed pager geometry + scroll invariance + pagination & page 1 cache
    const pager = inShadow(page, "#metagent-wallet-pager"), widget = inShadow(page, "#metagent-widget");
    expect(await inShadow(page, ".metagent-wallet-pages .metagent-wallet-page").allTextContents()).toEqual(["1", "2", "3", "4", "5"]);
    const top = async () => Math.round((await pager.boundingBox())?.y || 0);
    const edge = async () => { const p = await pager.boundingBox(), w = await widget.boundingBox(); return Math.round((w?.y || 0) + (w?.height || 0) - (p?.y || 0) - (p?.height || 0)); };
    await page.waitForTimeout(400);
    expect(await edge()).toBe(1);
    const before = await top();
    await inShadow(page, "#metagent-content").evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await top()).toBe(before);

    const older = inShadow(page, "button[aria-label='Older positions']");
    await older.click(); await expect(current(page)).toHaveText("2"); await expect(cards(page)).toHaveCount(5);
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 5']").click(); await expect(current(page)).toHaveText("5");
    await older.click(); await expect(current(page)).toHaveText("6"); await expect(cards(page)).toHaveCount(2);
    await expect(older).toBeDisabled();
    expect(await top()).toBe(before);

    const listCalls = () => calls.filter((c) => c.api !== "rpc" && !c.path.includes("/historical")).length;
    const reqsBefore = listCalls();
    await inShadow(page, ".metagent-wallet-page[aria-label='Page 1']").click();
    await expect(current(page)).toHaveText("1");
    expect(listCalls()).toBe(reqsBefore);

    // Keyboard navigation on cards/pager + Alt+M & "/" input shielding
    await inShadow(page, "#metagent-wallet-custom-btn").focus();
    await page.keyboard.press("Tab");
    const focused = () => page.evaluate(() => { const el = document.querySelector("metagent-host")?.shadowRoot?.activeElement; return el ? { cls: el.className, outline: getComputedStyle(el).outlineStyle } : null; });
    expect(await focused()).toEqual({ cls: "metagent-wallet-btn metagent-wallet-row-hide", outline: "solid" });
    await page.keyboard.press("Tab");
    expect(await focused()).toEqual({ cls: "metagent-wallet-btn metagent-wallet-open", outline: "solid" });
    await inShadow(page, "button[aria-label='Older positions']").focus();
    await page.keyboard.press("Enter");
    await expect(current(page)).toHaveText("2");
    expect((await focused())?.cls).toContain("metagent-wallet-page");
    await page.keyboard.press("Alt+M"); await expect(widget).toHaveClass(/metagent-is-collapsed/);
    await page.keyboard.press("Alt+M"); await expect(widget).not.toHaveClass(/metagent-is-collapsed/);
    await page.evaluate(() => { window.__pageKeys = []; window.addEventListener("keydown", (e) => window.__pageKeys.push(e.key)); });
    await inShadow(page, "#metagent-wallet-token").focus();
    await page.keyboard.type("/");
    expect(await page.evaluate(() => window.__pageKeys)).toEqual([]);
  });

  test("empty open toggle, base-only token filter & custom dates", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [BOT, LP] });
    await openWallet(page, BOT);
    await expect(cards(page)).toHaveCount(2);
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    const toggle = inShadow(page, "#metagent-wallet-hide-empty");
    await expect(toggle).toBeChecked();
    await expect(inShadow(page, "#metagent-wallet-empty-count")).toHaveText("(3)");
    await toggle.uncheck();
    await expect(cards(page)).toHaveCount(5);
    await expect(inShadow(page, "#metagent-wallet-empty-count")).toHaveText("");
    await page.keyboard.press("Escape");
    await inShadow(page, "#metagent-wallet-token").fill("SOL");
    await inShadow(page, "#metagent-wallet-clear-empty").click();
    await expect(cards(page)).toHaveCount(5);
    await expect(toggle).not.toBeChecked();

    await openWallet(page, LP);
    await closedTab(page);
    const tokInp = inShadow(page, "#metagent-wallet-token");
    await tokInp.fill("bonk");
    await expect.poll(async () => { const n = await pairs(page); return n.length > 0 && n.every((p) => p.startsWith("BONK /")); }).toBe(true);
    await tokInp.fill("SOL");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No closed positions match these filters");
    await inShadow(page, "#metagent-wallet-clear-empty").click();
    await expect(cards(page)).toHaveCount(5);
    await tokInp.fill("<b>");
    await expect(tokInp).toHaveAttribute("aria-invalid", "true");

    await inShadow(page, "#metagent-wallet-custom-btn").click();
    const from = inShadow(page, "#metagent-wallet-from"), to = inShadow(page, "#metagent-wallet-to");
    await expect(from).toHaveValue(/^\d{2}\.\d{2}\.\d{4}$/);
    await expect(from).toBeFocused();
    const fmt = (ago, pad) => page.evaluate(([n, p]) => { const d = new Date(Date.now() - n * 86400e3), f = (v) => p ? String(v).padStart(2, "0") : String(v); return `${f(d.getDate())}.${f(d.getMonth() + 1)}.${d.getFullYear()}`; }, [ago, pad]);
    await from.fill("31.02.2026"); await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom-hint")).toHaveText("The start date isn't a real day. Type it as DD.MM.YYYY.");
    await expect(from).toHaveAttribute("aria-invalid", "true");
    await from.fill(await fmt(2, false)); await to.fill(await fmt(5, false)); await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom-hint")).toHaveText("The start date is after the end date.");
    await to.fill(await fmt(0, false)); await to.press("Tab"); await expect(to).toHaveValue(await fmt(0, true));
    await from.fill(await fmt(0, false)); await inShadow(page, "#metagent-wallet-apply").click();
    await expect(inShadow(page, "#metagent-wallet-custom")).toBeHidden();
    await expect(inShadow(page, "#metagent-wallet-custom-btn")).toHaveAttribute("aria-pressed", "true");
    await inShadow(page, ".metagent-wallet-chip[data-range='all']").click();
    await expect(inShadow(page, "#metagent-wallet-custom-btn")).toHaveAttribute("aria-pressed", "false");
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']")).toHaveAttribute("aria-pressed", "true");
    expect(page.metagentErrors).toEqual([]);
  });

  test("hide dropdown, 6 chips constant height & keyboard focus preservation", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    const bar = inShadow(page, "#metagent-wallet-filters"), height = async () => Math.round((await bar.boundingBox())?.height || 0);
    const start = await height();
    const hideBtn = cards(page).first().locator(".metagent-wallet-row-hide");
    await expect(hideBtn).toHaveAttribute("aria-label", "Hide TEST positions");
    await expect(hideBtn).toBeVisible();
    await hideBtn.click();
    await expect.poll(async () => { const n = await pairs(page); return n.length > 0 && !n.some((p) => p.startsWith("TEST /")); }).toBe(true);
    await expect(inShadow(page, "#metagent-wallet-hide-count")).toHaveText("Hidden · 1");
    expect(await height()).toBe(start);

    await inShadow(page, "#metagent-wallet-hide-btn").click();
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["TEST"]);
    const hideInp = inShadow(page, "#metagent-wallet-hide");
    await expect(hideInp).toBeFocused();
    await hideInp.fill("bonk"); await hideInp.press("Enter");
    await expect(hideInp).toHaveValue("");
    await expect(inShadow(page, ".metagent-wallet-hidden-label")).toHaveText(["TEST", "BONK"]);
    for (const more of ["AAA", "BBB", "CCC", "DDD"]) { await hideInp.fill(more); await hideInp.press("Enter"); }
    await expect(inShadow(page, ".metagent-wallet-hidden-chip")).toHaveCount(6);
    expect(await height()).toBe(start);
    await hideInp.fill("<b>"); await hideInp.press("Enter");
    await expect(hideInp).toHaveAttribute("aria-invalid", "true");
    await inShadow(page, ".metagent-wallet-unhide[aria-label='Show TEST again']").click();
    await expect.poll(async () => (await pairs(page))[0]).toBe("TEST / SOL");
    await page.keyboard.press("Escape");
    await expect(inShadow(page, "#metagent-wallet-hide-panel")).toBeHidden();
    await expect(inShadow(page, "#metagent-wallet-hide-btn")).toBeFocused();
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    await inShadow(page, "#metagent-wallet-unhide-all").click();
    await expect(inShadow(page, "#metagent-wallet-hide-count")).toHaveText("Hidden · 0");
    await expect(cards(page)).toHaveCount(5);

    const third = cards(page).nth(2), lbl = await third.locator(".metagent-wallet-row-hide").getAttribute("data-label");
    await third.locator(".metagent-wallet-row-hide").focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await pairs(page)).some((p) => p.startsWith(`${lbl} /`))).toBe(false);
    await expect.poll(() => page.evaluate(() => { const r = document.querySelector("metagent-host").shadowRoot; return [...r.querySelectorAll(".metagent-wallet-card")].indexOf(r.activeElement?.closest(".metagent-wallet-card")); })).toBe(2);
    expect(page.metagentErrors).toEqual([]);
  });

  test("RPC fallback, size stability, short/empty wallet, 503 Retry, XSS & deep readOn/Keep searching", async ({ context, page, serviceWorker }) => {
    // RPC down range-bar fallback + card height 136 vs closed 102; also slow delayMs stability [320, 680]
    await mockApis(context, [], { wallets: [LP], fail: { rpc: true }, delayMs: 700 });
    await page.goto(`https://pump.fun/profile/${LP.address}`);
    await expect(inShadow(page, ".metagent-wallet-row-skel").first()).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-progress")).toBeVisible();
    await page.waitForTimeout(400);
    const size = async () => { const b = await inShadow(page, "#metagent-widget").boundingBox(); return [Math.round(b?.width || 0), Math.round(b?.height || 0)]; };
    const loadingSize = await size();
    await expect(cards(page)).toHaveCount(2);
    expect(loadingSize).toEqual([320, 680]);
    expect(await size()).toEqual(loadingSize);
    const dlmm = cards(page).first();
    await expect(dlmm.locator(".metagent-wallet-range-bar")).toBeVisible();
    await expect(dlmm.locator(".metagent-wallet-bin")).toHaveCount(0);
    expect(Math.round((await dlmm.boundingBox())?.height || 0)).toBe(136);
    await inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']").click();
    await expect(inShadow(page, ".metagent-wallet-list[data-status='closed']")).toHaveAttribute("aria-busy", "false");
    await expect(cards(page).first().locator(".metagent-wallet-chart")).toHaveCount(0);
    await expect.poll(async () => Math.round((await cards(page).first().boundingBox())?.height || 0)).toBe(102);

    // Short history on solscan & empty wallet + hostile XSS symbol rendered as text
    await mockApis(context, [], { wallets: [EMPTY, HOSTILE] });
    await openWallet(page, EMPTY, "solscan.io/account");
    await closedTab(page, 3);
    await expect(inShadow(page, ".metagent-wallet-pages .metagent-wallet-page")).toHaveText(["1"]);
    await expect(inShadow(page, "button[aria-label='Newer positions']")).toBeDisabled();
    await expect(inShadow(page, "button[aria-label='Older positions']")).toBeDisabled();
    await page.evaluate((w) => window.go(`/account/${w}`), address("wallet-none"));
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("No open Meteora LP positions");

    await openWallet(page, HOSTILE);
    await closedTab(page, 5);
    await expect(inShadow(page, ".metagent-wallet-pair").filter({ hasText: "<img src=x onerror=alert(1)>" }).first()).toBeVisible();
    await expect(inShadow(page, ".metagent-wallet img")).toHaveCount(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("gmgn.ai 503 Retry recovery & deep readOn/Keep searching", async ({ context, page, serviceWorker }) => {
    const opts = { wallets: [LP], fail: { meteora: 503 } };
    await mockApis(context, [], opts);
    await openWallet(page, LP, "gmgn.ai/sol/address");
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("Couldn't load the LP history");
    opts.fail = {};
    await inShadow(page, "#metagent-wallet-retry").click();
    await expect(cards(page)).toHaveCount(2);
    const makeDeep = (seed) => {
      const w = wallet({ seed, closed: 160 });
      for (const p of w.dlmmClosed.slice(30)) { p.meta.lastClosedAt -= 10 * 86400; for (const r of p.rows) { r.closedAt -= 10 * 86400; r.createdAt -= 10 * 86400; } }
      return w;
    };
    const DEEP = makeDeep("deep"), DEEP2 = makeDeep("deep2");
    await mockApis(context, [], { wallets: [LP, DEEP, DEEP2] });
    await serviceWorker.evaluate(() => { self.MetAgent.bg.WALLET_LP_REQUESTS_PER_REPLY = 1; });
    await openWallet(page, LP);
    await closedTab(page);
    const older = inShadow(page, "button[aria-label='Older positions']");
    for (const [n, c] of [[2, 5], [3, 5], [4, 5], [5, 5], [6, 2]]) {
      await older.click(); await expect(current(page)).toHaveText(String(n)); await expect(cards(page)).toHaveCount(c);
      await expect(inShadow(page, ".metagent-wallet-empty")).toHaveCount(0);
    }
    await expect(older).toBeDisabled();

    const day = (ago) => page.evaluate((n) => { const d = new Date(Date.now() - n * 86400e3); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`; }, ago);
    const deepRange = async (target, fromAgo) => {
      await page.evaluate((w) => window.go(`/profile/${w}`), target.address);
      await closedTab(page);
      await inShadow(page, "#metagent-wallet-custom-btn").click();
      await inShadow(page, "#metagent-wallet-from").fill(await day(fromAgo));
      await inShadow(page, "#metagent-wallet-to").fill(await day(5));
      await inShadow(page, "#metagent-wallet-apply").click();
    };
    await deepRange(DEEP, 14);
    await expect(cards(page)).toHaveCount(5, { timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-more")).toHaveCount(0);
    await expect(cards(page).first().locator(".metagent-wallet-strategy")).toHaveText("Bid-Ask", { timeout: 10000 });

    await serviceWorker.evaluate(() => { const bg = self.MetAgent.bg; bg.WALLET_LP_REQUESTS_PER_REPLY = 3; const h = bg.walletLpHistory; bg.walletLpHistory = (req) => (req.countAll ? Promise.reject(new Error("no answer")) : h(req)); });
    await deepRange(DEEP2, 15);
    await expect(inShadow(page, ".metagent-wallet-empty-title")).toHaveText("Still searching", { timeout: 15000 });
    await expect(inShadow(page, ".metagent-wallet-note").last()).toContainText("stopped counting", { timeout: 30000 });
    await expect(inShadow(page, ".metagent-wallet-stat-sub").nth(1)).toHaveText("partial");
    await inShadow(page, "#metagent-wallet-more").click();
    await expect(cards(page)).toHaveCount(5, { timeout: 15000 });
    await expect(inShadow(page, "#metagent-wallet-more")).toHaveCount(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("@mobile at 375px fits screen & hide dropdown without horizontal scroll", async ({ context, page }) => {
    await mockApis(context, [], { wallets: [LP] });
    await openWallet(page, LP);
    await closedTab(page);
    await inShadow(page, "#metagent-wallet-hide-btn").click();
    const box = await inShadow(page, "#metagent-widget").boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 375).toBe(true);
    expect(await inShadow(page, "#metagent-content").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const panel = await inShadow(page, "#metagent-wallet-hide-panel").boundingBox();
    expect(panel && panel.x >= 0 && panel.x + panel.width <= 375).toBe(true);
  });

  test("DLMM Pro open & closed positions render badge, bars without RPC, strategy, tick facts & totals", async ({ context, page }) => {
    const proMint = address("wpro:mint"), proPool = address("wpro:pool"), proOpenPos = address("wpro:open"), proClosedPos = address("wpro:closed");
    const now = Math.floor(Date.now() / 1000);
    const PRO_W = wallet({
      seed: "pro-wallet", closed: 0,
      proInfo: {
        [proPool]: {
          address: proPool,
          token_x: { address: proMint, symbol: "PROS" },
          token_y: { address: "So11111111111111111111111111111111111111112", symbol: "SOL" },
          pool_config: { tick_spacing: 10, base_fee_pct: 0.25 },
          current_price: 1.05, tick_current_id: 0,
        },
      },
      proOpen: [{
        meta: { pool_address: proPool, token_x: proMint, token_y: "So11111111111111111111111111111111111111112", pool: { tick_spacing: 10, base_fee_pct: 0.25, pool_price: 1.05, tick_current_id: 0 } },
        rows: [{
          position_address: proOpenPos, is_closed: false, out_of_range: false, created_at: now - 600,
          pnl_usd: "6.0", pnl_pct_change: "2.0", pnl_sol: "0.04", pnl_sol_pct_change: "2.0", fee_per_tvl_24h: "0.5",
          all_time_deposits: { total: { usd: "300", sol: "2" } }, all_time_withdrawals: { total: { usd: "0", sol: "0" } }, all_time_fees: { total: { usd: "3", sol: "0.02" } },
          unrealized_pnl: { balances: 306, balances_sol: 2.04, balance_token_x: { amount: 150, usd: 150, amount_sol: 1 }, balance_token_y: { amount: 1, usd: 156, amount_sol: 1.04 }, unclaimed_fee_token_x: { amount: 0.5, usd: 0.5, amount_sol: 0.003 } },
          current_ranges: [{ lower_tick_id: -50, upper_tick_id: 50, min_price: "1", max_price: "1.1", liquidity: "1000" }],
        }],
      }],
      proClosed: [{
        meta: { pool_address: proPool, last_activity_at: now - 1800, token_x: proMint, token_y: "So11111111111111111111111111111111111111112", positions_closed: 1, pnl_usd: "4.0", pnl_sol: "0.03", all_time_deposits: { total: { usd: "200", sol: "1.3" } }, all_time_fees: { total: { usd: "2", sol: "0.013" } }, pool: { tick_spacing: 10, base_fee_pct: 0.25 } },
        rows: [{
          position_address: proClosedPos, is_closed: true, out_of_range: false, created_at: now - 3600, closed_at: now - 1800,
          pnl_usd: "4.0", pnl_pct_change: "2.0", pnl_sol: "0.03", pnl_sol_pct_change: "2.0",
          all_time_deposits: { total: { usd: "200", sol: "1.3" } }, all_time_withdrawals: { total: { usd: "202", sol: "1.31" } }, all_time_fees: { total: { usd: "2", sol: "0.013" } },
          opening_ranges: [{ lower_tick_id: -40, upper_tick_id: 40, min_price: "1", max_price: "1.08" }],
        }],
      }],
    });
    await mockApis(context, [], { wallets: [PRO_W], fail: { rpc: true } });
    await openWallet(page, PRO_W);
    const proCard = cards(page).filter({ hasText: "PROS / SOL" });
    await expect(proCard).toHaveCount(1);
    await expect(proCard.locator(".metagent-badge-dlmm-pro")).toHaveText("DLMM Pro");
    await expect(proCard.locator(".metagent-wallet-bin").first()).toBeVisible();
    await expect(proCard.locator(".metagent-wallet-strategy")).toHaveText("Spot");
    await expect(proCard.locator(".metagent-wallet-facts")).toContainText("tick 10 · 0.25%");
    await expect(proCard.locator(".metagent-wallet-open")).toHaveAttribute("href", `https://app.meteora.ag/dlmm-pro/${proPool}`);

    await inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']").click();
    await expect(inShadow(page, ".metagent-wallet-seg-btn[data-status='closed']")).toHaveAttribute("aria-pressed", "true");
    const closedPro = cards(page).filter({ hasText: "PROS / SOL" });
    await expect(closedPro).toHaveCount(1);
    await expect(closedPro.locator(".metagent-badge-dlmm-pro")).toHaveText("DLMM Pro");
    await expect(closedPro.locator(".metagent-wallet-open")).toHaveAttribute("href", `https://app.meteora.ag/dlmm-pro/${proPool}`);
    await expect(statValues(page).first()).toHaveText("+$40.50");
    await expect(statValues(page).nth(2)).toHaveText("4");
    expect(page.metagentErrors).toEqual([]);
  });
});
