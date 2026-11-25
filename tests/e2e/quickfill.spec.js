// @ts-check
// Quick Fill on meteora.ag: which pages show the strategy window, and a full DLMM fill on a stub of
// Meteora's form that must never click a submit / wallet control, except the start button when a
// strategy has auto-start on.
import { test, expect, token, mockApis, inShadow } from "./fixtures.js";

const T = token({ seed: "qf", symbol: "QFT", pools: [{ type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 }] });
const POOL = T.pools[0].address;

// The parts of Meteora's DLMM "Create Position" form that src/quickfill/meteora/selectors.js reads.
// Range inputs format to "N%" on Enter/blur like the real page. Like the live page (checked 14 Nov 2026),
// the fields sit in one <form> whose only submit button is the start button; option buttons are
// type="button". Every click on a submit-like control is counted in window.__forbiddenClicks, and a click
// on the start button also in window.__startClicks.
const meteoraDlmmPage = `<!doctype html><html><head><meta charset="utf-8"><title>Meteora DLMM</title>
<style>body{font:14px system-ui;padding:20px} button{margin:4px} .bg-primary{background:#6b5}</style></head><body>
<button class="forbidden">Connect Wallet</button>
<div role="tablist"><div role="tab" data-state="active">Create Position</div><div role="tab" data-state="inactive">Swap</div></div>
<form onsubmit="return false">
<div><span>Auto-Fill</span><button type="button" id="autofill" class="bg-primary" onclick="this.classList.toggle('bg-primary')">toggle</button></div>
<div class="row"><span>QFT $0.00</span><div><input id="amt-token" placeholder="0.00"></div></div>
<div class="row"><span>SOL $0.00</span><div><input id="amt-sol" placeholder="0.00"></div></div>
<div><div><p>Min Price</p><input id="min" value="-10%"></div></div>
<div><div><p>Max Price</p><input id="max" value="10%"></div></div>
<div><div><p>Strategy</p><button type="button">Spot</button><button type="button">Curve</button><button type="button">Bid Ask</button></div></div>
<p>Total Bins: 25</p>
<button id="submit" class="forbidden">Add Liquidity</button>
</form>
<script>
  window.__forbiddenClicks = 0;
  window.__startClicks = 0;
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  document.getElementById("submit").addEventListener("click", () => window.__startClicks++);
  for (const id of ["min", "max"]) {
    const el = document.getElementById(id);
    const fmt = () => { if (el.value && !el.value.includes("%")) el.value = el.value + "%"; };
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") fmt(); });
    el.addEventListener("blur", fmt);
  }
</script></body></html>`;

