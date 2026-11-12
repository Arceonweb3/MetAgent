// @ts-check
// Quick Fill on meteora.ag: which pages show the strategy window, and a full DLMM fill on a stub of
// Meteora's form that must never click a submit / wallet control.
const { test, expect, token, mockApis, inShadow } = require("./fixtures");

const T = token({ seed: "qf", symbol: "QFT", pools: [{ type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 }] });
const POOL = T.pools[0].address;

// The parts of Meteora's DLMM "Create Position" form that src/quickfill/selectors.js reads.
// Range inputs format to "N%" on Enter/blur like the real page. Every click on a submit-like
// control is counted in window.__forbiddenClicks.
const meteoraDlmmPage = `<!doctype html><html><head><meta charset="utf-8"><title>Meteora DLMM</title>
<style>body{font:14px system-ui;padding:20px} button{margin:4px} .bg-primary{background:#6b5}</style></head><body>
<div role="tablist"><div role="tab" data-state="active">Create Position</div><div role="tab" data-state="inactive">Swap</div></div>
<div><span>Auto-Fill</span><button id="autofill" class="bg-primary" onclick="this.classList.toggle('bg-primary')">toggle</button></div>
<div class="row"><span>QFT $0.00</span><div><input id="amt-token" placeholder="0.00"></div></div>
<div class="row"><span>SOL $0.00</span><div><input id="amt-sol" placeholder="0.00"></div></div>
<div><div><p>Min Price</p><input id="min" value="-10%"></div></div>
<div><div><p>Max Price</p><input id="max" value="10%"></div></div>
<div><div><p>Strategy</p><button>Spot</button><button>Curve</button><button>Bid Ask</button></div></div>
<p>Total Bins: 25</p>
<button id="submit" class="forbidden">Add Liquidity</button>
<button class="forbidden">Connect Wallet</button>
<script>
  window.__forbiddenClicks = 0;
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  for (const id of ["min", "max"]) {
    const el = document.getElementById(id);
    const fmt = () => { if (el.value && !el.value.includes("%")) el.value = el.value + "%"; };
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") fmt(); });
    el.addEventListener("blur", fmt);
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
  });
});
