// @ts-check
import { test, expect, token, mockApis, inShadow, openPopup, storageGet, storageSet } from "./fixtures.js";

const T = token({ seed: "qf", symbol: "QFT", pools: [{ type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 }] });
const POOL = T.pools[0].address;
const WALLET = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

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
<div><div class="inline-flex" data-state="close"><span class="underline">Strategy</span></div>
<div>${["Spot", "Curve", "Bid Ask"].map((s) => `<button type="button" class="strategy" data-shape="${s}"><span><div><style>
  .group:hover .${s.replace(" ", "").toLowerCase()}-animated-icon path { fill: #06AED4; }
</style><svg width="16" height="16"><title>${s} icon</title><path d="M0 0h16v16H0z"/></svg></div></span><span>${s}</span></button>`).join("")}</div></div>
<p>Total Bins: 25</p><button id="submit" class="forbidden">Add Liquidity</button></form><script>
  window.__forbiddenClicks = 0; window.__startClicks = 0; window.__shape = null;
  for (const b of document.querySelectorAll(".strategy")) b.addEventListener("click", () => { window.__shape = b.dataset.shape; });
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  document.getElementById("submit").addEventListener("click", () => window.__startClicks++);
  for (const id of ["min", "max"]) {
    const el = document.getElementById(id), fmt = () => { if (el.value && !el.value.includes("%")) el.value += "%"; };
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") fmt(); });
    el.addEventListener("blur", fmt);
  }
</script></body></html>`;

const short = (m) => `${m.slice(0, 4)}...${m.slice(-4)}`;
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
<button class="forbidden">Create Pool</button><script>
  window.__forbiddenClicks = 0;
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  const MARKET = { SOL: "0.003256", USDC: "0.265499" }, MINTS = { SOL: "So11...1112", USDC: "EPjF...Dt1v" };
  const price = document.getElementById("price"), marketBtn = document.getElementById("market");
  let quote = "SOL";
  const paint = () => { marketBtn.textContent = ${market} ? MARKET[quote] + " " + quote + " per QFT." : ""; marketBtn.hidden = !${market}; };
  paint();
  marketBtn.addEventListener("click", () => setTimeout(() => { price.value = MARKET[quote]; }, 60));
  for (const pill of document.querySelectorAll(".pill")) pill.addEventListener("click", () => setTimeout(() => {
    quote = pill.textContent; document.getElementById("quote-sel").textContent = quote + " " + MINTS[quote]; price.value = ""; paint();
  }, 60));
  const OPTIONS = { "Base Fee": ["0.25%", "1%", "2%"], "Bin Step": ["80", "100", "125"] };
  for (const dd of document.querySelectorAll(".dd")) {
    const trigger = dd.querySelector(".trigger");
    trigger.addEventListener("click", () => {
      for (const text of OPTIONS[dd.querySelector("p").textContent]) {
        const opt = document.createElement("button"); opt.textContent = text; opt.className = "opt";
        opt.addEventListener("click", () => { trigger.textContent = text; dd.querySelectorAll(".opt").forEach((o) => o.remove()); });
        dd.append(opt);
      }
    });
  }
</script></body></html>`;

