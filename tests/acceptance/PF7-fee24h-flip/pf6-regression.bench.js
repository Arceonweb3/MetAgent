// @ts-check
// Hidden black-box benchmark PF6-meteora-rows: Portfolio tab grouped per pool (Meteora-like), USD/SOL switch,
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
const W = (seed) => address(`pf6-wallet:${seed}`);

let posN = 0;
const tok = (symbol, amount, usd, sol) => ({ symbol, amount, usd, sol });
/** An open LpPosition as the background replies with it */
function pos({ pool = "P", name = "POP / SOL", type = "DLMM", valueUsd = 100, valueSol = valueUsd / 150, pnlUsd = 5, pnlPct = 5,
  pnlSol = pnlUsd / 150, pnlSolPct = pnlPct, depositUsd = valueUsd, depositSol = depositUsd / 150, minPrice = 1.5, maxPrice = 2.5,
  activePrice = 2, unclaimedUsd = 1, unclaimedSol = unclaimedUsd / 150, balanceX, balanceY, unclaimedX, unclaimedY, createdAt = NOW - 3 * 3600 } = {}) {
  const id = ++posN;
  const poolAddr = address(`pf6-pool:${pool}`);
  const [sx, sy] = name.split(" / ");
  const dlmm = type === "DLMM";
  return {
    address: address(`pf6-pos:${pool}:${id}`), pool: poolAddr, type, name, status: "open",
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
    unclaimedUsd, unclaimedSol,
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

test.describe("PF6 Meteora-style pool cards", () => {
  test("one card per pool, sorted by value; collapsed header: pair, bin step · fee, PnL %, balance, fees, price", async ({ context, extensionId, serviceWorker }) => {
    const a = W("g-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const s = scenarioA();
    const pop = await open(context, extensionId, { data: { [a]: pages(s.list) } });
    await expect(cards(pop), "3 pools → 3 cards (not 4 positions)").toHaveCount(3, { timeout: 15000 });
    await expect(total(pop)).toHaveText(new RegExp(money(570)));
    const texts = await cards(pop).evaluateAll((ls) => ls.map((l) => (/** @type {HTMLElement} */ (l).innerText || "").replace(/\s+/g, " ")));
    expect(texts.map((t) => (t.match(/POP \/ SOL|MID \/ SOL|DMM \/ USDC/) || [""])[0]), "pools by total value: POP 400, MID 120, DMM 50").toEqual(["POP / SOL", "MID / SOL", "DMM / USDC"]);
    const first = cards(pop).first();
    await expect(header(first)).toHaveAttribute("aria-expanded", "false");
    const t = texts[0];
    expect(t, "bin step and fee").toMatch(/Bin step 80\s*·\s*Fee\s*0\.80?\s*%/);
    expect(t, "pool PnL +$20.00").toMatch(new RegExp(`\\+\\s*${money(20)}`));
    expect(t, "pool PnL % 5.00%").toMatch(/\+?5(\.0+)?\s*%/);
    expect(t, "total balance $400.00").toMatch(new RegExp(money(400)));
    expect(t, "unclaimed fees $2.00").toMatch(new RegExp(money(2)));
    expect(t, "current price 2.25").toMatch(/2\.25/);
    // collapsed: positions not shown
    expect((await positionRows(first)).length, "collapsed card shows no position rows").toBe(0);
    // DAMM v2 group: no bin step
    expect(texts[2]).not.toMatch(/Bin step/i);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("expanding a pool card shows one row per position: range, Opened … ago, PnL %, token balances, token fees, Meteora link", async ({ context, extensionId, serviceWorker }) => {
    const a = W("x-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const s = scenarioA();
    const pop = await open(context, extensionId, { data: { [a]: pages(s.list) } });
    await expect(cards(pop)).toHaveCount(3, { timeout: 15000 });
    const first = cards(pop).first();
    await header(first).click();
    await expect(header(first)).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => (await positionRows(first)).length, { message: "two position rows" }).toBe(2);
    const rows = await positionRows(first);
    // sorted by value: big1 (300) first
    expect(rows[0].text, "row 1 range 1.5 - 2.5").toMatch(/1\.50*\s*[-–—]\s*2\.50*/);
    expect(rows[1].text, "row 2 range 3.5 - 4.5").toMatch(/3\.50*\s*[-–—]\s*4\.50*/);
    for (const r of rows) {
      expect(r.text).toMatch(/Opened\s+\S.*ago/);
      expect(r.link, "a Meteora link per row").toMatch(/meteora\.ag/);
    }
    expect(rows[0].text, "PnL +$30.00").toMatch(new RegExp(`\\+\\s*${money(30)}`));
    expect(rows[0].text, "PnL 10%").toMatch(/10(\.0+)?\s*%/);
    expect(rows[0].text, "balance $300.00").toMatch(new RegExp(money(300)));
    expect(rows[0].text, "token X amount 12.5 POP").toMatch(/12\.5/);
    expect(rows[0].text).toMatch(/POP/);
    expect(rows[0].text, "token Y amount 0.75 SOL").toMatch(/0\.75/);
    expect(rows[0].text).toMatch(/SOL/);
    expect(rows[0].text, "unclaimed fees $1.25").toMatch(new RegExp(money(1.25)));
    expect(rows[0].text, "fee token X 3.25").toMatch(/3\.25/);
    expect(rows[0].text, "fee token Y 0.15").toMatch(/0\.15/);
    expect(rows[1].text, "row 2 PnL -$10.00").toMatch(new RegExp(`[-−]\\s*${money(10)}`));
    expect(rows[1].text, "row 2 balance token X 7.25").toMatch(/7\.25/);
    await expect(first.getByRole("link", { name: /Meteora/ }).first()).toBeVisible();
    // collapse again
    await header(first).click();
    await expect(header(first)).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => (await positionRows(first)).length).toBe(0);
    // DAMM v2 card expands without a bin step
    const damm = cards(pop).nth(2);
    await header(damm).click();
    await expect.poll(async () => (await positionRows(damm)).length).toBe(1);
    expect(await textOf(damm)).not.toMatch(/Bin step/i);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("USD/SOL switch: SOL shows hero, PnL and cards in SOL, no $ in cards; persists and is restored", async ({ context, extensionId, serviceWorker }) => {
    const a = W("u-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const p1 = pos({ pool: "S1", name: "AAA / SOL", valueUsd: 600, valueSol: 40, pnlUsd: 150, pnlSol: 1.5, unclaimedSol: 0.02 });
    const p2 = pos({ pool: "S2", name: "BBB / SOL", valueUsd: 238.8, valueSol: 15.92, pnlUsd: 37, pnlSol: 0.25, unclaimedSol: 0.01 });
    const p3 = pos({ pool: "S3", name: "CCC / USDC", valueUsd: 10, valueSol: null, pnlUsd: 1, pnlSol: null, pnlSolPct: null, depositSol: null, unclaimedSol: null });
    const data = { [a]: pages([p1, p2, p3]) };
    const pop = await open(context, extensionId, { data });
    await expect(cards(pop)).toHaveCount(3, { timeout: 15000 });
    await expect(unitBtn(pop, "USD")).toHaveAttribute("aria-pressed", "true");
    await expect(unitBtn(pop, "SOL")).toHaveAttribute("aria-pressed", "false");
    await expect(total(pop)).toHaveText(new RegExp(money(848.8)));
    await unitBtn(pop, "SOL").click();
    await expect(unitBtn(pop, "SOL")).toHaveAttribute("aria-pressed", "true");
    await expect(unitBtn(pop, "USD")).toHaveAttribute("aria-pressed", "false");
    await expect(total(pop)).toHaveText(/55\.92\s*SOL/);
    await expect(total(pop)).not.toHaveText(/\$/);
    await expect(pnl(pop)).toHaveText(/1\.75\s*SOL/);
    await expect.poll(() => localGet(serviceWorker, KEY_UNIT)).toBe("sol");
    const lt = await textOf(list(pop));
    expect(lt, "no $ amounts in cards in SOL mode").not.toMatch(/\$/);
    expect(lt).toMatch(/40(\.00?)?\s*SOL/);
    const ccc = cards(pop).filter({ hasText: "CCC / USDC" });
    expect(await textOf(ccc), "null SOL values shown as —").toMatch(/—/);
    // expanded rows in SOL too
    await header(cards(pop).first()).click();
    await expect.poll(async () => (await positionRows(cards(pop).first())).length).toBe(1);
    expect(await textOf(list(pop))).not.toMatch(/\$/);
    expect(errorsOf(pop)).toEqual([]);
    await pop.close();
    // restored on next open
    const pop2 = await open(context, extensionId, { data });
    await expect(cards(pop2)).toHaveCount(3, { timeout: 15000 });
    await expect(unitBtn(pop2, "SOL")).toHaveAttribute("aria-pressed", "true");
    await expect(total(pop2)).toHaveText(/55\.92\s*SOL/);
    // and back to USD
    await unitBtn(pop2, "USD").click();
    await expect(total(pop2)).toHaveText(new RegExp(money(848.8)));
    await expect.poll(() => localGet(serviceWorker, KEY_UNIT)).toBe("usd");
    expect(errorsOf(pop2)).toEqual([]);
  });

  test("stored unit 'sol' is used at open; an unknown stored unit falls back to USD", async ({ context, extensionId, serviceWorker }) => {
    const a = W("us-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const data = { [a]: pages([pos({ pool: "Q", name: "QQQ / SOL", valueUsd: 300, valueSol: 2 })]) };
    await localSet(serviceWorker, { [KEY_UNIT]: "sol" });
    let pop = await open(context, extensionId, { data });
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(total(pop)).toHaveText(/\b2(\.00?)?\s*SOL/);
    await pop.close();
    await localSet(serviceWorker, { [KEY_UNIT]: "eur" });
    pop = await open(context, extensionId, { data });
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(unitBtn(pop, "USD")).toHaveAttribute("aria-pressed", "true");
    await expect(total(pop)).toHaveText(new RegExp(money(300)));
    expect(errorsOf(pop)).toEqual([]);
  });

  test("loading: no Loading text box or skeleton cards; refresh button aria-busy while loading", async ({ context, extensionId, serviceWorker }) => {
    const a = W("l-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const data = { [a]: pages([pos({ pool: "L1", name: "LLL / SOL", valueUsd: 80 })]) };
    const pop = await open(context, extensionId, { data, hold: true });
    await expect.poll(() => bench(pop, () => /** @type {any} */ (globalThis).__bench.log.length), { message: "a fetch was sent" }).toBeGreaterThan(0);
    await pop.waitForTimeout(500);
    await expect(refresh(pop)).toBeVisible();
    await expect(refresh(pop)).toHaveAttribute("aria-busy", "true");
    if (await list(pop).count()) await expect(list(pop)).toHaveAttribute("aria-busy", "true");
    await expect(panel(pop).getByText(/Loading (more )?positions(…|\.\.\.)/)).toHaveCount(0);
    await expect.poll(() => panel(pop).evaluate((p) => [...p.querySelectorAll("*")].filter((e) => {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      return r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && [...e.childNodes].some((n) => n.nodeType === 3 && /Loading/i.test(n.textContent || ""));
    }).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)} "${e.textContent}"`)), { message: "no visible loading box" }).toEqual([]);
    await expect(pop.locator(".is-skeleton")).toHaveCount(0);
    await bench(pop, () => /** @type {any} */ (globalThis).__bench.release());
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(refresh(pop)).not.toHaveAttribute("aria-busy", "true");
    await expect(list(pop)).not.toHaveAttribute("aria-busy", "true");
    // a refresh while cards are there: still no loading box
    await bench(pop, () => { /** @type {any} */ (globalThis).__bench.hold = true; });
    await refresh(pop).click();
    await pop.waitForTimeout(300);
    await expect(refresh(pop)).toHaveAttribute("aria-busy", "true");
    await bench(pop, () => { const B = /** @type {any} */ (globalThis).__bench; B.hold = false; B.release(); });
    await expect(refresh(pop)).not.toHaveAttribute("aria-busy", "true", { timeout: 15000 });
    const seen = await bench(pop, () => { const B = /** @type {any} */ (globalThis).__bench; return { text: B.sawLoadingText, skel: B.sawSkeleton }; });
    expect(seen.text, "no 'Loading positions…' text ever appeared").toEqual([]);
    expect(seen.skel, "no .is-skeleton placeholder ever appeared").toBe(false);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("the first pool card starts at most 220px below the panel top", async ({ context, extensionId, serviceWorker }) => {
    const a = W("t-a");
    await seedWallets(serviceWorker, [[a, "Main"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages([pos({ pool: "T1", name: "TTT / SOL" }), pos({ pool: "T2", name: "UUU / SOL", valueUsd: 50 })]) } });
    await expect(cards(pop)).toHaveCount(2, { timeout: 15000 });
    await pop.waitForTimeout(300);
    const gap = await pop.evaluate(() => {
      const p = document.querySelector("#metagent-popup-panel-portfolio");
      const ul = p?.querySelector('ul[aria-label="Open positions"]');
      const li = ul?.querySelector(":scope > li");
      return li && p ? li.getBoundingClientRect().top - p.getBoundingClientRect().top : null;
    });
    expect(gap, `first card top − panel top = ${gap}px`).not.toBeNull();
    expect(gap).toBeLessThanOrEqual(220);
    await expect(profile(pop)).toBeVisible();
    await expect(total(pop)).toBeVisible();
    await expect(pnl(pop)).toBeVisible();
  });

  test("no All wallets: stored 'all' → first wallet selected; profile label names it", async ({ context, extensionId, serviceWorker }) => {
    const a = W("all-a"), b = W("all-b");
    await seedWallets(serviceWorker, [[a, "Alpha"], [b, "Beta"]]);
    await localSet(serviceWorker, { [KEY_SELECTED]: "all" });
    const data = { [a]: pages([pos({ pool: "AL", name: "ALP / SOL", valueUsd: 11 })]), [b]: pages([pos({ pool: "BE", name: "BET / SOL", valueUsd: 22 })]) };
    const pop = await open(context, extensionId, { data });
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Alpha");
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(cards(pop).first()).toContainText("ALP / SOL");
    await expect(total(pop)).toHaveText(new RegExp(money(11)));
    await expect(profile(pop).locator("*").filter({ hasText: /^AL$/ }).first()).toBeAttached();
    await openDrawer(pop);
    expect(await textOf(drawer(pop))).not.toMatch(/All wallets/);
    await expect(drawer(pop).getByRole("button", { name: /^Edit$/ })).toHaveCount(0);
    await expect(drawer(pop).getByRole("button", { name: "Add wallet", exact: true })).toHaveCount(1);
    await expect(drawerRows(pop)).toHaveCount(2);
    expect(errorsOf(pop)).toEqual([]);
  });
});

test.describe("PF6 wallet drawer", () => {
  async function setup(context, extensionId, serviceWorker, seed) {
    const a = W(`${seed}-a`), b = W(`${seed}-b`), c = W(`${seed}-c`);
    await seedWallets(serviceWorker, [[a, "Alpha"], [b, "Beta"], [c, ""]]);
    await localSet(serviceWorker, { [KEY_SELECTED]: a });
    const data = {
      [a]: pages([pos({ pool: `${seed}A`, name: "ALP / SOL", valueUsd: 400, valueSol: 2.5 })]),
      [b]: pages([pos({ pool: `${seed}B`, name: "BET / SOL", valueUsd: 77, valueSol: 0.5 })]),
      [c]: pages([pos({ pool: `${seed}C`, name: "CEE / SOL", valueUsd: 5, valueSol: 0.03 })]),
    };
    const pop = await open(context, extensionId, { data });
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    const short = `${c.slice(0, 4)}…${c.slice(-4)}`;
    return { a, b, c, pop, short };
  }

  test("full popup width; rows with monogram, name, short address, value; no All wallets/Edit; axe clean", async ({ context, extensionId, serviceWorker }) => {
    const { a, pop } = await setup(context, extensionId, serviceWorker, "w");
    await openDrawer(pop);
    const widths = await pop.evaluate(() => {
      const d = document.querySelector('.metagent-wd[role="dialog"]');
      const root = document.querySelector("#metagent-popup") || document.body;
      return { d: d?.getBoundingClientRect().width, p: root.getBoundingClientRect().width };
    });
    expect(Math.abs((widths.d ?? 0) - widths.p), `drawer ${widths.d}px vs popup ${widths.p}px`).toBeLessThanOrEqual(2);
    await expect(drawerRows(pop)).toHaveCount(3);
    const row = rowOf(pop, "Alpha");
    const rt = await textOf(row);
    expect(rt).toMatch(/Alpha/);
    expect(rt, "short address").toMatch(new RegExp(`${a.slice(0, 4)}\\s*(…|\\.\\.\\.)\\s*${a.slice(-4)}`));
    expect(rt, "monogram AL").toMatch(/\bAL\b/);
    await expect(row.getByText(new RegExp(money(400))).first(), "value shown at rest").toBeAttached();
    expect(await textOf(drawer(pop))).not.toMatch(/All wallets/);
    await expect(drawer(pop).getByRole("button", { name: /^Edit$/ })).toHaveCount(0);
    const axe = await new AxeBuilder({ page: pop }).include('.metagent-wd[role="dialog"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("value in SOL when the unit is SOL", async ({ context, extensionId, serviceWorker }) => {
    await localSet(serviceWorker, { [KEY_UNIT]: "sol" });
    const { pop } = await setup(context, extensionId, serviceWorker, "ws");
    await openDrawer(pop);
    await pop.mouse.move(1, 1);
    const rt = await rowOf(pop, "Alpha").evaluate((e) => (e.textContent || "").replace(/\s+/g, " "));
    expect(rt).toMatch(/2\.50?\s*SOL/);
    expect(rt).not.toMatch(/\$/);
  });

  test("hover / keyboard focus swaps the value for copy + more buttons", async ({ context, extensionId, serviceWorker }) => {
    const { pop } = await setup(context, extensionId, serviceWorker, "h");
    await openDrawer(pop);
    // Alpha is the selected (loaded) wallet: its value is known
    const row = rowOf(pop, "Alpha");
    const value = row.getByText(new RegExp(money(400))).first();
    await pop.mouse.move(1, 1);
    // at rest: no focus inside the row (the drawer may focus the current row on open)
    const close = drawer(pop).getByRole("button", { name: "Close", exact: true });
    if (await close.count()) await close.first().focus();
    else await pop.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await expect.poll(() => shown(value), { message: "value shown at rest" }).toBe(true);
    await expect.poll(() => shown(copyBtn(pop, "Alpha")), { message: "copy hidden at rest" }).toBe(false);
    await expect.poll(() => shown(moreBtn(pop, "Alpha")), { message: "more hidden at rest" }).toBe(false);
    await row.hover();
    await expect.poll(() => shown(copyBtn(pop, "Alpha")), { message: "copy shown on hover" }).toBe(true);
    await expect.poll(() => shown(moreBtn(pop, "Alpha")), { message: "more shown on hover" }).toBe(true);
    await expect.poll(() => shown(value), { message: "value hidden on hover" }).toBe(false);
    await expect(moreBtn(pop, "Alpha")).toHaveAttribute("aria-haspopup", "menu");
    await expect(moreBtn(pop, "Alpha")).toHaveAttribute("aria-expanded", "false");
    // keyboard: focus inside another row, mouse away
    await pop.mouse.move(1, 1);
    const gamma = drawerRows(pop).nth(2);
    // real keyboard: Tab until focus is inside the third row
    for (let i = 0; i < 25; i++) {
      if (await gamma.evaluate((li) => li.contains(document.activeElement))) break;
      await pop.keyboard.press("Tab");
    }
    expect(await gamma.evaluate((li) => li.contains(document.activeElement)), "Tab reaches the third row").toBe(true);
    const label = (await gamma.getByRole("button", { name: /^Copy address of / }).getAttribute("aria-label") || "").replace(/^Copy address of /, "");
    await expect.poll(() => shown(copyBtn(pop, label)), { message: `copy shown with focus in row (${label})` }).toBe(true);
    await expect.poll(() => shown(moreBtn(pop, label))).toBe(true);
    // Tab reaches copy then more
    await copyBtn(pop, label).focus();
    await expect(copyBtn(pop, label)).toBeFocused();
    await expect.poll(() => shown(copyBtn(pop, label))).toBe(true);
  });

  test("copy writes the full address and shows Copied", async ({ context, extensionId, serviceWorker }) => {
    const { b, pop } = await setup(context, extensionId, serviceWorker, "cp");
    await openDrawer(pop);
    await rowOf(pop, "Beta").hover();
    await copyBtn(pop, "Beta").click();
    await expect.poll(() => bench(pop, () => /** @type {any} */ (globalThis).__bench.copied), { message: "clipboard got the address" }).toContain(b);
    await expect.poll(async () => drawer(pop).evaluate((d) => {
      const attrs = [...d.querySelectorAll("*")].flatMap((e) => [e.getAttribute("aria-label"), e.getAttribute("title")]).filter(Boolean).join(" ");
      return `${d.textContent} ${attrs} ${document.body.innerText}`;
    }), { message: "Copied feedback" }).toMatch(/Copied/);
    await expect(drawer(pop)).toBeVisible();
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Alpha");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("more → menu with Rename / Delete; Escape closes the menu, the drawer stays", async ({ context, extensionId, serviceWorker }) => {
    const { pop } = await setup(context, extensionId, serviceWorker, "m");
    await openDrawer(pop);
    await rowOf(pop, "Beta").hover();
    await moreBtn(pop, "Beta").click();
    const menu = pop.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(moreBtn(pop, "Beta")).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("menuitem", { name: "Rename wallet", exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Delete wallet", exact: true })).toBeVisible();
    const axe = await new AxeBuilder({ page: pop }).include('.metagent-wd[role="dialog"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), "axe with menu open").toEqual([]);
    await pop.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(drawer(pop)).toBeVisible();
    expect(errorsOf(pop)).toEqual([]);
  });

  test("rename: form with heading, Name pre-filled, Save updates list, storage and profile; Cancel changes nothing", async ({ context, extensionId, serviceWorker }) => {
    const { a, b, pop } = await setup(context, extensionId, serviceWorker, "rn");
    await openDrawer(pop);
    // Cancel first
    await rowOf(pop, "Beta").hover();
    await moreBtn(pop, "Beta").click();
    await pop.getByRole("menuitem", { name: "Rename wallet", exact: true }).click();
    await expect(drawer(pop).getByRole("heading", { name: "Rename wallet", exact: true })).toBeVisible();
    const nameField = drawer(pop).getByLabel("Name", { exact: true });
    await expect(nameField).toHaveValue("Beta");
    await nameField.fill("Nope");
    await drawer(pop).getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(drawer(pop).getByRole("heading", { name: "Rename wallet", exact: true })).toHaveCount(0);
    expect((await localGet(serviceWorker, KEY_WALLETS)).find((w) => w.address === b).name).toBe("Beta");
    // Rename the selected wallet
    await rowOf(pop, "Alpha").hover();
    await moreBtn(pop, "Alpha").click();
    await pop.getByRole("menuitem", { name: "Rename wallet", exact: true }).click();
    await expect(drawer(pop).getByLabel("Name", { exact: true })).toHaveValue("Alpha");
    await drawer(pop).getByLabel("Name", { exact: true }).fill("  Main bag  ");
    await drawer(pop).getByRole("button", { name: /^Save/ }).click();
    await expect.poll(async () => (await localGet(serviceWorker, KEY_WALLETS)).find((w) => w.address === a)?.name).toBe("Main bag");
    const stored = await localGet(serviceWorker, KEY_WALLETS);
    expect(stored.map((w) => w.address), "order and count kept").toHaveLength(3);
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Main bag");
    await openDrawer(pop);
    await expect(rowOf(pop, "Main bag")).toHaveCount(1);
    await expect(rowOf(pop, "Alpha")).toHaveCount(0);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("delete: non-selected removed at once; selected removed → another wallet selected", async ({ context, extensionId, serviceWorker }) => {
    const { a, b, c, pop } = await setup(context, extensionId, serviceWorker, "del");
    await openDrawer(pop);
    await rowOf(pop, "Beta").hover();
    await moreBtn(pop, "Beta").click();
    await pop.getByRole("menuitem", { name: "Delete wallet", exact: true }).click();
    await expect.poll(async () => (await localGet(serviceWorker, KEY_WALLETS)).map((w) => w.address)).toEqual([a, c]);
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Alpha");
    await openDrawer(pop);
    await expect(drawerRows(pop)).toHaveCount(2);
    // delete the selected one
    await rowOf(pop, "Alpha").hover();
    await moreBtn(pop, "Alpha").click();
    await pop.getByRole("menuitem", { name: "Delete wallet", exact: true }).click();
    await expect.poll(async () => (await localGet(serviceWorker, KEY_WALLETS)).map((w) => w.address)).toEqual([c]);
    await expect.poll(() => localGet(serviceWorker, KEY_SELECTED), { message: "remaining wallet selected" }).toBe(c);
    await expect(profile(pop)).toHaveAttribute("aria-label", `Wallets: ${c.slice(0, 4)}…${c.slice(-4)}`);
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(cards(pop).first()).toContainText("CEE / SOL");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("clicking a row (not its buttons) selects it and closes the drawer", async ({ context, extensionId, serviceWorker }) => {
    const { b, pop } = await setup(context, extensionId, serviceWorker, "sel");
    await openDrawer(pop);
    await rowOf(pop, "Beta").getByText("Beta", { exact: true }).first().click();
    await expect(drawer(pop)).toBeHidden();
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Beta");
    await expect.poll(() => localGet(serviceWorker, KEY_SELECTED)).toBe(b);
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(cards(pop).first()).toContainText("BET / SOL");
    // the copy button does NOT select / close
    await openDrawer(pop);
    await rowOf(pop, "Alpha").hover();
    await copyBtn(pop, "Alpha").click();
    await expect(drawer(pop)).toBeVisible();
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Beta");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("empty list: no rows; Add wallet still adds and selects", async ({ context, extensionId, serviceWorker }) => {
    const fresh = W("empty-new");
    const pop = await open(context, extensionId, { data: { [fresh]: pages([pos({ pool: "NEW", name: "NEW / SOL", valueUsd: 9 })]) } });
    await openDrawer(pop);
    await expect(drawerRows(pop)).toHaveCount(0);
    expect(await textOf(drawer(pop))).not.toMatch(/All wallets/);
    await drawer(pop).getByRole("button", { name: "Add wallet", exact: true }).click();
    await drawer(pop).getByLabel("Wallet address", { exact: true }).fill(fresh);
    await drawer(pop).getByLabel(/^Name/).first().fill("Newbie");
    const save = drawer(pop).locator('form button[type="submit"]');
    if (await save.count()) await save.first().click(); else await drawer(pop).getByLabel("Wallet address", { exact: true }).press("Enter");
    await expect.poll(async () => (await localGet(serviceWorker, KEY_WALLETS)) || []).toEqual([{ address: fresh, name: "Newbie" }]);
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Newbie");
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    expect(errorsOf(pop)).toEqual([]);
  });
});