// Meteora's Create DLMM form with base token QFT and quote SOL already chosen. Copies what the live page
// does (checked 12 Nov 2026): clicking a quote pill, even the selected one, clears Initial Price; the
// market-price button enters exactly the price in its text, a moment after the click.
// `price`: what Initial Price holds at load. `market`: false = the token has no market price.
const short = (mint) => `${mint.slice(0, 4)}...${mint.slice(-4)}`;
const meteoraCreateDlmmPage = ({ mint, price = "", market = true }) => `<!doctype html><html><head><meta charset="utf-8"><title>Create DLMM</title>
<style>body{font:14px system-ui;padding:20px} button{margin:4px} .picker{cursor:pointer}</style></head><body>
<div><p>Base Token</p><div class="picker">QFT ${short(mint)}</div></div>
<div><p>Quote Token</p><div id="quote-sel">SOL ${short("So11111111111111111111111111111111111111112")}</div>
  <div><button class="pill">SOL</button><button class="pill">USDC</button></div></div>
<div><div><p>Initial Price</p><input id="price" placeholder="0.00" value="${price}"></div></div>
<p>Estimated market price: <button id="market"></button></p>
<div class="dd"><p>Base Fee</p><div class="!w-full"><button class="trigger">Select</button></div></div>
<div class="dd"><p>Bin Step</p><div class="!w-full"><button class="trigger">Select</button></div></div>
<div><p>Fee Collection Mode</p><button>Quote</button><button>Base + Quote</button></div>
<div><p>Liquidity Mining Support</p><button>Yes</button><button>No</button></div>
<button class="forbidden">Create Pool</button>
<script>
  window.__forbiddenClicks = 0;
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  const MARKET = { SOL: "0.003256", USDC: "0.265499" };
  const MINTS = { SOL: "So11...1112", USDC: "EPjF...Dt1v" };
  const price = document.getElementById("price");
  const marketBtn = document.getElementById("market");
  let quote = "SOL";
  const paintMarket = () => {
    marketBtn.textContent = ${market} ? MARKET[quote] + " " + quote + " per QFT." : "";
    marketBtn.hidden = !${market};
  };
  paintMarket();
  marketBtn.addEventListener("click", () => setTimeout(() => { price.value = MARKET[quote]; }, 60));
  for (const pill of document.querySelectorAll(".pill")) pill.addEventListener("click", () => setTimeout(() => {
    quote = pill.textContent;
    document.getElementById("quote-sel").textContent = quote + " " + MINTS[quote];
    price.value = "";
    paintMarket();
  }, 60));
  const OPTIONS = { "Base Fee": ["0.25%", "1%", "2%"], "Bin Step": ["80", "100", "125"] };
  for (const dd of document.querySelectorAll(".dd")) {
    const trigger = dd.querySelector(".trigger");
    trigger.addEventListener("click", () => {
      for (const text of OPTIONS[dd.querySelector("p").textContent]) {
        const option = document.createElement("button");
        option.textContent = text;
        option.addEventListener("click", () => { trigger.textContent = text; dd.querySelectorAll(".opt").forEach((o) => o.remove()); });
        option.className = "opt";
        dd.append(option);
      }
    });
  }
</script></body></html>`;