async function stubMeteora(context, html) {
  await context.route(/^https:\/\/(app\.|www\.|edge\.)?meteora\.ag\//, (r) =>
    r.request().resourceType() !== "document" ? r.fulfill({ status: 204, body: "" }) : r.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
}

async function triggerFill(page, key = "Alt+1", y = 300) {
  await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
  await page.locator("body").click({ position: { x: 5, y } });
  await page.keyboard.press(key);
  await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
  await inShadow(page, "#metagent-qf-pill").click();
  const text = await inShadow(page, ".metagent-qf-status").textContent();
  test.info().annotations.push({ type: "fill status", description: text });
  return text;
}

test.describe("Quick Fill", () => {
  test("window visibility & Alt+1 DLMM fill never clicks submit/wallet", async ({ context, page }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, "<!doctype html><html><body><h1>Meteora</h1><script>window.go=(p)=>history.pushState({}, '', p)</script></body></html>");
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-keys")).not.toHaveText("not supported");
    await page.evaluate(() => window.go("/create/dlmm/launch"));
    await expect(inShadow(page, ".metagent-qf-pill-keys")).toHaveText("not supported");
    await page.evaluate(() => window.go("/portfolio"));
    await expect(inShadow(page, "#metagent-qf")).toBeHidden();

    await page.goto(`https://edge.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-keys")).not.toHaveText("not supported");
    await page.evaluate(() => window.go("/create/dlmm/standard"));
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("Create DLMM");

    await stubMeteora(context, meteoraDlmmPage);
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    const text = await triggerFill(page);
    expect(text).toContain("Spot tight");
    await expect(page.locator("#amt-sol")).toHaveValue("0.1");
    await expect(page.locator("#min")).toHaveValue("-10%");
    await expect(page.locator("#max")).toHaveValue("10%");
    await expect(page.locator("#autofill")).not.toHaveClass(/bg-primary/);
    expect(await page.evaluate(() => window.__shape)).toBe("Spot");
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    expect(page.metagentErrors).toEqual([]);
  });

  test("auto-start clicks Add Liquidity once and fails closed on disabled, unknown, mutated, or unverified wallet", async ({ context, page, serviceWorker }) => {
    const runCase = async ({ html = meteoraDlmmPage, extra = {} } = {}) => {
      await storageSet(serviceWorker, { metagent_quickfill: { ...extra, dlmm: [{ name: "Go", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: true }] } });
      await mockApis(context, [T]);
      await stubMeteora(context, html);
      await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
      const text = await triggerFill(page);
      await expect(inShadow(page, ".metagent-qf-auto")).toHaveText("auto");
      expect(page.metagentErrors).toEqual([]);
      return text;
    };

    expect(await runCase()).toContain("Started: approve it in your wallet.");
    await expect(page.locator("#amt-sol")).toHaveValue("0.1");
    expect(await page.evaluate(() => [window.__startClicks, window.__forbiddenClicks])).toEqual([1, 1]);

    const cases = [
      [meteoraDlmmPage.replace('class="forbidden">Add Liquidity</button>', 'class="forbidden" disabled>Add Liquidity</button>'), 'Not started: Meteora\'s "Add Liquidity" button is disabled', {}],
      [meteoraDlmmPage.replace('class="forbidden">Add Liquidity</button>', 'class="forbidden">Swap</button>'), 'Not started: Meteora\'s button says "Swap"', {}],
      [meteoraDlmmPage.replace('data-shape="Spot"', "data-shape=\"Spot\" onclick=\"document.getElementById('amt-sol').value='99'\""), "SOL: the amount changed while filling", {}],
      [meteoraDlmmPage, "Not started: couldn't verify the connected wallet; start it yourself.", { wallet: WALLET }],
    ];
    for (const [html, expected, extra] of cases) {
      expect(await runCase({ html, extra })).toContain(expected);
      expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    }
  });

  test("DAMM v2 auto-tick risk waits for checked state or fails closed", async ({ context, page, serviceWorker }) => {
    const DAMM_T = token({ seed: "qfdamm", symbol: "DMT", pools: [{ type: "DAMM v2", quote: "SOL", baseFee: 0.25 }] });
    const DAMM_POOL = DAMM_T.pools[0].address;
    const dammPage = (ms) => `<!doctype html><html><head><meta charset="utf-8"><title>Meteora DAMM v2</title><style>body{font:14px system-ui;padding:20px;min-height:400px} button{margin:4px}</style></head><body>
      <button>${WALLET.slice(0, 4)}...${WALLET.slice(-4)}</button>
      <div role="tablist"><div role="tab" data-state="active">Create Position</div></div>
      <form onsubmit="return false"><div class="row"><span>DMT $0.00</span><div><input id="amt-token" placeholder="0.00"></div></div>
      <label><button type="button" id="risk" role="checkbox" data-state="unchecked"></button> Unverified token risk</label>
      <button id="submit" class="forbidden">Add Liquidity</button></form><script>
      window.__startClicks = 0; document.getElementById("submit").addEventListener("click", () => window.__startClicks++);
      document.getElementById("risk").addEventListener("click", (e) => { const el = e.currentTarget; if (${ms} >= 0) setTimeout(() => { el.dataset.state = "checked"; }, ${ms}); });
      </script></body></html>`;

    await storageSet(serviceWorker, { metagent_quickfill: { wallet: WALLET, dammPercent: "100", dammAutoFill: false, autoTickRisk: true, dammAutoStart: true } });
    await mockApis(context, [DAMM_T]);
    await context.route(`https://damm-v2.datapi.meteora.ag/pools/${DAMM_POOL}`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      address: DAMM_POOL, token_x: { address: DAMM_T.mint, symbol: "DMT", decimals: 6, is_verified: false },
      token_y: { address: "So11111111111111111111111111111111111111112", symbol: "SOL", decimals: 9, is_verified: true }, pool_config: { base_fee_pct: 0.25 },
    }) }));
    await context.route(/^https:\/\/(solana-rpc\.publicnode\.com|api\.mainnet-beta\.solana\.com)/, (r) => {
      const b = r.request().postDataJSON?.();
      return b?.method === "getMultipleAccounts"
        ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jsonrpc: "2.0", id: b.id, result: { value: [{ data: { parsed: { info: { tokenAmount: { amount: "5000000", decimals: 6 } } } } }, null] } }) })
        : r.fallback();
    });

    await stubMeteora(context, dammPage(120));
    await page.goto(`https://app.meteora.ag/dammv2/${DAMM_POOL}`);
    expect(await triggerFill(page)).toContain("Started: approve it in your wallet.");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-ok/);
    expect(await page.evaluate(() => window.__startClicks)).toBe(1);

    await stubMeteora(context, dammPage(-1));
    await page.goto(`https://app.meteora.ag/dammv2/${DAMM_POOL}`);
    expect(await triggerFill(page)).toContain("Unverified-token box didn't tick");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-error/);
    expect(await page.evaluate(() => window.__startClicks)).toBe(0);
  });

  test("Create DLMM offset vs market/typed price & cross-tab token input preservation", async ({ context, page, serviceWorker }) => {
    const runCreate = async (opts) => {
      await storageSet(serviceWorker, { metagent_quickfill: { createDlmm: [{ name: "Launch", quote: "SOL", priceOffset: "-5", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }] } });
      await mockApis(context, [T]);
      await stubMeteora(context, meteoraCreateDlmmPage({ mint: T.mint, ...opts }));
      await page.goto(`https://app.meteora.ag/create/dlmm/standard?metagent_mint=${T.mint}`);
      const text = await triggerFill(page, "Alt+1", 400);
      expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
      expect(page.metagentErrors).toEqual([]);
      return text;
    };

    expect(await runCreate({ price: "0.001234" })).toContain("price 0.0030932 SOL");
    await expect(page.locator("#price")).toHaveValue("0.0030932");
    await expect(page.locator(".dd .trigger").first()).toHaveText("1%");
    await expect(page.locator(".dd .trigger").last()).toHaveText("100");

    expect(await runCreate({ price: "0.5", market: false })).toContain("your price 0.5 SOL (offset not applied)");
    await expect(page.locator("#price")).toHaveValue("0.5");

    await stubMeteora(context, meteoraCreateDlmmPage({ mint: T.mint }));
    await page.goto("https://app.meteora.ag/create/dlmm/standard");
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await inShadow(page, "#metagent-qf-pill").click();
    const field = inShadow(page, "#metagent-qf-token"), partial = T.mint.slice(0, 20);
    await field.fill("");
    await field.pressSequentially(partial);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await storageSet(serviceWorker, { metagent_quickfill: { createDlmm: [{ name: "Other tab", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }] } });
    await expect(inShadow(page, ".metagent-qf-pill-keys")).toHaveText(/./);
    await page.waitForTimeout(300);
    await expect(field).toHaveValue(partial);
    await expect(field).toBeFocused();
    await field.pressSequentially(T.mint.slice(20));
    await expect(field).toHaveAttribute("aria-invalid", "false");
  });

  test("single-key hotkey & private key refusal in wallet field", async ({ context, page, serviceWorker, extensionId }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraDlmmPage);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });

    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await pop.locator("#metagent-popup-row-hotkeys").click();
    await pop.locator("#metagent-sw-hk-slots-0").click();
    await pop.keyboard.press("1");
    await expect(pop.locator("#metagent-sw-hk-slots-0")).toHaveAttribute("aria-label", /currently 1\. No Alt or Ctrl/);
    await expect(pop.locator(".metagent-hotkey-warn-msg")).toHaveCount(1);
    await expect(pop.locator(".metagent-hotkey-conflict-msg")).toHaveCount(0);
    await pop.locator("#metagent-sw-hk-save").click();
    await expect(pop.locator(".metagent-sw-message")).toHaveText("Hotkeys saved ✓");

    await pop.locator("#metagent-popup-panel-settings .metagent-popup-back, #metagent-settings-overlay .metagent-popup-back").first().click().catch(() => {});
    await pop.goto(`chrome-extension://${extensionId}/popup.html`);
    const p2 = await openPopup(context, extensionId, { tab: "settings", section: "wallet" });
    const wallet = p2.locator("#metagent-sw-wallet");
    const fakeSecret = "5".repeat(30) + "Kj9vXq7nT2mR8sLw4yZc6bHd3fGa1eNp" + "4".repeat(26);
    await wallet.fill(fakeSecret);
    await wallet.blur();
    await p2.waitForTimeout(500);
    expect(JSON.stringify(await storageGet(serviceWorker, null))).not.toContain(fakeSecret);
    const panelText = await p2.locator("#metagent-settings-overlay").textContent();
    expect(panelText).not.toContain(fakeSecret);
    expect(panelText).toContain("private key");
    await expect(wallet).not.toHaveValue(fakeSecret);
    await pop.close();
    await p2.close();

    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
    await expect(inShadow(page, ".metagent-qf-pill-keys")).toHaveText("1");
    await page.locator("#amt-token").click();
    await page.keyboard.press("1");
    await expect(page.locator("#amt-token")).toHaveValue("1");
    await page.waitForTimeout(500);
    await expect(inShadow(page, ".metagent-qf-dot")).not.toHaveClass(/metagent-qf-dot-(ok|error)/);

    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("1");
    await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-(ok|error)/, { timeout: 20000 });
    await expect(page.locator("#amt-sol")).toHaveValue("0.1");
    expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    expect(page.metagentErrors).toEqual([]);
  });
});
