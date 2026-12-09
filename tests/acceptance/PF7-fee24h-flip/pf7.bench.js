// @ts-check
// Hidden black-box benchmark PF7-fee24h-flip (helpers shared with PF6): Portfolio tab grouped per pool (Meteora-like), USD/SOL switch,
// no loading boxes, and the full-width wallet drawer with copy / more (rename, delete).
// Positions are answered from the test side by wrapping runtime.sendMessage (METAGENT_FETCH_WALLET_LP) in the popup.
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { test, expect, address } = await imp("tests/e2e/fixtures.js");

const TYPE = "METAGENT_FETCH_WALLET_LP";
const KEY_WALLETS = "metagent_portfolio_wallets";
const KEY_SELECTED = "metagent_portfolio_selected";
const KEY_UNIT = "metagent_portfolio_unit";
const NOW = Math.floor(Date.now() / 1000);
const W = (seed) => address(`pf7-wallet:${seed}`);

let posN = 0;
const tok = (symbol, amount, usd, sol) => ({ symbol, amount, usd, sol });
/** An open LpPosition as the background replies with it */
function pos({ pool = "P", name = "POP / SOL", type = "DLMM", valueUsd = 100, valueSol = valueUsd / 150, pnlUsd = 5, pnlPct = 5,
  pnlSol = pnlUsd / 150, pnlSolPct = pnlPct, depositUsd = valueUsd, depositSol = depositUsd / 150, minPrice = 1.5, maxPrice = 2.5,
  activePrice = 2, unclaimedUsd = 1, unclaimedSol = unclaimedUsd / 150, balanceX, balanceY, unclaimedX, unclaimedY, createdAt = NOW - 3 * 3600, fee24hPct = null } = {}) {
  const id = ++posN;
  const poolAddr = address(`pf7-pool:${pool}`);
  const [sx, sy] = name.split(" / ");
  const dlmm = type === "DLMM";
  return {
    address: address(`pf7-pos:${pool}:${id}`), pool: poolAddr, type, name, status: "open",
    base: { mint: address(`pf6-mint:${sx}`), symbol: sx },
    inRange: dlmm ? true : null, createdAt, closedAt: null, holdSec: NOW - createdAt,
    depositUsd, depositSol, withdrawUsd: 0, withdrawSol: 0, feesUsd: unclaimedUsd, feesSol: unclaimedSol,
    valueUsd, valueSol, pnlUsd, pnlPct, pnlSol, pnlSolPct,
    minPrice: dlmm ? minPrice : null, maxPrice: dlmm ? maxPrice : null, lowerBinId: dlmm ? -10 : null, upperBinId: dlmm ? 10 : null,
    activePrice: dlmm ? activePrice : null, binStep: dlmm ? 80 : null, baseFeePct: dlmm ? 0.8 : null,
    balanceX: balanceX ?? tok(sx, 12.5, valueUsd * 0.7, valueSol == null ? null : valueSol * 0.7),
    balanceY: balanceY ?? tok(sy, 0.75, valueUsd * 0.3, valueSol == null ? null : valueSol * 0.3),
    unclaimedX: unclaimedX ?? tok(sx, 3.25, unclaimedUsd * 0.6, unclaimedSol == null ? null : unclaimedSol * 0.6),
    unclaimedY: unclaimedY ?? tok(sy, 0.15, unclaimedUsd * 0.4, unclaimedSol == null ? null : unclaimedSol * 0.4),
    unclaimedUsd, unclaimedSol, fee24hPct,
    meteoraUrl: dlmm ? `https://app.meteora.ag/dlmm/${poolAddr}` : `https://app.meteora.ag/damm/${poolAddr}`,
  };
}

