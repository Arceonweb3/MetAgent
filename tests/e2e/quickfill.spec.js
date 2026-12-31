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

/** DLMM Pro's pool form (Dec 2026). Users choose, name and reorder the strategy buttons; one-sided amounts move the range and a one-sided range empties the other token. */
const meteoraProPage = ({ chips = ["Spot", "Curve", "Bid-Ask", "Wave"], curves = [], gated = false, openPosition = false, blankRange = false } = {}) => `<!doctype html><html><head><meta charset="utf-8"><title>Meteora DLMM Pro</title>
<style>body{font:14px system-ui;padding:20px} button{margin:4px} .bg-primary{background:#6b5}</style></head><body>
<script>localStorage.setItem("@meteoraag/dlmm-pro-custom-shapes", ${JSON.stringify(JSON.stringify(curves.map((name) => ({ id: name, name }))))});</script>
${gated ? '<div role="dialog" data-state="open"><h2>Connect your wallet</h2><p>DLMM Pro is in private beta. Connect a whitelisted wallet to view this pool.</p></div>' : ""}
${openPosition ? '<section><div><div><span>Min Price</span></div><div><div>1.2</div><span>-5.00%</span></div></div><div><div><span>Max Price</span></div><div><div>1.9</div><span>+8.00%</span></div></div></section>' : ""}
<div role="tablist"><div role="tab" data-state="active">Create Position</div><div role="tab" data-state="inactive">Swap</div></div>
<form onsubmit="return false">
<div><span>Amount</span><div><div><button type="button" id="autofill" class="bg-primary"><div></div></button></div><span>Auto-Fill</span></div></div>
<div><span title="PRT">PRT</span><div data-tour="amount-input-x"><input id="amt-x" inputmode="decimal" placeholder="0.00"><span>$0.00</span></div></div>
<div><span title="SOL">SOL</span><div data-tour="amount-input-y"><input id="amt-y" inputmode="decimal" placeholder="0.00"><span>$0.00</span></div></div>
<div><div><span>Strategy</span><div><button type="button" id="manage">Manage</button></div></div><button type="button" aria-label="Scroll left"></button>
<div>${chips.map((name, i) => `<button type="button" class="chip" aria-pressed="${i === 0}"><span><style>.group:hover .spot-animated-icon path { fill: #06AED4; }</style><svg width="16" height="16"></svg></span><span title="${name}">${name}</span></button>`).join("")}</div></div>
<div><span>Min Price</span><div><div role="button" tabindex="0" aria-label="Min Price">1</div><input id="min" aria-label="Min Price percentage"></div></div>
<div><span>Max Price</span><div><div role="button" tabindex="0" aria-label="Max Price">2</div><input id="max" aria-label="Max Price percentage"></div></div>
<button type="submit" class="forbidden">Create Position</button></form><script>
  window.__forbiddenClicks = 0; window.__manage = 0; window.__presses = 0;
  const $ = (id) => document.getElementById(id), amount = (id) => Number($(id).value) || 0;
  let lo = -10, hi = 10, blank = ${blankRange};
  const sideOf = () => (lo >= 0 ? "x" : hi <= 0 ? "y" : null);
  const draw = () => { if (blank) { $("min").value = $("max").value = ""; return; } $("min").value = lo.toFixed(2) + "%"; $("max").value = (hi > 0 ? "+" : "") + hi.toFixed(2) + "%"; const s = sideOf(); if (s) $(s === "x" ? "amt-y" : "amt-x").value = ""; };
  const auto = () => $("autofill").classList.contains("bg-primary");
  $("autofill").addEventListener("click", () => $("autofill").classList.toggle("bg-primary"));
  for (const [side, other] of [["x", "y"], ["y", "x"]]) $("amt-" + side).addEventListener("input", () => {
    if (auto()) { $("amt-" + other).value = "7"; return; }
    const mine = amount("amt-" + side) > 0, theirs = amount("amt-" + other) > 0;
    const shift = (s) => { [lo, hi] = s === "x" ? [0, 20] : [-20, 0]; };
    if (mine && theirs) { if (sideOf()) [lo, hi] = [-10, 10]; } else if (mine) shift(side); else if (theirs && !sideOf()) shift(other);
    draw();
  });
  for (const id of ["min", "max"]) {
    const commit = () => { const v = parseFloat($(id).value); if (!Number.isFinite(v)) return draw(); blank = false; const snapped = Math.round(v / 0.64) * 0.64; if (id === "min") lo = snapped; else hi = snapped; draw(); };
    $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") commit(); });
    $(id).addEventListener("blur", commit);
  }
  for (const b of document.querySelectorAll(".chip")) b.addEventListener("click", () => { window.__presses++; for (const c of document.querySelectorAll(".chip")) c.setAttribute("aria-pressed", String(c === b)); });
  $("manage").addEventListener("click", () => window.__manage++);
  for (const b of document.querySelectorAll(".forbidden")) b.addEventListener("click", () => window.__forbiddenClicks++);
  draw();
</script></body></html>`;

/** Meteora's create form as of 21 Dec 2026: a modal that rewrites the address to /create. */
const meteoraCreatePage = ({ mint = T.mint, picked = false, price = "", market = true, exists = false } = {}) => `<!doctype html><html><head><meta charset="utf-8"><title>Create</title>
<style>body{font:14px system-ui;padding:20px} button{margin:2px} [role=dialog]{position:fixed;left:360px;top:10px;width:550px;background:#eee;z-index:50} [role=menu]{position:fixed;left:0;top:0;background:#fff;z-index:70} [hidden]{display:none!important}</style></head><body>
<main><h1>Create a Liquidity Pool</h1></main><div id="root"></div><script>
  const MINT = ${JSON.stringify(mint)}, HAS_MARKET = ${market};
  const SHORT = { SOL: "So11...1112", USDC: "EPjF...Dt1v" };
  const MARKET = { SOL: ["0.0<sub>7</sub>325", "0.0000000325525317"], USDC: ["0.265", "0.265499"] };
  const IS_PRO = location.pathname.includes("dlmm-pro"), STEP = IS_PRO ? "Tick Spacing" : "Bin Step";
  const PRESETS = IS_PRO ? [["Stable", "0.01", "1"], ["Print", "0.2", "16"], ["Volatile", "1", "128"]] : [["Stable", "0.01", "1"], ["Print", "0.2", "20"], ["Trench", "1", "100"]];
  const FEES = () => !IS_PRO ? ["0.25%", "1%"] : s["Base Fee Mode"] === "Fixed" ? ["0.2%", "1%", "1.5%"] : ["0.2030959%", "0.8019308%", "1.000988%", "1.5019541%"];
  window.__forbiddenClicks = 0; window.__closed = 0;
  const s = window.__state = { form: location.pathname.includes("dammv2") ? "damm" : location.pathname.includes("dlmm-pro") ? "pro" : "dlmm", picked: ${picked}, quote: "SOL", price: ${JSON.stringify(price)}, inverted: false, preset: "Print", fee: "0.2%", step: "20", adv: false,
    base: "", "Fee Tier": "1%", "Base Fee Mode": "Time Scheduler", "Scheduler Type": "Exponential", "Starting Fee": "99%", "Dynamic Fee": "Yes", "Fee Collection Mode": "Quote", "Liquidity Mining": "No", "Start Time": "Now", comp: "10%" };
  const root = document.getElementById("root"); let dialog = null, ids = 0;
  const el = (markup) => { const t = document.createElement("template"); t.innerHTML = markup.trim(); return t.content.firstElementChild; };
  const label = (text) => '<span class="cursor-pointer" data-slot="hover-card-trigger">' + text + "</span>";
  const option = (name, values) => '<div class="opt">' + label(name) + (name === "Dynamic Fee" ? "" : '<button type="button" hidden class="mobile" aria-haspopup="menu"><span>' + s[name] + "</span></button>") +
    "<div>" + values.map((v) => '<button type="button" data-set="' + name + '"><span><style>.x{}</style></span><span>' + v + "</span></button>").join("") + "</div></div>";
  const token = (which, text, addr) => '<button type="button" class="token" data-which="' + which + '">' + (addr ? "<span><span>" + text + "</span><span>" + addr + "</span></span>" : "<p>Select token</p>") + "</button>";
  const menuButton = (id, text) => '<button type="button" id="' + id + '" aria-haspopup="menu"><span>' + text + "</span></button>";
  const presetText = ([n, f, b]) => "<span>" + n + '</span><span>·</span><span><span>Base Fee:</span><span>' + f + "%</span><span>·</span><span>" + STEP + ":</span><span>" + b + "</span></span>";
  const feeMode = () => option("Fee Collection Mode", s.form === "damm" ? ["Base + Quote", "Quote", "Quote + Compounding"] : ["Quote", "Base + Quote"]);
  function advanced() {
    const about = s.form === "damm" ? "Set the fee schedule, fee collection, start time, and liquidity lock." : "Set fee collection.";
    let out = '<section><button type="button" id="adv" aria-expanded="' + s.adv + '"><span><span>Advanced</span><span>' + about + "</span></span></button>";
    if (s.adv && s.form === "damm") {
      const mode = s["Base Fee Mode"];
      out += option("Base Fee Mode", ["Fixed", "Time Scheduler", "Market Cap Scheduler"]) + (mode === "Fixed" ? "" : option("Scheduler Type", ["Linear", "Exponential"])) +
        (mode === "Time Scheduler" ? option("Starting Fee", ["50%", "99%"]) : "") + option("Dynamic Fee", ["Yes", "No"]) + feeMode() +
        (s["Fee Collection Mode"] === "Quote + Compounding" ? '<div class="opt">' + label("Compounding Fee") + '<div><input id="comp" value="' + s.comp + '"></div></div>' : "") +
        option("Start Time", ["Now", "Custom"]) + "<div>" + label("Liquidity Lock") + '<label><button type="button" role="checkbox" class="forbidden"></button><span>Permanently lock my liquidity</span></label></div>';
    } else if (s.adv && s.form === "pro") {
      out += option("Base Fee Mode", ["Fixed", "Time Scheduler"]) + (s["Base Fee Mode"] === "Fixed" ? "" : option("Scheduler Type", ["Linear", "Exponential"]) + option("Starting Fee", ["50%", "99%"])) +
        option("Dynamic Fee", ["Yes", "No"]) + feeMode() + option("Liquidity Mining", ["Yes", "No"]);
    } else if (s.adv) out += feeMode();
    return out + "</section>";
  }
  const pair = () => (s.inverted ? "QFT/" + s.quote : s.quote + "/QFT").split("/");
  function draw() {
    if (!dialog) return;
    const amount = (which) => s.form === "damm" ? '<input inputmode="decimal" placeholder="0.00" aria-label="' + which + ' token amount" value="' + (which === "Base" ? s.base : "") + '"><button type="button">25%</button>' : "";
    const [a, b] = pair(), m = MARKET[s.quote];
    dialog.innerHTML = "<h2>Create " + ({ damm: "DAMM V2", pro: "DLMM Pro", dlmm: "DLMM" })[s.form] + ' Standard Pool</h2><button type="button" id="x"><span>Close</span></button><div><button type="button" id="tab-dlmm">DLMM</button><button type="button" id="tab-damm">DAMM V2</button></div>' +
      "<div><div><p>Base Token</p></div>" + '<div class="cursor-pointer">' + (s.picked ? token("base", "QFT", MINT.slice(0, 4) + "..." + MINT.slice(-4)) : token("base")) + amount("Base") + "</div></div>" +
      "<div><div><p>Quote Token</p><div>" + ["SOL", "USDC"].map((q) => '<button type="button" class="pill"><span>' + q + "</span></button>").join("") + "</div></div><div>" + token("quote", s.quote, SHORT[s.quote]) + amount("Quote") + "</div></div>" +
      "<div" + (s.picked ? "" : " inert") + ">" +
      (s.form === "damm" ? option("Fee Tier", s["Base Fee Mode"] === "Market Cap Scheduler" && s.adv ? ["1%", "2%"] : ["0.25%", "1%", "2%"])
        : '<div><div><span>Fee Preset</span><button type="button">Edit Presets</button></div>' + menuButton("preset", s.preset === "Custom" ? "Custom" : presetText(PRESETS.find((p) => p[0] === s.preset))) + "</div>" +
          (s.preset === "Custom" ? "<div><div>" + label(IS_PRO && s["Base Fee Mode"] !== "Fixed" ? "Ending Fee" : "Base Fee") + menuButton("fee", s.fee) + "</div><div>" + label(STEP) + menuButton("step", s.step) + "</div></div>" : "")) +
      "<div><div>" + label("Initial Price") + '</div><div><input id="price" aria-label="Initial price in ' + a + " per " + b + '" placeholder="0.00" value="' + s.price + '"><button type="button" id="invert" aria-label="Invert price"><span>' + a + "/" + b + "</span></button></div>" +
      '<button type="button" id="market" aria-label="Set initial price to the market price"><span>Market Price:</span><span>' + (HAS_MARKET && s.picked ? "<span>" + (s.inverted ? "99" : m[0]) + "</span> <span><span>" + a + "</span><span>/</span><span>" + b + "</span></span> <span>($0.19)</span>" : "-") + "</span></button></div>" +
      advanced() + '</div><button type="button">Cancel</button><button type="button" class="forbidden">Connect Wallet</button><button type="button" class="forbidden">Create Pool</button>';
    const on = (sel, type, fn) => dialog.querySelectorAll(sel).forEach((n) => n.addEventListener(type, fn));
    on(".forbidden, .mobile", "click", () => window.__forbiddenClicks++);
    on("#x", "click", close);
    on("#tab-dlmm", "click", () => { s.form = "dlmm"; draw(); });
    on("#tab-damm", "click", () => { s.form = "damm"; draw(); });
    on(".pill", "click", (e) => { const q = e.currentTarget.textContent; setTimeout(() => { s.quote = q; s.price = HAS_MARKET ? MARKET[q][1] : ""; draw(); }, 60); });
    on('.token[data-which="base"]', "click", openPicker);
    on("[data-set]", "click", (e) => { const b = e.currentTarget; s[b.dataset.set] = b.lastElementChild.textContent;
      if (IS_PRO && b.dataset.set === "Base Fee Mode") { s.preset = s["Base Fee Mode"] === "Fixed" ? "Print" : "Custom"; s.fee = s.step = "Select"; }
      draw(); });
    on("#adv", "click", () => { s.adv = !s.adv; draw(); });
    on("#invert", "click", () => { s.inverted = !s.inverted; draw(); });
    on("#price", "input", (e) => { s.price = e.target.value; });
    on('[aria-label="Base token amount"]', "input", (e) => { s.base = e.target.value; });
    on("#market", "click", () => { if (HAS_MARKET) setTimeout(() => { s.price = s.inverted ? "99" : MARKET[s.quote][1]; draw(); }, 60); });
    on("#comp", "blur", (e) => { s.comp = parseFloat(e.target.value) + "%"; e.target.value = s.comp; });
    menu("#preset", () => PRESETS.map(presetText).concat("Custom"), (i) => { const p = PRESETS[i]; s.preset = p ? p[0] : "Custom"; });
    menu("#fee", FEES, (_, text) => { s.fee = text; s.step = "Select"; });
    menu("#step", () => IS_PRO ? ["16", "128", "256"] : ["25", "100", "125"], (_, text) => { s.step = text; });
  }
  // Meteora looks the pool up after the fees change, so its warning arrives late
  if (${exists}) setInterval(() => { if (dialog && s.step === "125" && !dialog.querySelector("#exists")) setTimeout(() => { if (!dialog.querySelector("#exists")) dialog.append(el('<p id="exists">Pool Already Exists</p>')); }, 300); }, 50);
  // Like Radix menus: a click does nothing, ArrowDown opens, and the menu stays in the page while it closes
  function menu(sel, items, choose) {
    dialog.querySelector(sel)?.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown") return;
      const m = el('<div role="menu" data-state="open" aria-labelledby="' + sel.slice(1) + '"></div>');
      const shut = () => { m.dataset.state = "closed"; setTimeout(() => m.remove(), 150); };
      m.addEventListener("keydown", (k) => { if (k.key === "Escape") shut(); });
      items().forEach((markup, i) => { const it = el('<div role="menuitem">' + markup + "</div>"); it.addEventListener("click", () => { choose(i, it.textContent); shut(); draw(); }); m.append(it); });
      document.body.append(m);
    });
  }
  function openPicker() {
    const d = el('<div role="dialog" data-state="open"><h2>Select a token</h2><input placeholder="Search by token or CA"><div id="rows"></div></div>');
    d.querySelector("input").addEventListener("input", (e) => setTimeout(() => {
      if (e.target.value !== MINT) return;
      d.querySelector("#rows").innerHTML = '<div><button type="button" aria-label="Select QFT"></button><p>QFT</p><p>' + MINT.slice(0, 5) + "..." + MINT.slice(-5) + "</p></div>";
      d.querySelector("#rows button").addEventListener("click", () => { d.remove(); s.picked = true; s.price = HAS_MARKET ? MARKET[s.quote][1] : ""; draw(); });
    }, 80));
    document.body.append(d);
  }
  function close() { window.__closed++; dialog?.remove(); dialog = null; }
  window.openCreate = (form) => { s.form = form; dialog = el('<div role="dialog" data-state="open" tabindex="-1"></div>'); root.append(dialog); draw(); dialog.focus(); };
  // Like Radix dialogs: a press outside closes, and focus that leaves is pulled back
  const inside = (n) => !!n?.closest?.('[role="dialog"], [role="menu"]');
  document.addEventListener("pointerdown", (e) => { if (dialog && !inside(e.target)) close(); });
  document.addEventListener("focusin", (e) => { if (dialog && !inside(e.target)) dialog.focus(); });
  document.addEventListener("focusout", (e) => { if (dialog && e.relatedTarget && !inside(e.relatedTarget)) dialog.focus(); });
  if (location.pathname.startsWith("/create/") && location.pathname.endsWith("/standard")) setTimeout(() => { history.replaceState({}, "", "/create"); openCreate(s.form); }, 250);