async function stubMeteora(context, html) {
  await context.route(/^https:\/\/(app\.|www\.)?meteora\.ag\//, (route) => {
    if (route.request().resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
}

test.describe("Quick Fill", () => {
  test("strategy window shows on pool and create pages, hides elsewhere", async ({ context, page }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, "<!doctype html><html><body><h1>Meteora</h1><script>window.go=(p)=>history.pushState({}, '', p)</script></body></html>");
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-keys")).not.toHaveText("not supported");

    await page.evaluate(() => window.go("/create/dlmm/launch"));
    await expect(inShadow(page, ".metagent-qf-pill-keys")).toHaveText("not supported");

    await page.evaluate(() => window.go("/portfolio"));
    await expect(inShadow(page, "#metagent-qf")).toBeHidden();
    expect(page.metagentErrors).toEqual([]);
  });

  test("Alt+1 fills the DLMM form and never clicks a submit or wallet control", async ({ context, page }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraDlmmPage);
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });

    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Alt+1");
    // Collapsed, the pill's dot shows the result; expanded, the status line has the text
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await inShadow(page, "#metagent-qf-pill").click();
    const status = inShadow(page, ".metagent-qf-status");
    const text = await status.textContent();
    test.info().annotations.push({ type: "fill status", description: text });
    expect(text).toContain("Spot tight");
    await expect(page.locator("#amt-sol")).toHaveValue("0.1");
    await expect(page.locator("#min")).toHaveValue("-10%");
    await expect(page.locator("#max")).toHaveValue("10%");
    await expect(page.locator("#autofill")).not.toHaveClass(/bg-primary/); // Auto-Fill turned off
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
  });

  // Auto-start: one DLMM strategy with it on, run by hotkey; resolves the status line
  async function runAutoStart(context, page, serviceWorker, { submitLabel = "Add Liquidity", disabled = false } = {}) {
    await serviceWorker.evaluate(() => chrome.storage.local.set({ metagent_quickfill: {
      dlmm: [{ name: "Go", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: true }],
    } }));
    await mockApis(context, [T]);
    const html = meteoraDlmmPage.replace('class="forbidden">Add Liquidity</button>', `class="forbidden"${disabled ? " disabled" : ""}>${submitLabel}</button>`);
    await stubMeteora(context, html);
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Alt+1");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await inShadow(page, "#metagent-qf-pill").click();
    await expect(inShadow(page, ".metagent-qf-auto-start")).toHaveText("auto-submit");
    const text = await inShadow(page, ".metagent-qf-status").textContent();
    test.info().annotations.push({ type: "fill status", description: text });
    expect(page.metagentErrors).toEqual([]);
    return text;
  }

  test("auto-start: the hotkey fills, then clicks only Meteora's Add Liquidity", async ({ context, page, serviceWorker }) => {
    const text = await runAutoStart(context, page, serviceWorker);
    expect(text).toContain("Started: approve it in your wallet.");
    await expect(page.locator("#amt-sol")).toHaveValue("0.1");
    expect(await page.evaluate(() => window.__startClicks)).toBe(1);
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(1); // The start button, nothing else
  });

  test("auto-start: a disabled or unknown start button is never clicked", async ({ context, page, serviceWorker }) => {
    const disabled = await runAutoStart(context, page, serviceWorker, { disabled: true });
    expect(disabled).toContain('Not started: Meteora\'s "Add Liquidity" button is disabled');
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);

    const unknown = await runAutoStart(context, page, serviceWorker, { submitLabel: "Swap" });
    expect(unknown).toContain('Not started: Meteora\'s button says "Swap"');
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
  });

  test("auto-start: fails closed when a saved wallet is configured but the connected wallet cannot be verified", async ({ context, page, serviceWorker }) => {
    await serviceWorker.evaluate(() => chrome.storage.local.set({ metagent_quickfill: {
      wallet: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
      dlmm: [{ name: "Go", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: true }],
    } }));
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraDlmmPage);
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Alt+1");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await inShadow(page, "#metagent-qf-pill").click();
    const text = await inShadow(page, ".metagent-qf-status").textContent();
    expect(text).toContain("Not started: couldn't verify the connected wallet; start it yourself.");
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
  });

  // Runs Create DLMM strategy 1 (with `offset`) on the stub and resolves the status line
  async function fillCreateDlmm(context, page, serviceWorker, { offset, ...pageOpts }) {
    await serviceWorker.evaluate((offset) => chrome.storage.local.set({ metagent_quickfill: {
      createDlmm: [{ name: "Launch", quote: "SOL", priceOffset: offset, feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }],
    } }), offset);
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraCreateDlmmPage({ mint: T.mint, ...pageOpts }));
    await page.goto(`https://app.meteora.ag/create/dlmm/standard?metagent_mint=${T.mint}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await page.locator("body").click({ position: { x: 5, y: 400 } });
    await page.keyboard.press("Alt+1");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await inShadow(page, "#metagent-qf-pill").click();
    const text = await inShadow(page, ".metagent-qf-status").textContent();
    test.info().annotations.push({ type: "fill status", description: text });
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    expect(page.metagentErrors).toEqual([]);
    return text;
  }

  test("Create DLMM: the offset applies to the market price, not to a price left in the field", async ({ context, page, serviceWorker }) => {
    // 0.001234 is left from an earlier fill; the market price is 0.003256, so -5% must give 0.0030932
    const text = await fillCreateDlmm(context, page, serviceWorker, { offset: "-5", price: "0.001234" });
    expect(text).toContain("price 0.0030932 SOL");
    await expect(page.locator("#price")).toHaveValue("0.0030932");
    await expect(page.locator(".dd .trigger").first()).toHaveText("1%");
    await expect(page.locator(".dd .trigger").last()).toHaveText("100");
  });

  test("a settings save from another tab keeps a token address being typed", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraCreateDlmmPage({ mint: T.mint }));
    await page.goto("https://app.meteora.ag/create/dlmm/standard");
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await inShadow(page, "#metagent-qf-pill").click();
    const field = inShadow(page, "#metagent-qf-token");
    const partial = T.mint.slice(0, 20);
    await field.pressSequentially(partial);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    // Saved in another tab: this window re-renders from the new settings
    await serviceWorker.evaluate(() => chrome.storage.local.set({ metagent_quickfill: {
      createDlmm: [{ name: "Other tab", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }],
    } }));
    await expect(inShadow(page, ".metagent-qf-pill-keys")).toHaveText(/./);
    await page.waitForTimeout(300);
    await expect(field).toHaveValue(partial);
    await expect(field).toBeFocused();
    await field.pressSequentially(T.mint.slice(20));
    await expect(field).toHaveAttribute("aria-invalid", "false");
  });

  test("Create DLMM without a market price keeps the price the user typed", async ({ context, page, serviceWorker }) => {
    const text = await fillCreateDlmm(context, page, serviceWorker, { offset: "-5", price: "0.5", market: false });
    expect(text).toContain("your price 0.5 SOL (offset not applied)");
    await expect(page.locator("#price")).toHaveValue("0.5");
  });

  test("a single-key strategy hotkey is noted in Settings, types in fields and fills outside them", async ({ context, page }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraDlmmPage);

    // Record a bare "1" for strategy hotkey 1: accepted, with a note instead of an error
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });
    await page.keyboard.press("Alt+S");
    await inShadow(page, "#metagent-sw-tab-hotkeys").click();
    await inShadow(page, "#metagent-sw-hk-slots-0").click();
    await page.keyboard.press("1");
    await expect(inShadow(page, "#metagent-sw-hk-slots-0")).toHaveAttribute("aria-label", /currently 1\. No Alt or Ctrl/);
    await expect(inShadow(page, ".metagent-hotkey-warn-msg")).toHaveCount(1);
    await expect(inShadow(page, ".metagent-hotkey-conflict-msg")).toHaveCount(0);
    await inShadow(page, "#metagent-sw-hk-save").click();
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeHidden();

    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-keys")).toHaveText("1");

    // In a text field the key is just a character
    await page.locator("#amt-token").click();
    await page.keyboard.press("1");
    await expect(page.locator("#amt-token")).toHaveValue("1");
    await page.waitForTimeout(500);
    await expect(inShadow(page, ".metagent-qf-dot")).not.toHaveClass(/metagent-qf-dot-(ok|error)/);

    // Outside a field it fills
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("1");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await expect(page.locator("#amt-sol")).toHaveValue("0.1");
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("a private key pasted as the wallet is refused and never stored or echoed", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });
    await inShadow(page, "#metagent-btn-settings").click();
    const wallet = inShadow(page, "#metagent-sw-wallet");
    await expect(wallet).toBeVisible();
    const fakeSecret = "5".repeat(30) + "Kj9vXq7nT2mR8sLw4yZc6bHd3fGa1eNp" + "4".repeat(26); // 88 chars, key-shaped
    await wallet.fill(fakeSecret);
    await wallet.blur();
    await page.waitForTimeout(500);
    const stored = JSON.stringify(await serviceWorker.evaluate(() => chrome.storage.local.get(null)));
    expect(stored).not.toContain(fakeSecret);
    const panelText = await inShadow(page, "#metagent-settings-overlay").textContent();
    expect(panelText).not.toContain(fakeSecret);
    expect(panelText).toContain("private key");
    await expect(wallet).not.toHaveValue(fakeSecret);

    // EVM wallet field also refuses 64-hex private keys and seed phrases without storing or echoing
    const evmWallet = inShadow(page, "#metagent-sw-wallet-evm");
    await expect(evmWallet).toBeVisible();
    const evmSecret = "0x" + "9f".repeat(32);
    await evmWallet.fill(evmSecret);
    await evmWallet.blur();
    await page.waitForTimeout(400);
    const storedAfter = JSON.stringify(await serviceWorker.evaluate(() => chrome.storage.local.get(null)));
    expect(storedAfter).not.toContain(evmSecret);
    const panelAfter = await inShadow(page, "#metagent-settings-overlay").textContent();
    expect(panelAfter).not.toContain(evmSecret);
    await expect(evmWallet).not.toHaveValue(evmSecret);
  });

  test("Delta Quick Fill: Alt+1 fills Ladder builder on deltaliquidity.app and never clicks forbidden controls", async ({ context, page }) => {
    const BASE_TOK = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
    const deltaLadderPage = `<!doctype html><html><head><meta charset="utf-8"><title>Delta Ladder</title>
    <style>body{font:14px system-ui;padding:20px;min-height:420px} button{margin:4px}</style></head><body>
    <header><button class="forbidden">Connect Wallet</button></header>
    <main class="builder-panel">
      <div><button role="tab" id="shape-spot">Spot</button><button role="tab" id="shape-curve">Curve</button><button role="tab" id="shape-bidask">Bid-Ask</button></div>
      <div class="field"><label>Bins</label><input id="bins" aria-label="Number of bins" class="bp-count" value="10"></div>
      <div class="field rb"><label>Min price</label><input id="min-pct" class="rb-pct" aria-label="Min price as a percentage from the current price" value="-20%"></div>
      <div class="field rb"><label>Max price</label><input id="max-pct" class="rb-pct" aria-label="Max price as a percentage from the current price" value="20%"></div>
      <div class="field rbf-amt"><label>WETH</label><input id="amt-quote" placeholder="0.00" value=""></div>
      <div class="field rbf-amt"><label>ALPHA</label><input id="amt-tok" placeholder="0.00" value=""></div>
      <button id="submit" class="forbidden">Create Position</button>
    </main>
    <script>
      window.__forbiddenClicks = 0;
      for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
      for (const id of ["min-pct", "max-pct"]) {
        const el = document.getElementById(id);
        const fmt = () => { if (el.value && !el.value.includes("%")) el.value = el.value + "%"; };
        el.addEventListener("keydown", (e) => { if (e.key === "Enter") fmt(); });
        el.addEventListener("blur", fmt);
      }
    </script></body></html>`;

    await context.route(/^https:\/\/deltaliquidity\.app\//, (route) => {
      if (route.request().resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
      return route.fulfill({ status: 200, contentType: "text/html", body: deltaLadderPage });
    });
    await context.route(/^https:\/\/(base-rpc\.publicnode\.com|mainnet\.base\.org)\//, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }) })
    );

    await page.goto(`https://deltaliquidity.app/base/pools/${BASE_TOK}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("Ladder · BASE");

    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Alt+1");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await inShadow(page, "#metagent-qf-pill").click();
    const status = await inShadow(page, ".metagent-qf-status").textContent();
    expect(status).toContain("Spot tight");
    await expect(page.locator("#bins")).toHaveValue("20");
    await expect(page.locator("#min-pct")).toHaveValue("-10%");
    await expect(page.locator("#max-pct")).toHaveValue("10%");
    await expect(page.locator("#amt-quote")).toHaveValue("0.05");
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("Delta Quick Fill: Create Pool route (?create=1) mounts Create Pool pill without forbidden clicks", async ({ context, page }) => {
    const BASE_TOK = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
    const createHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Delta Create Pool</title>
    <style>body{font:14px system-ui;padding:20px;min-height:420px} button{margin:4px}</style></head><body>
    <main class="create-panel">
      <div><button role="tab">V4</button><button role="tab">V3</button></div>
      <div><button>0.3%</button><button>1%</button></div>
      <button class="forbidden">Create Pool</button>
    </main>
    <script>
      window.__forbiddenClicks = 0;
      for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
    </script></body></html>`;

    await context.route(/^https:\/\/deltaliquidity\.app\//, (route) => {
      if (route.request().resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
      return route.fulfill({ status: 200, contentType: "text/html", body: createHtml });
    });
    await context.route(/^https:\/\/(base-rpc\.publicnode\.com|mainnet\.base\.org)\//, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }) })
    );

    await page.goto(`https://deltaliquidity.app/base/pools/${BASE_TOK}?create=1`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("Create Pool · BASE");
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    expect(page.metagentErrors).toEqual([]);
  });
});