// ── In-page stub (before the popup's own code) ──
function benchInit({ type, data }) {
  const B = { data, log: [], held: [], hold: false, installed: false, copied: [], sawLoadingText: [], sawSkeleton: false };
  // @ts-ignore
  globalThis.__bench = B;
  B.release = () => { const h = B.held.splice(0); h.forEach((f) => f()); };
  const answer = (msg) => {
    const d = B.data[msg.wallet];
    const page = Number(msg.page) || 1;
    const positions = (d && d.pages && d.pages[page - 1]) || [];
    const hasMore = !!(d && d.pages && page < d.pages.length);
    return { success: true, page, positions, settled: true, hasMore, lastPage: hasMore ? null : page, pagesKnown: page, failed: [], scanCapped: false, waitMs: 0 };
  };
  const wrap = (api) => {
    const rt = api?.runtime;
    if (!rt || typeof rt.sendMessage !== "function" || rt.sendMessage.__benchFake) return;
    const orig = rt.sendMessage.bind(rt);
    const fake = function (...args) {
      const msg = args.find((a) => a && typeof a === "object" && typeof a.type === "string");
      if (msg && msg.type === type) {
        B.log.push(JSON.parse(JSON.stringify(msg)));
        const reply = answer(msg);
        const p = new Promise((res) => {
          const go = () => setTimeout(() => res(JSON.parse(JSON.stringify(reply))), 20);
          if (B.hold) B.held.push(go); else go();
        });
        const cb = args.find((a) => typeof a === "function");
        if (cb) { p.then(cb); return undefined; }
        return p;
      }
      return orig(...args);
    };
    fake.__benchFake = true;
    try { rt.sendMessage = fake; } catch {}
    if (rt.sendMessage !== fake) { try { Object.defineProperty(rt, "sendMessage", { value: fake, configurable: true, writable: true }); } catch {} }
    if (rt.sendMessage === fake) B.installed = true;
  };
  // @ts-ignore
  wrap(globalThis.chrome);
  // @ts-ignore
  if (globalThis.browser && globalThis.browser !== globalThis.chrome) wrap(globalThis.browser);
  // Clipboard: record writes (async API and execCommand copy)
  try {
    const c = navigator.clipboard;
    if (c) {
      const rec = async (t) => { B.copied.push(String(t)); };
      try { c.writeText = rec; } catch {}
      if (c.writeText !== rec) Object.defineProperty(c, "writeText", { value: rec, configurable: true });
    }
  } catch {}
  document.addEventListener("copy", () => {
    const a = document.activeElement;
    // @ts-ignore
    const t = a && "value" in a && typeof a.value === "string" && a.value ? a.value : String(getSelection() || "");
    if (t) B.copied.push(t);
  }, true);
  // Watch for any temporary loading box / skeleton, the whole popup life
  const scan = () => {
    const root = document.body;
    if (!root) return;
    const txt = root.innerText || root.textContent || "";
    for (const w of ["Loading positions…", "Loading more positions…", "Loading positions...", "Loading more positions..."]) if (txt.includes(w) && !B.sawLoadingText.includes(w)) B.sawLoadingText.push(w);
    if (root.querySelector(".is-skeleton")) B.sawSkeleton = true;
    // also look inside open shadow roots
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) {
        const t = el.shadowRoot.textContent || "";
        if (/Loading (more )?positions/.test(t) && !B.sawLoadingText.includes("shadow")) B.sawLoadingText.push("shadow");
        if (el.shadowRoot.querySelector(".is-skeleton")) B.sawSkeleton = true;
      }
    }
  };
  const start = () => { new MutationObserver(scan).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true }); scan(); };
  if (document.documentElement) start(); else document.addEventListener("readystatechange", start, { once: true });
}

// ── Helpers ──
const localSet = (sw, v) => sw.evaluate((x) => chrome.storage.local.set(x), v);
const localGet = (sw, k) => sw.evaluate((key) => chrome.storage.local.get(key).then((r) => r[key]), k);
const seedWallets = (sw, list) => localSet(sw, { [KEY_WALLETS]: list.map(([a, n]) => ({ address: a, name: n })) });
const pages = (...list) => ({ pages: list });