</script></body></html>`;

async function stubMeteora(context, html) {
  await context.route(/^https:\/\/(app\.|www\.|edge\.)?meteora\.ag\//, (r) =>
    r.request().resourceType() !== "document" ? r.fulfill({ status: 204, body: "" }) : r.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
}

async function openCreateForm(page, form) {
  const [slug, name] = { damm: ["dammv2", "Create DAMM v2"], pro: ["dlmm-pro", "Create DLMM Pro"], dlmm: ["dlmm", "Create DLMM"] }[form];
  await page.goto(`https://app.meteora.ag/create/${slug}/standard?metagent_mint=${T.mint}`);
  await expect(page).toHaveURL("https://app.meteora.ag/create");
  await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText(name);
}

async function triggerFill(page, key = "Alt+1", { focusBody = true } = {}) {
  await expect(inShadow(page, "#metagent-qf")).toBeVisible({ timeout: 15000 });
  if (focusBody) await page.locator("body").click({ position: { x: 5, y: 300 } });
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

  test("the range survives Meteora's late reset after a one-sided amount", async ({ context, page }) => {
    const lateReset = `<script>for (const id of ["amt-token", "amt-sol"]) document.getElementById(id).addEventListener("input", () => setTimeout(() => {
      window.__resets = (window.__resets || 0) + 1; document.getElementById("min").value = "0%"; document.getElementById("max").value = "73.29%"; }, 320));</script></body>`;
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraDlmmPage.replace("</body>", lateReset));
    await page.goto(`https://app.meteora.ag/dlmm/${POOL}`);
    expect(await triggerFill(page)).toContain("-10% / 10%");
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.__resets)).toBeGreaterThan(0);
    await expect(page.locator("#min")).toHaveValue("-10%");
    await expect(page.locator("#max")).toHaveValue("10%");
  });

  test("a pool warning left over from the previous fees is not reported", async ({ context, page, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_quickfill: { createDlmm: [{ name: "Launch", quote: "SOL", priceOffset: "0", feeMode: "Quote", liquidityMining: false, baseFee: "1", binStep: "100" }] } });
    await mockApis(context, [T]);
    const stale = `<p id="stale" style="display:none">Pool Already Exists</p>`;
    await stubMeteora(context, meteoraCreatePage().replace("dialog.innerHTML = ", `if (s.preset === "Trench") setTimeout(() => { window.__stale = false; dialog?.querySelector("#stale")?.remove(); }, 400); dialog.innerHTML = (window.__stale === false ? "" : '${stale}') + `));
    await openCreateForm(page, "dlmm");
    expect(await triggerFill(page, "Alt+1", { focusBody: false })).toContain("1% / bin 100.");
    await page.waitForTimeout(1300);
    await expect(inShadow(page, ".metagent-qf-status")).not.toContainText("already exists");
    expect(await page.evaluate(() => window.__stale)).toBe(false);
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

  test("Create DLMM fills Meteora's dialog: tiny market price, presets, custom fees, typed price", async ({ context, page, serviceWorker }) => {
    const runCreate = async (strategy, opts) => {
      await storageSet(serviceWorker, { metagent_quickfill: { createDlmm: [{ name: "Launch", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100", ...strategy }] } });
      await mockApis(context, [T]);
      await stubMeteora(context, meteoraCreatePage(opts));
      await openCreateForm(page, "dlmm");
      const text = await triggerFill(page, "Alt+1", { focusBody: false });
      expect(await page.evaluate(() => [window.__forbiddenClicks, window.__closed])).toEqual([0, 0]);
      expect(page.metagentErrors).toEqual([]);
      return { text, state: await page.evaluate(() => window.__state) };
    };

    // 0.0<sub>7</sub>325 is 0.0000000325, never 0.07325
    const preset = await runCreate({ priceOffset: "-5" });
    expect(preset.text).toContain("price 0.000000030924905115 SOL, 1% / bin 100.");
    expect(preset.state).toMatchObject({ picked: true, price: "0.000000030924905115", preset: "Trench", "Fee Collection Mode": "Base + Quote" });

    const custom = await runCreate({ quote: "USDC", baseFee: "0.25", binStep: "125", feeMode: "Quote", liquidityMining: true });
    expect(custom.text).toContain("price 0.265499 USDC, 0.25% / bin 125. Liquidity mining skipped");
    expect(custom.state).toMatchObject({ quote: "USDC", preset: "Custom", fee: "0.25%", step: "125", "Fee Collection Mode": "Quote" });

    expect(custom.text).not.toContain("already exists");
    // The result shows at once; the note follows when Meteora has looked the pool up
    await runCreate({ baseFee: "0.25", binStep: "125" }, { exists: true });
    await expect(inShadow(page, ".metagent-qf-status")).toContainText("this pool already exists");

    const typed = await runCreate({ priceOffset: "-5" }, { picked: true, price: "0.5", market: false });
    expect(typed.text).toContain("your price 0.5 SOL (offset not applied)");
    expect(typed.state.price).toBe("0.5");

    expect((await runCreate({}, { market: false })).text).toContain("No market price for this token");
  });

  test("DLMM Pro pool: finds strategies by name in any order, including user curves, and explains the ones it can't use", async ({ context, page, serviceWorker }) => {
    const PRO_T = token({ seed: "qfpro", symbol: "PRT", pools: [{ type: "DLMM Pro", quote: "SOL", binStep: 64, baseFee: 0.5 }] });
    const runPro = async (strategy, opts) => {
      await storageSet(serviceWorker, { metagent_quickfill: { dlmmPro: [{ name: "Pro", tokenPct: "0", solAmount: "0.1", rangeDown: "30", rangeUp: "20", shape: "Spot", customShape: "", ...strategy }] } });
      await mockApis(context, [PRO_T]);
      await stubMeteora(context, meteoraProPage(opts));
      await page.goto(`https://app.meteora.ag/dlmm-pro/${PRO_T.pools[0].address}`);
      const text = await triggerFill(page);
      await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("DLMM Pro");
      expect(page.metagentErrors).toEqual([]);
      const state = await page.evaluate(() => ({ chip: document.querySelector('.chip[aria-pressed="true"]')?.lastElementChild.textContent, sol: document.getElementById("amt-y").value, min: document.getElementById("min").value, max: document.getElementById("max").value, unsafe: window.__forbiddenClicks + window.__manage, presses: window.__presses }));
      expect(state.unsafe).toBe(0);
      return { text, state };
    };

    // Reordered buttons; the range is the saved one although Meteora moved it when only SOL was typed
    const wave = await runPro({ shape: "Wave" }, { chips: ["Bid-Ask", "My ramp", "Wave", "Spot"], curves: ["My ramp"] });
    expect(wave.text).toContain("0.1 SOL, -30.08% / +19.84%, Wave.");
    expect(wave.state).toMatchObject({ chip: "Wave", sol: "0.1", min: "-30.08%", max: "+19.84%" });

    // Curves can carry names that are forbidden words elsewhere on the page
    for (const name of ["My ramp", "Max", "Confirm swap"]) {
      const custom = await runPro({ shape: "Custom", customShape: name }, { chips: ["Spot", name, "Curve"], curves: [name] });
      expect(custom.state.chip).toBe(name);
      expect(custom.text).toContain(`${name}.`);
    }

    const refused = [
      [{ shape: "Wave" }, { chips: ["Spot"] }, '"Wave" has no button on this page. Add it to your favorites under Manage.'],
      [{ shape: "Custom", customShape: "Ramp" }, { chips: ["Spot"], curves: ["Ramp"] }, '"Ramp" has no button on this page'],
      [{ shape: "Custom", customShape: "Ramp" }, { chips: ["Spot"] }, 'no curve named "Ramp"'],
      [{ shape: "Custom", customShape: "Ramp" }, { chips: ["Ramp", "Ramp"], curves: ["Ramp", "Ramp"] }, 'more than one curve is named "Ramp"'],
      [{ shape: "Spot" }, { chips: ["Spot"], curves: ["Spot"] }, 'you also have a curve named "Spot"'],
      [{}, { gated: true }, "DLMM Pro is in private beta"],
      [{ rangeDown: "0" }, {}, "A range on one side of the price takes only one token"],
    ];
    for (const [strategy, opts, expected] of refused) {
      const { text, state } = await runPro(strategy, opts);
      expect(text).toContain(expected);
      if (!strategy.rangeDown) expect(state.presses).toBe(0);
    }
  });

  test("DLMM Pro pool: finds the range fields next to an open position and while they are empty", async ({ context, page, serviceWorker }) => {
    const PRO_T = token({ seed: "qfpro", symbol: "PRT", pools: [{ type: "DLMM Pro", quote: "SOL", binStep: 64, baseFee: 0.5 }] });
    await storageSet(serviceWorker, { metagent_quickfill: { dlmmPro: [{ name: "Pro", tokenPct: "0", solAmount: "0.1", rangeDown: "30", rangeUp: "20", shape: "Spot", customShape: "" }] } });
    await mockApis(context, [PRO_T]);
    for (const opts of [{ openPosition: true }, { blankRange: true }]) {
      await stubMeteora(context, meteoraProPage(opts));
      await page.goto(`https://app.meteora.ag/dlmm-pro/${PRO_T.pools[0].address}`);
      expect.soft(await triggerFill(page), JSON.stringify(opts)).toContain("0.1 SOL, -30.08% / +19.84%, Spot.");
      expect(await page.evaluate(() => window.__forbiddenClicks)).toBe(0);
    }
  });

  test("Create DLMM Pro fills tick spacing, fee schedule and Advanced", async ({ context, page, serviceWorker }) => {
    const runCreate = async (strategy) => {
      await storageSet(serviceWorker, { metagent_quickfill: { createDlmmPro: [{ name: "Pro", quote: "SOL", priceOffset: "0", feeMode: "Fixed", schedulerType: "Linear", initialFee: "50", baseFee: "1", tickSpacing: "128", collection: "Base + Quote", dynamicFee: false, liquidityMining: true, ...strategy }] } });
      await mockApis(context, [T]);
      await stubMeteora(context, meteoraCreatePage());
      await openCreateForm(page, "pro");
      const text = await triggerFill(page, "Alt+1", { focusBody: false });
      expect(await page.evaluate(() => [window.__forbiddenClicks, window.__closed])).toEqual([0, 0]);
      expect(page.metagentErrors).toEqual([]);
      return { text, state: await page.evaluate(() => window.__state) };
    };
    const preset = await runCreate({});
    expect(preset.text).toContain("1% / tick 128.");
    expect(preset.state).toMatchObject({ preset: "Volatile", "Base Fee Mode": "Fixed", "Dynamic Fee": "No", "Fee Collection Mode": "Base + Quote", "Liquidity Mining": "Yes" });

    const custom = await runCreate({ baseFee: "1.5", tickSpacing: "256", dynamicFee: true, liquidityMining: false });
    expect(custom.state).toMatchObject({ preset: "Custom", fee: "1.5%", step: "256", "Dynamic Fee": "Yes", "Liquidity Mining": "No" });

    const timed = await runCreate({ feeMode: "Time Scheduler", schedulerType: "Exponential", initialFee: "99", collection: "Quote" });
    expect(timed.text).toContain("99% to 1% / tick 128.");
    expect(timed.state).toMatchObject({ "Base Fee Mode": "Time Scheduler", "Scheduler Type": "Exponential", "Starting Fee": "99%", fee: "1.000988%", step: "128", "Fee Collection Mode": "Quote" });
  });

  test("Create DAMM v2 fills Meteora's dialog, including the Advanced section", async ({ context, page, serviceWorker }) => {
    const runCreate = async (strategy) => {
      await storageSet(serviceWorker, { metagent_quickfill: { createDamm: [{ name: "Damm", quote: "SOL", basePct: "0", collection: "Base + Quote", compoundPct: "50", schedulerType: "Linear", initialFee: "50", dynamicFee: false, feeMode: "Fixed", feeTier: "2", ...strategy }] } });
      await mockApis(context, [T]);
      await stubMeteora(context, meteoraCreatePage());
      await openCreateForm(page, "damm");
      const text = await triggerFill(page, "Alt+1", { focusBody: false });
      expect(await page.evaluate(() => [window.__forbiddenClicks, window.__closed])).toEqual([0, 0]);
      expect(page.metagentErrors).toEqual([]);
      return { text, state: await page.evaluate(() => window.__state) };
    };
    const fixed = await runCreate({});
    expect(fixed.text).toContain("no base tokens, Fixed 2%.");
    expect(fixed.state).toMatchObject({ price: "0.0000000325525317", "Fee Tier": "2%", "Base Fee Mode": "Fixed", "Fee Collection Mode": "Base + Quote", "Dynamic Fee": "No", "Start Time": "Now" });

    const timed = await runCreate({ feeMode: "Time Scheduler", collection: "Quote + Compounding", initialFee: "99", feeTier: "0.25", dynamicFee: true });
    expect(timed.text).toContain("Time Scheduler 0.25%.");
    expect(timed.state).toMatchObject({ "Base Fee Mode": "Time Scheduler", "Scheduler Type": "Linear", "Starting Fee": "99%", "Fee Collection Mode": "Quote + Compounding", comp: "50%", "Dynamic Fee": "Yes", "Start Time": "Now" });
  });

  test("a token from a create link is added without a hotkey, once per form", async ({ context, page }) => {
    const status = inShadow(page, ".metagent-qf-status"), picked = () => page.evaluate(() => window.__state.picked);
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraCreatePage());
    for (const form of ["dlmm", "damm"]) {
      await openCreateForm(page, form);
      await expect.poll(picked).toBe(true);
      await expect(inShadow(page, ".metagent-qf-dot")).toHaveClass(/metagent-qf-dot-ok/);
    }
    // Only the token: price, fees and amounts stay as Meteora set them
    expect(await page.evaluate(() => window.__state)).toMatchObject({ quote: "SOL", "Fee Tier": "1%", base: "", adv: false });
    expect(await page.evaluate(() => [window.__forbiddenClicks, window.__closed, document.querySelectorAll('[role="dialog"]').length])).toEqual([0, 0, 1]);

    // Removed by the user: it stays removed when the form opens again
    await page.evaluate(() => { document.querySelector("#x").click(); window.__state.picked = false; });
    await expect(inShadow(page, "#metagent-qf")).toBeHidden();
    await page.evaluate(() => window.openCreate("damm"));
    await expect(inShadow(page, "#metagent-qf")).toBeVisible();
    await page.waitForTimeout(700);
    expect(await picked()).toBe(false);

    // DLMM Pro has no address of its own: the link opens /create and the token waits for the form
    await page.goto(`https://app.meteora.ag/create?metagent_mint=${T.mint}`);
    await page.waitForTimeout(600);
    await expect(inShadow(page, "#metagent-qf")).toBeHidden();
    await page.evaluate(() => window.openCreate("pro"));
    await expect.poll(picked).toBe(true);
    await inShadow(page, "#metagent-qf-pill").click();
    await expect(status).toHaveText("Token added. Press a hotkey to fill the rest.");
    expect(page.metagentErrors).toEqual([]);
  });

  test("adding the linked token keeps another token that is already chosen and never opens the form without a link", async ({ context, page }) => {
    await mockApis(context, [T]);
    const other = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
    await stubMeteora(context, meteoraCreatePage({ mint: other, picked: true }));
    await openCreateForm(page, "dlmm");
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => [document.querySelector('[data-which="base"]').textContent.includes("7GCi...W2hr"), document.querySelectorAll('[role="dialog"]').length])).toEqual([true, 1]);
    await expect(inShadow(page, ".metagent-qf-dot")).not.toHaveClass(/error/);

    await page.evaluate(() => sessionStorage.clear());
    await stubMeteora(context, meteoraCreatePage());
    await page.goto("https://app.meteora.ag/create/dlmm/standard");
    await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("Create DLMM");
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => window.__state.picked)).toBe(false);
  });

  test("a hotkey pressed while the linked token is being added takes over", async ({ context, page, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_quickfill: { createDlmm: [{ name: "Launch", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }] } });
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraCreatePage());
    for (const delay of [0, 40, 90, 140, 200]) {
      await openCreateForm(page, "dlmm");
      await page.waitForTimeout(delay);
      expect(await triggerFill(page, "Alt+1", { focusBody: false }), `after ${delay} ms`).toContain("Launch: price 0.0000000325525317 SOL, 1% / bin 100.");
      expect(await page.evaluate(() => [window.__forbiddenClicks, window.__closed, document.querySelectorAll('[role="dialog"]').length])).toEqual([0, 0, 1]);
    }
  });

  test("Create pill follows the dialog; its window neither closes the dialog nor loses focus", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraCreatePage());
    await openCreateForm(page, "dlmm");
    await page.locator("#tab-damm").click();
    await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("Create DAMM v2");
    await page.locator("#x").click();
    await expect(inShadow(page, "#metagent-qf")).toBeHidden();
    await page.evaluate(() => window.openCreate("dlmm"));
    await expect(inShadow(page, ".metagent-qf-pill-name")).toContainText("Create DLMM");

    await inShadow(page, "#metagent-qf-pill").click();
    const field = inShadow(page, "#metagent-qf-token"), partial = T.mint.slice(0, 20);
    await expect(field).toHaveValue(T.mint);
    await field.click();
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
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    expect(await page.evaluate(() => window.__closed)).toBe(1);
  });

  test("single-key hotkey & private key refusal in wallet field", async ({ context, page, serviceWorker, extensionId }) => {
    await mockApis(context, [T]);
    await stubMeteora(context, meteoraDlmmPage);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });

    const pop = await openPopup(context, extensionId, { tab: "settings" });
    await pop.locator("#metagent-popup-row-dlmm").click();
    await pop.locator("#metagent-sw-dlmm-hotkey").click();
    await pop.keyboard.press("1");
    await expect(pop.locator("#metagent-sw-dlmm-hotkey")).toHaveAttribute("aria-label", /currently 1\. No Alt or Ctrl/);
    await expect(pop.locator(".metagent-hotkey-warn-msg")).toHaveCount(1);
    await expect(pop.locator(".metagent-hotkey-conflict-msg")).toHaveCount(0);
    await pop.locator("#metagent-sw-dlmm-save").click();
    await expect(pop.locator(".metagent-sw-message")).toContainText("Saved");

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