async function open(context, extensionId, { data = {}, hold = false } = {}) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  pop.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  // @ts-ignore
  pop.benchErrors = errors;
  await pop.setViewportSize({ width: 420, height: 600 });
  await pop.addInitScript(benchInit, { type: TYPE, data });
  if (hold) await pop.addInitScript(() => { /** @type {any} */ (globalThis).__bench.hold = true; });
  await pop.goto(`chrome-extension://${extensionId}/popup.html`);
  const tab = pop.locator("#metagent-popup-tab-portfolio");
  await expect(tab).toBeVisible({ timeout: 15000 });
  if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
  await expect(panel(pop)).toBeVisible();
  expect(await pop.evaluate(() => /** @type {any} */ (globalThis).__bench?.installed), "bench stub installed").toBe(true);
  await pop.mouse.move(1, 1);
  return pop;
}
const errorsOf = (pop) => /** @type {any} */ (pop).benchErrors;
const bench = (pop, expr) => pop.evaluate(expr);
const panel = (pop) => pop.locator("#metagent-popup-panel-portfolio");
const list = (pop) => panel(pop).getByRole("list", { name: "Open positions", exact: true });
const cards = (pop) => list(pop).locator(":scope > li");
const header = (card) => card.locator("button[aria-expanded]").first();
const total = (pop) => pop.locator("#metagent-portfolio-total");
const pnl = (pop) => pop.locator("#metagent-portfolio-pnl");
const profile = (pop) => pop.locator("#metagent-portfolio-wallets");
const refresh = (pop) => pop.locator("#metagent-portfolio-refresh");
const drawer = (pop) => pop.locator('.metagent-wd[role="dialog"]');
const unitBtn = (pop, u) => panel(pop).getByRole("button", { name: u, exact: true });
const textOf = (loc) => loc.evaluate((e) => (/** @type {HTMLElement} */ (e).innerText || e.textContent || "").replace(/\s+/g, " ").trim());
const money = (n) => {
  const [i, f] = Math.abs(n).toFixed(2).split(".");
  return `\\$\\s*${i.replace(/\B(?=(\d{3})+(?!\d))/g, "[,\\s ]?")}\\.${f}`;
};

/** Visually shown: not display/visibility hidden, not opacity 0 (self or ancestor), has a size */
const shown = (loc) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  for (let e = el; e && e.nodeType === 1; e = e.parentElement || /** @type {any} */ (e.getRootNode()).host) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse" || parseFloat(cs.opacity) < 0.05) return false;
  }
  return true;
}).catch(() => false);

/** Rows of an expanded card: for each "Opened … ago" text, the nearest ancestor holding a Meteora link (one row per position) */
const positionRows = (card) => card.evaluate((c) => {
  const isMeteoraLink = (a) => /Meteora/i.test(`${a.getAttribute("aria-label") || ""} ${a.textContent || ""} ${a.getAttribute("title") || ""}`);
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const opened = [...c.querySelectorAll("*")].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && /Opened/.test(n.textContent || "")));
  const out = [];
  for (const o of opened) {
    let e = o;
    while (e && e !== c && !([...e.querySelectorAll("a")].some(isMeteoraLink) && e.textContent.match(/Opened/g).length === 1)) e = e.parentElement;
    if (!e || e === c) { out.push({ text: (o.parentElement?.innerText || "").replace(/\s+/g, " "), link: null }); continue; }
    const a = [...e.querySelectorAll("a")].find(isMeteoraLink);
    out.push({ text: (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim(), link: a ? a.getAttribute("href") : null });
  }
  return out;
});

async function openDrawer(pop) {
  if (!(await drawer(pop).isVisible().catch(() => false))) await profile(pop).click();
  await expect(drawer(pop)).toBeVisible();
  await pop.waitForTimeout(400); // slide-in
}
const drawerRows = (pop) => drawer(pop).locator("li").filter({ has: pop.getByRole("button", { name: /^Copy address of / }) });
const rowOf = (pop, label) => drawer(pop).locator("li").filter({ has: pop.getByRole("button", { name: `Copy address of ${label}`, exact: true }) });
const copyBtn = (pop, label) => drawer(pop).getByRole("button", { name: `Copy address of ${label}`, exact: true });
const moreBtn = (pop, label) => drawer(pop).getByRole("button", { name: `Wallet options for ${label}`, exact: true });

// Scenario: wallet A with two DLMM pools and one DAMM v2 pool
function scenarioA() {
  const big1 = pos({ pool: "POP", name: "POP / SOL", valueUsd: 300, pnlUsd: 30, pnlPct: 10, depositUsd: 300, unclaimedUsd: 1.25, minPrice: 1.5, maxPrice: 2.5, activePrice: 2.25 });
  const big2 = pos({ pool: "POP", name: "POP / SOL", valueUsd: 100, pnlUsd: -10, pnlPct: -10, depositUsd: 100, unclaimedUsd: 0.75, minPrice: 3.5, maxPrice: 4.5, activePrice: 2.25,
    balanceX: tok("POP", 7.25, 70, 0.4667), balanceY: tok("SOL", 0.2, 30, 0.2) });
  const mid = pos({ pool: "MID", name: "MID / SOL", valueUsd: 120, pnlUsd: 2, pnlPct: 2 });
  const damm = pos({ pool: "DMM", name: "DMM / USDC", type: "DAMM v2", valueUsd: 50, pnlUsd: 1, pnlPct: 2 });
  return { list: [mid, big2, damm, big1], big1, big2, mid, damm };
}

/** Texts of the visible elements whose own text includes "Fee/24h", taken from their parent (label + value) */
const feeTexts = (scope) => scope.evaluate((c) => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  return [...c.querySelectorAll("*")].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && /Fee\s*\/\s*24h/i.test(n.textContent || "")))
    .map((e) => ((e.parentElement?.innerText || e.parentElement?.textContent || "")).replace(/\s+/g, " ").trim());
});
const flipBtn = (card) => card.getByRole("button", { name: "Flip price", exact: true });
const visText = (loc) => loc.evaluate((e) => (/** @type {HTMLElement} */ (e).innerText || "").replace(/\s+/g, " "));
const cardNamed = (pop, name) => cards(pop).filter({ hasText: name });

function feeScenario() {
  const a1 = pos({ pool: "FEE", name: "FEE / SOL", valueUsd: 46.31, valueSol: 0.3, pnlUsd: 1, pnlPct: 3, fee24hPct: 0.15, minPrice: 1.5, maxPrice: 2.5 });
  const a2 = pos({ pool: "FEE", name: "FEE / SOL", valueUsd: 9.61, valueSol: 0.06, pnlUsd: 1, pnlPct: 3, fee24hPct: 0.48, minPrice: 3.5, maxPrice: 4.5 });
  const nul = pos({ pool: "NUL", name: "NUL / SOL", valueUsd: 20, pnlUsd: 1, pnlPct: 3, fee24hPct: null });
  return [a1, a2, nul];
}

test.describe("PF7 Fee/24h", () => {
  test("collapsed pool header shows the value-weighted Fee/24h; rows show their own; null → —", async ({ context, extensionId, serviceWorker }) => {
    const a = W("fee-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages(feeScenario()) } });
    await expect(cards(pop)).toHaveCount(2, { timeout: 15000 });
    const fee = cardNamed(pop, "FEE / SOL");
    const ft = await feeTexts(fee);
    expect(ft.length, `Fee/24h label in the collapsed header (${JSON.stringify(ft)})`).toBeGreaterThan(0);
    expect(ft.join(" | "), "pool Fee/24h 0.21% (weighted by value: 9.61×0.48 + 46.31×0.15)").toMatch(/0\.21\s*%/);
    expect(await visText(fee), "no unweighted average 0.32% / 0.31% shown").not.toMatch(/0\.3[12]\s*%/);
    const nul = cardNamed(pop, "NUL / SOL");
    const nt = await feeTexts(nul);
    expect(nt.length, "Fee/24h label also when null").toBeGreaterThan(0);
    expect(nt.join(" | "), "null fee → —").toMatch(/—/);
    // expand: each position row with its own Fee/24h
    await header(fee).click();
    await expect.poll(async () => (await positionRows(fee)).length).toBe(2);
    const rows = await positionRows(fee);
    // rows sorted by value: 46.31 (0.15%) first, 9.61 (0.48%) second
    expect(rows[0].text).toMatch(/Fee\s*\/\s*24h/i);
    expect(rows[0].text, "row 1 Fee/24h 0.15%").toMatch(/0\.15\s*%/);
    expect(rows[1].text).toMatch(/Fee\s*\/\s*24h/i);
    expect(rows[1].text, "row 2 Fee/24h 0.48%").toMatch(/0\.48\s*%/);
    // header still shows the pool figure while expanded
    expect((await feeTexts(fee)).join(" | ")).toMatch(/0\.21\s*%/);
    await header(nul).click();
    await expect.poll(async () => (await positionRows(nul)).length).toBe(1);
    const nr = (await positionRows(nul))[0].text;
    expect(nr).toMatch(/Fee\s*\/\s*24h\s*—|—\s*Fee\s*\/\s*24h/i);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Fee/24h in SOL mode is weighted by SOL value", async ({ context, extensionId, serviceWorker }) => {
    const a = W("fees-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    await localSet(serviceWorker, { [KEY_UNIT]: "sol" });
    // USD weights → 0.2067%; SOL weights (0.1 vs 0.9) → (0.48×0.1 + 0.15×0.9)/1 = 0.183 → 0.18%
    const p1 = pos({ pool: "FS", name: "FSS / SOL", valueUsd: 9.61, valueSol: 0.1, fee24hPct: 0.48 });
    const p2 = pos({ pool: "FS", name: "FSS / SOL", valueUsd: 46.31, valueSol: 0.9, fee24hPct: 0.15 });
    const pop = await open(context, extensionId, { data: { [a]: pages([p1, p2]) } });
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    expect((await feeTexts(cards(pop).first())).join(" | ")).toMatch(/0\.18\s*%/);
    await unitBtn(pop, "USD").click();
    await expect.poll(async () => (await feeTexts(cards(pop).first())).join(" | ")).toMatch(/0\.21\s*%/);
  });
});

function flipScenario() {
  const t1 = pos({ pool: "TST", name: "TEST / SOL", valueUsd: 300, activePrice: 1.05, minPrice: 1.5, maxPrice: 2.5 });
  const t2 = pos({ pool: "TST", name: "TEST / SOL", valueUsd: 100, activePrice: 1.05, minPrice: 0.8, maxPrice: 1.25 });
  const other = pos({ pool: "OTH", name: "OTH / SOL", valueUsd: 80, activePrice: 4, minPrice: 3, maxPrice: 5 });
  const damm = pos({ pool: "DMV", name: "DMV / USDC", type: "DAMM v2", valueUsd: 60 });
  const noPrice = pos({ pool: "NOP", name: "NOP / SOL", valueUsd: 40, activePrice: null });
  return [t1, t2, other, damm, noPrice];
}

test.describe("PF7 price flip", () => {
  test("flip button: per DLMM pool, outside the header button, collapsed and expanded; Y per X ↔ X per Y", async ({ context, extensionId, serviceWorker }) => {
    const a = W("flip-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages(flipScenario()) } });
    await expect(cards(pop)).toHaveCount(4, { timeout: 15000 });
    const card = cardNamed(pop, "TEST / SOL");
    const flip = flipBtn(card);
    await expect(flip).toHaveCount(1);
    await expect(flip).toBeVisible();
    await expect(flip).toHaveAttribute("aria-pressed", "false");
    expect(await flip.evaluate((b) => !b.parentElement?.closest("button") && !b.closest("[aria-expanded]")), "flip is not inside the expand header button").toBe(true);
    await expect(header(card)).toHaveAttribute("aria-expanded", "false");
    let t = await visText(card);
    expect(t, "price 1.05").toMatch(/1\.050*/);
    expect(t, "label SOL/TEST").toMatch(/SOL\s*\/\s*TEST/);
    // other cards
    await expect(flipBtn(cardNamed(pop, "DMV / USDC")), "DAMM v2: no flip").toHaveCount(0);
    await expect(flipBtn(cardNamed(pop, "NOP / SOL")), "no active price: no flip").toHaveCount(0);
    await expect(flipBtn(cardNamed(pop, "OTH / SOL"))).toHaveCount(1);
    // flip while collapsed
    await flip.click();
    await expect(flip).toHaveAttribute("aria-pressed", "true");
    await expect(header(card), "flip does not expand").toHaveAttribute("aria-expanded", "false");
    t = await visText(card);
    expect(t, "flipped price 0.9524").toMatch(/0\.9524/);
    expect(t, "flipped label TEST/SOL").toMatch(/TEST\s*\/\s*SOL/);
    expect(t, "no SOL/TEST label once flipped").not.toMatch(/SOL\s*\/\s*TEST/);
    await expect(flipBtn(cardNamed(pop, "OTH / SOL")), "other pool unaffected").toHaveAttribute("aria-pressed", "false");
    expect(await visText(cardNamed(pop, "OTH / SOL"))).toMatch(/SOL\s*\/\s*OTH/);
    // expand: ranges flipped
    await header(card).click();
    await expect(header(card)).toHaveAttribute("aria-expanded", "true");
    await expect(flip, "flip visible while expanded").toBeVisible();
    await expect(flip, "flip survives expand").toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await positionRows(card)).length).toBe(2);
    let rows = await positionRows(card);
    expect(rows[0].text, "row 1: 1/2.5 - 1/1.5").toMatch(/0\.40*\s*[-–—]\s*0\.6667/);
    expect(rows[1].text, "row 2: 1/1.25 - 1/0.8").toMatch(/0\.80*\s*[-–—]\s*1\.250*/);
    for (const r of rows) {
      expect(r.text).toMatch(/TEST per SOL/);
      expect(r.text).not.toMatch(/SOL per TEST/);
    }
    // USD → SOL repaint keeps the flip
    await unitBtn(pop, "SOL").click();
    await expect(total(pop)).toHaveText(/SOL/);
    await expect(flipBtn(card)).toHaveAttribute("aria-pressed", "true");
    expect(await visText(card)).toMatch(/0\.9524/);
    // data landing again (refresh) keeps it
    await refresh(pop).click();
    await expect(refresh(pop)).not.toHaveAttribute("aria-busy", "true", { timeout: 15000 });
    await pop.waitForTimeout(300);
    await expect(flipBtn(card)).toHaveAttribute("aria-pressed", "true");
    expect(await visText(card)).toMatch(/0\.9524/);
    // collapse / expand keeps it
    await header(card).click();
    await expect(header(card)).toHaveAttribute("aria-expanded", "false");
    await expect(flipBtn(card)).toHaveAttribute("aria-pressed", "true");
    await header(card).click();
    await expect(header(card)).toHaveAttribute("aria-expanded", "true");
    // unflip
    await flipBtn(card).click();
    await expect(flipBtn(card)).toHaveAttribute("aria-pressed", "false");
    await expect(header(card), "unflip does not toggle expand").toHaveAttribute("aria-expanded", "true");
    t = await visText(card);
    expect(t).toMatch(/1\.050*/);
    expect(t).toMatch(/SOL\s*\/\s*TEST/);
    expect(t).not.toMatch(/0\.9524/);
    await expect.poll(async () => (await positionRows(card)).length).toBe(2);
    rows = await positionRows(card);
    expect(rows[0].text).toMatch(/1\.50*\s*[-–—]\s*2\.50*/);
    expect(rows[1].text).toMatch(/0\.80*\s*[-–—]\s*1\.250*/);
    for (const r of rows) expect(r.text).toMatch(/SOL per TEST/);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("flip with keyboard; Enter on the flip does not expand the card", async ({ context, extensionId, serviceWorker }) => {
    const a = W("flipk-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages(flipScenario()) } });
    await expect(cards(pop)).toHaveCount(4, { timeout: 15000 });
    const card = cardNamed(pop, "TEST / SOL");
    await flipBtn(card).focus();
    await pop.keyboard.press("Enter");
    await expect(flipBtn(card)).toHaveAttribute("aria-pressed", "true");
    await expect(header(card)).toHaveAttribute("aria-expanded", "false");
    await pop.keyboard.press("Space");
    await expect(flipBtn(card)).toHaveAttribute("aria-pressed", "false");
    await expect(header(card)).toHaveAttribute("aria-expanded", "false");
    const axe = await new AxeBuilder({ page: pop }).include("#metagent-popup-panel-portfolio").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    expect(errorsOf(pop)).toEqual([]);
  });
});
