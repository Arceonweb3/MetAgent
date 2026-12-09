// @ts-check
// Hidden black-box benchmark for task PF5-unified-wallets (Portfolio hero: total right, PnL left, Mona Sans, round gray monogram button).
// Uses only the interfaces named in the brief: DOM ids / roles / labels, the storage keys
// metagent_portfolio_wallets / metagent_portfolio_selected / metagent_popup_tab (session), the message
// METAGENT_FETCH_WALLET_LP (answered from the test side by wrapping runtime.sendMessage in the popup page,
// or by the real background over the repo fixtures' mocked Meteora APIs), and the built dist/.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const DIST = process.env.METAGENT_EXTENSION_PATH || path.join(REPO, "dist");
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { test, expect, address, wallet: walletScenario, token, mockApis, inShadow, waitForWidget } = await imp("tests/e2e/fixtures.js");
const { meteoraPoolUrl } = await imp("src/shared/pools.js");

const TYPE = "METAGENT_FETCH_WALLET_LP";
const KEY_WALLETS = "metagent_portfolio_wallets";
const KEY_SELECTED = "metagent_portfolio_selected";
const OPEN_FILTER = { status: "open", token: "", exclude: [], from: null, to: null, showEmpty: false };
const LEAP = "metagent-leap-bg-with-grid.webp";
const FALL = "metagent-fall-bg-with-grid.webp";
const NOW = Math.floor(Date.now() / 1000);

// ── Data builders ──
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out;
}
const bytesOf = (seed, len) => { const b = crypto.createHash("sha512").update(seed).digest().subarray(0, len); b[0] = b[0] || 7; return b; };
const W = (seed) => address(`pf5-wallet:${seed}`);
const short = (a) => new RegExp(`${a.slice(0, 4)}\\s*(…|\\.\\.\\.)\\s*${a.slice(-4)}`);

let posN = 0;
/** An LpPosition as the background replies with it */
function pos({ name = "POP / SOL", type = "DLMM", status = "open", inRange = true, valueUsd = 100, pnlUsd = 5, pnlPct = 5,
  depositUsd = 100, withdrawUsd = 0, feesUsd = 1.25, createdAt = NOW - 3 * 3600 } = {}) {
  const id = ++posN;
  const pool = address(`pf5-pool:${name}:${id}`);
  return {
    address: address(`pf5-pos:${name}:${id}`), pool, type, name, status,
    base: { mint: address(`pf5-mint:${name}`), symbol: name.split(" / ")[0] },
    inRange: type === "DLMM" && status === "open" ? inRange : null,
    createdAt, closedAt: status === "closed" ? NOW - 600 : null, holdSec: NOW - createdAt,
    depositUsd, depositSol: depositUsd == null ? null : depositUsd / 150, withdrawUsd, withdrawSol: withdrawUsd == null ? null : withdrawUsd / 150,
    feesUsd, feesSol: feesUsd / 150, valueUsd: status === "closed" ? null : valueUsd, valueSol: valueUsd == null ? null : valueUsd / 150,
    pnlUsd, pnlPct, pnlSol: pnlUsd == null ? null : pnlUsd / 150, pnlSolPct: pnlPct,
    minPrice: 1, maxPrice: 1.2, lowerBinId: -10, upperBinId: 10, activePrice: 1.1, binStep: type === "DLMM" ? 80 : null, baseFeePct: 0.8,
    meteoraUrl: meteoraPoolUrl(type, pool),
  };
}
/** Stub data for one wallet: pages of positions (each page answered with hasMore = not last page) */
const pages = (...list) => ({ pages: list });

// ── In-page stub (init script, before the popup's own code) ──
function benchInit({ type, data }) {
  const B = { data, log: [], held: [], hold: false, syncWrites: [], installed: false };
  // @ts-ignore
  globalThis.__bench = B;
  B.release = () => { const h = B.held.splice(0); h.forEach((f) => f()); };
  const answer = (msg) => {
    const d = B.data[msg.wallet];
    const page = Number(msg.page) || 1;
    if (d && d.fail) return { success: false, error: "Meteora's data API didn't answer. Try again shortly." };
    let positions = [];
    let hasMore = false;
    if (d && d.infinite) {
      positions = [{ ...d.infinite, address: `${d.infinite.address.slice(0, 30)}${String(page).padStart(4, "0")}`, name: `INF${page} / SOL` }];
      hasMore = true;
    } else if (d && d.pages) {
      positions = d.pages[page - 1] || [];
      hasMore = page < d.pages.length;
    }
    return { success: true, page, positions, settled: true, hasMore, lastPage: hasMore ? null : page, pagesKnown: page,
      failed: [], scanCapped: false, waitMs: 0 };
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
}

// ── Helpers ──
const sessionSet = (sw, v) => sw.evaluate((x) => chrome.storage.session.set(x), v);
const localSet = (sw, v) => sw.evaluate((x) => chrome.storage.local.set(x), v);
const localGet = (sw, k) => sw.evaluate((key) => chrome.storage.local.get(key).then((r) => r[key]), k);
const syncAll = (sw) => sw.evaluate(() => chrome.storage.sync.get(null));

async function seedWallets(sw, list) {
  await localSet(sw, { [KEY_WALLETS]: list.map(([addr, name, group]) => (group === undefined ? { address: addr, name } : { address: addr, name, group })) });
}

/**
 * Opens popup.html as a page (420×600) with the stub. data: { [walletAddress]: { pages } | { fail } | { infinite } }.
 * stub: false → the real background answers.
 */
async function open(context, extensionId, { data = {}, stub = true, hold = false } = {}) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  pop.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  pop.on("dialog", (d) => d.accept().catch(() => {}));
  // @ts-ignore
  pop.benchErrors = errors;
  await pop.setViewportSize({ width: 420, height: 600 });
  if (stub) {
    await pop.addInitScript(benchInit, { type: TYPE, data });
    if (hold) await pop.addInitScript(() => { /** @type {any} */ (globalThis).__bench.hold = true; });
  }
  await pop.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(pop.locator("#metagent-popup-tab-stats")).toBeVisible({ timeout: 15000 });
  if (stub) expect(await pop.evaluate(() => /** @type {any} */ (globalThis).__bench?.installed), "bench stub installed").toBe(true);
  return pop;
}
const errorsOf = (pop) => /** @type {any} */ (pop).benchErrors;
const panel = (pop) => pop.locator("#metagent-popup-panel-portfolio");
const visibleCards = (pop) => panel(pop).locator("article.metagent-portfolio-card:visible");
const total = (pop) => pop.locator("#metagent-portfolio-total");
const pnl = (pop) => pop.locator("#metagent-portfolio-pnl");
const profile = (pop) => pop.locator("#metagent-portfolio-wallets");
const drawer = (pop) => pop.getByRole("dialog", { name: "Wallets" });
const field = (pop, label) => drawer(pop).getByLabel(label, { exact: true });
const EYE = "M1 12s4-8 11-8";
const hScroll = (pop) => pop.evaluate(() => document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth);
const money = (n) => {
  const [i, f] = Math.abs(n).toFixed(2).split(".");
  const withSep = i.replace(/\B(?=(\d{3})+(?!\d))/g, "[,\\s ]?");
  return `\\$\\s*${withSep}\\.${f}`;
};

async function openDrawer(pop) {
  if (!(await drawer(pop).isVisible().catch(() => false))) await profile(pop).click();
  await expect(drawer(pop)).toBeVisible();
}
/** the rows (wallet buttons) of the drawer's list, in order: [{ text, label }] */
const rows = (pop) => drawer(pop).locator("li").evaluateAll((lis) => lis.map((li) => {
  const b = li.querySelector("button");
  return { text: (li.textContent || "").replace(/\s+/g, " ").trim(), label: b?.getAttribute("aria-label") || "", current: b?.getAttribute("aria-current") || "" };
}));
async function addViaForm(pop, addr, name) {
  await openDrawer(pop);
  await drawer(pop).getByRole("button", { name: "Add wallet", exact: true }).click();
  await expect(drawer(pop).getByRole("heading", { name: "Add wallet", exact: true })).toBeVisible();
  await field(pop, "Wallet address").fill(addr);
  if (name) await field(pop, "Name (optional)").fill(name);
  const save = drawer(pop).locator('form button[type="submit"]');
  if (await save.count()) await save.first().click();
  else await field(pop, "Wallet address").press("Enter");
}
/** forbidden words anywhere in the drawer's text or accessible labels */
const drawerWords = (pop) => drawer(pop).evaluate((d) => {
  const attrs = [...d.querySelectorAll("*")].flatMap((e) => [e.getAttribute("aria-label"), e.getAttribute("title"), e.getAttribute("placeholder")]).filter(Boolean);
  return `${d.textContent} ${attrs.join(" ")}`;
});

/** resolved background-position-y in px of the panel */
const bgY = (pop) => panel(pop).evaluate(async (p) => {
  const cs = getComputedStyle(p);
  const v = cs.backgroundPositionY.split(",")[0].trim();
  if (/^-?[\d.]+px$/.test(v)) return parseFloat(v);
  const url = (cs.backgroundImage.match(/url\("?([^")]+)"?\)/) || [])[1];
  const img = new Image(); img.src = url; await img.decode().catch(() => {});
  const r = p.getBoundingClientRect();
  const ih = img.naturalWidth ? r.width * img.naturalHeight / img.naturalWidth : 0;
  const room = r.height - ih;
  const m = v.match(/^calc\((-?[\d.]+)%\s*([+-])\s*([\d.]+)px\)$/);
  if (m) return room * parseFloat(m[1]) / 100 + (m[2] === "-" ? -1 : 1) * parseFloat(m[3]);
  const m2 = v.match(/^calc\((-?[\d.]+)px\s*([+-])\s*([\d.]+)%\)$/);
  if (m2) return parseFloat(m2[1]) + (m2[2] === "-" ? -1 : 1) * room * parseFloat(m2[3]) / 100;
  if (/^-?[\d.]+%$/.test(v)) return room * parseFloat(v) / 100;
  if (v === "top") return 0;
  return NaN;
});

const boxes = (loc) => loc.evaluate((e) => {
  const r = document.createRange();
  r.selectNodeContents(e);
  const rs = [...r.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
  const b = e.getBoundingClientRect();
  const t = rs.length ? { L: Math.min(...rs.map((q) => q.left)), R: Math.max(...rs.map((q) => q.right)), T: Math.min(...rs.map((q) => q.top)), B: Math.max(...rs.map((q) => q.bottom)) } : { L: b.left, R: b.right, T: b.top, B: b.bottom };
  return { text: t, box: { L: b.left, R: b.right, T: b.top, B: b.bottom } };
});

/** glass/pill look of the PnL element: painted backgrounds, border, backdrop filter, text-shadow */
const pnlLook = (loc) => loc.evaluate((el) => {
  const bad = [];
  const alpha = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return c === "transparent" ? 0 : 1; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return p.length > 3 ? p[3] : 1; };
  const check = (e, pe, where) => {
    const cs = getComputedStyle(e, pe);
    if (pe && (cs.content === "none" || cs.content === "normal")) return;
    if (cs.display === "none") return;
    if (alpha(cs.backgroundColor) > 0.01) bad.push(`${where}: background-color ${cs.backgroundColor}`);
    if (cs.backgroundImage && cs.backgroundImage !== "none") bad.push(`${where}: background-image ${cs.backgroundImage}`);
    const bf = cs.backdropFilter || /** @type {any} */ (cs).webkitBackdropFilter;
    if (bf && bf !== "none") bad.push(`${where}: backdrop-filter ${bf}`);
  };
  for (const pe of [null, "::before", "::after"]) check(el, pe, `#pnl${pe || ""}`);
  for (const c of el.querySelectorAll("*")) for (const pe of [null, "::before", "::after"]) check(c, pe, `${c.tagName.toLowerCase()}.${c.className?.baseVal ?? c.className}${pe || ""}`);
  const cs = getComputedStyle(el);
  for (const s of ["Top", "Right", "Bottom", "Left"]) {
    if (cs[`border${s}Style`] !== "none" && parseFloat(cs[`border${s}Width`]) > 0 && alpha(cs[`border${s}Color`]) > 0.01) bad.push(`#pnl: border-${s.toLowerCase()} ${cs[`border${s}Width`]} ${cs[`border${s}Style`]} ${cs[`border${s}Color`]}`);
  }
  for (const pe of ["::before", "::after"]) {
    const p = getComputedStyle(el, pe);
    if (p.content !== "none" && p.content !== "normal" && p.display !== "none") for (const s of ["Top", "Right", "Bottom", "Left"]) if (p[`border${s}Style`] !== "none" && parseFloat(p[`border${s}Width`]) > 0) bad.push(`#pnl${pe}: border`);
  }
  const shadow = [el, ...el.querySelectorAll("*")].some((e) => { const t = getComputedStyle(e).textShadow; return t && t !== "none"; });
  return { bad, shadow };
});

async function sanityNoEye(pop, where, loc) {
  const html = await loc.evaluate((e) => e.innerHTML);
  expect(html.includes(EYE), `${where}: no eye icon`).toBe(false);
  expect(/avatar-eye|profile-eye|is-tracker/.test(html), `${where}: no eye/tracker badge markup`).toBe(false);
}

// ── Tests ──
test.describe("PF5 unified wallets", () => {
  test("All wallets view sums every saved wallet (old 'tracker' entries included); profile label 'Wallets: All wallets'", async ({ context, extensionId, serviceWorker }) => {
    const a = W("all-a"), b = W("all-b"), c = W("all-c");
    await seedWallets(serviceWorker, [[a, "Mine", "mine"], [b, "Whale", "tracker"], [c, "Old"]]);
    const data = {
      [a]: pages([pos({ name: "AAA / SOL", valueUsd: 100, pnlUsd: 10, depositUsd: 90 })]),
      [b]: pages([pos({ name: "BBB / SOL", valueUsd: 250, pnlUsd: 5, depositUsd: 245 })]),
      [c]: pages([pos({ name: "CCC / SOL", valueUsd: 50.5, pnlUsd: -1, depositUsd: 51.5 })]),
    };
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop), "positions of all three wallets shown in All").toHaveCount(3, { timeout: 15000 });
    await expect(total(pop)).toHaveText(new RegExp(money(400.5)));
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: All wallets");
    await expect(panel(pop)).not.toContainText("All my wallets");
    await sanityNoEye(pop, "profile button (all)", profile(pop));
    expect(errorsOf(pop)).toEqual([]);
  });

  test("a stored 'tracker' wallet selected still works: its positions, label without '(tracking)', no eye", async ({ context, extensionId, serviceWorker }) => {
    const a = W("sel-a"), t = W("sel-t");
    await seedWallets(serviceWorker, [[a, "Mine", "mine"], [t, "🐳 Whale", "tracker"]]);
    await localSet(serviceWorker, { [KEY_SELECTED]: t });
    const data = { [a]: pages([pos({ name: "MMM / SOL", valueUsd: 10 })]), [t]: pages([pos({ name: "WWW / SOL", valueUsd: 77 })]) };
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(visibleCards(pop).first()).toContainText("WWW");
    await expect(total(pop)).toHaveText(new RegExp(money(77)));
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: 🐳 Whale");
    await sanityNoEye(pop, "profile button (tracked)", profile(pop));
    await openDrawer(pop);
    const r = await rows(pop);
    const cur = r.filter((x) => x.current === "true");
    expect(cur.length === 1 && /Whale/.test(cur[0].text), `the Whale row is the current one (${JSON.stringify(r)})`).toBe(true);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("drawer: one 'Wallets' section, 'n/10', All wallets first then each wallet in order; no Tracker/Your wallets/Tracking/eye/Track button", async ({ context, extensionId, serviceWorker }) => {
    const a = W("d-a"), b = W("d-b"), c = W("d-c");
    await seedWallets(serviceWorker, [[a, "Alpha", "mine"], [b, "Beta", "tracker"], [c, "Gamma", "mine"]]);
    const data = Object.fromEntries([a, b, c].map((x, i) => [x, pages([pos({ name: `D${i} / SOL`, valueUsd: 10 })])]));
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(3, { timeout: 15000 });
    await openDrawer(pop);
    const sectionHeads = drawer(pop).getByRole("heading", { name: "Wallets", exact: true });
    await expect(sectionHeads, "a heading 'Wallets' in the drawer").toHaveCount(1);
    await expect(drawer(pop).getByRole("heading"), "only one section heading (no second section)").toHaveCount(1);
    await expect(drawer(pop)).toContainText("3/10");
    const words = await drawerWords(pop);
    for (const w of ["Your wallets", "Tracker", "Tracking", "tracked", "Track a wallet", "All my wallets", "Add my wallet"]) {
      expect(words.includes(w), `drawer has no "${w}" (text/labels)`).toBe(false);
    }
    await sanityNoEye(pop, "drawer", drawer(pop));
    const r = await rows(pop);
    expect(r.length, `4 rows (All + 3): ${JSON.stringify(r)}`).toBe(4);
    expect(/^All wallets/.test(r[0].text) || /All wallets/.test(r[0].label), `first row is All wallets (${r[0].text})`).toBe(true);
    expect([r[1], r[2], r[3]].map((x) => (x.text.match(/Alpha|Beta|Gamma/) || [""])[0])).toEqual(["Alpha", "Beta", "Gamma"]);
    await expect(drawer(pop).getByRole("button", { name: "Add wallet", exact: true })).toHaveCount(1);
    await expect(drawer(pop).getByRole("button", { name: /track/i })).toHaveCount(0);
    // picking a row switches the view
    await drawer(pop).locator("li").nth(2).locator("button").first().click();
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Beta");
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    // back to All
    await openDrawer(pop);
    await drawer(pop).locator("li").first().locator("button").first().click();
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: All wallets");
    await expect(visibleCards(pop)).toHaveCount(3, { timeout: 15000 });
    expect(errorsOf(pop)).toEqual([]);
  });

  test("add: form titled 'Add wallet', saves {address,name} without group and selects it; duplicate → 'already'; 11th → mentions 10", async ({ context, extensionId, serviceWorker }) => {
    const a = W("add-a");
    await seedWallets(serviceWorker, [[a, "First", "tracker"]]);
    const fresh = W("add-new");
    const data = { [a]: pages([pos({ name: "FIR / SOL", valueUsd: 5 })]), [fresh]: pages([pos({ name: "NEW / SOL", valueUsd: 9 })]) };
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await addViaForm(pop, fresh, "Newbie");
    await expect.poll(() => localGet(serviceWorker, KEY_SELECTED), { message: "new wallet selected" }).toBe(fresh);
    const stored = await localGet(serviceWorker, KEY_WALLETS);
    expect(stored.find((w) => w.address === fresh), "stored as { address, name }").toEqual({ address: fresh, name: "Newbie" });
    for (const w of stored) expect("group" in w, `no group key stored (${JSON.stringify(w)})`).toBe(false);
    await expect(profile(pop)).toHaveAttribute("aria-label", "Wallets: Newbie");
    await expect(panel(pop).locator("article.metagent-portfolio-card:visible").first()).toContainText("NEW", { timeout: 15000 });
    // duplicate (of the old tracker entry)
    await addViaForm(pop, a, "Again");
    await expect(drawer(pop)).toContainText(/already/i);
    expect((await localGet(serviceWorker, KEY_WALLETS)).length).toBe(2);
    await pop.keyboard.press("Escape");
    await expect(drawer(pop)).toBeHidden();
    // fill up to 10 (mixed groups) then try the 11th
    const ten = Array.from({ length: 10 }, (_, i) => [W(`ten-${i}`), `T${i}`, i % 2 ? "tracker" : "mine"]);
    await seedWallets(serviceWorker, ten);
    await localSet(serviceWorker, { [KEY_SELECTED]: "all" });
    await pop.reload();
    await openDrawer(pop);
    await expect(drawer(pop)).toContainText("10/10");
    await addViaForm(pop, W("eleventh"), "Eleven");
    await expect(drawer(pop)).toContainText(/\b10\b.*|.*\b10\b/);
    await expect(drawer(pop).locator('[role="alert"], .metagent-wd-error').filter({ hasText: /\b10\b/ }).first()).toBeVisible();
    expect((await localGet(serviceWorker, KEY_WALLETS)).length, "11th not stored").toBe(10);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("12 stored entries (mixed groups) → only the first 10 shown", async ({ context, extensionId, serviceWorker }) => {
    const twelve = Array.from({ length: 12 }, (_, i) => [W(`tw-${i}`), `Wal${String(i).padStart(2, "0")}`, i % 3 ? "mine" : "tracker"]);
    await seedWallets(serviceWorker, twelve);
    const pop = await open(context, extensionId, { data: {} });
    await openDrawer(pop);
    await expect(drawer(pop)).toContainText("10/10");
    const r = await rows(pop);
    const names = r.map((x) => (x.text.match(/Wal\d\d/) || [""])[0]).filter(Boolean);
    expect(names).toEqual(twelve.slice(0, 10).map((x) => x[1]));
    expect(errorsOf(pop)).toEqual([]);
  });

  test("edit/remove still works", async ({ context, extensionId, serviceWorker }) => {
    const a = W("rm-a"), b = W("rm-b");
    await seedWallets(serviceWorker, [[a, "Keep", "mine"], [b, "Drop", "tracker"]]);
    const pop = await open(context, extensionId, { data: {} });
    await openDrawer(pop);
    await drawer(pop).getByRole("button", { name: "Edit", exact: true }).click();
    await drawer(pop).getByRole("button", { name: /^Remove\b.*Drop/ }).click();
    await expect.poll(async () => (await localGet(serviceWorker, KEY_WALLETS)).map((w) => w.address)).toEqual([a]);
    await expect(drawer(pop)).toContainText("1/10");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("empty: no wallets → no empty-state box; profile button opens the drawer with 'Add wallet', no All row; adding works", async ({ context, extensionId, serviceWorker }) => {
    await localSet(serviceWorker, { [KEY_WALLETS]: [] });
    const fresh = W("empty-new");
    const pop = await open(context, extensionId, { data: { [fresh]: pages([pos({ name: "EMP / SOL", valueUsd: 3 })]) } });
    await expect(profile(pop)).toBeVisible();
    await pop.waitForTimeout(500);
    await expect(panel(pop).locator(".metagent-portfolio-empty")).toHaveCount(0);
    await expect(pop.locator("#metagent-portfolio-add-first")).toHaveCount(0);
    await expect(pop.locator("#metagent-portfolio-track-first")).toHaveCount(0);
    await expect(panel(pop)).not.toContainText("Watch your LP positions");
    await openDrawer(pop);
    await expect(drawer(pop)).toContainText("0/10");
    expect((await drawerWords(pop)).includes("All wallets"), "no 'All wallets' row with 0 wallets").toBe(false);
    await addViaForm(pop, fresh, "");
    await expect.poll(() => localGet(serviceWorker, KEY_SELECTED)).toBe(fresh);
    expect(await localGet(serviceWorker, KEY_WALLETS)).toEqual([{ address: fresh, name: "" }]);
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    expect(errorsOf(pop)).toEqual([]);
  });

  for (const [label, p] of [["positive", { valueUsd: 234.56, pnlUsd: 12.34, pnlPct: 5.55, depositUsd: 222.22 }], ["negative", { valueUsd: 98.76, pnlUsd: -4.5, pnlPct: -4.36, depositUsd: 103.26 }]]) {
    test(`hero (${label}): PnL beside the total (same line, to the right, gap ≤ 24px), no pill look, text-shadow, shows PnL/value/%`, async ({ context, extensionId, serviceWorker }) => {
      const a = W(`hero-${label}`);
      await seedWallets(serviceWorker, [[a, "Hero"]]);
      const pop = await open(context, extensionId, { data: { [a]: pages([pos({ name: "HER / SOL", ...p })]) } });
      await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
      await expect(total(pop)).toHaveText(new RegExp(money(p.valueUsd)));
      const sign = p.pnlUsd >= 0 ? "\\+" : "[-−–]";
      await expect(pnl(pop)).toContainText(/PnL/i);
      await expect(pnl(pop)).toHaveText(new RegExp(`${sign}\\s*\\$?\\s*${money(p.pnlUsd).replace("\\$\\s*", "\\$?\\s*")}`));
      await expect(pnl(pop)).toContainText(/%/);
      const T = await boxes(total(pop));
      const P = await boxes(pnl(pop));
      const info = `total ${JSON.stringify(T)} pnl ${JSON.stringify(P)}`;
      expect(P.box.B > T.text.T && T.text.B > P.box.T, `same line (vertical overlap) ${info}`).toBe(true);
      expect(P.text.L >= T.text.R - 1, `PnL to the right of the total ${info}`).toBe(true);
      const gap = Math.min(P.text.L, P.box.L >= T.text.R - 1 ? P.box.L : P.text.L) - T.text.R;
      expect(gap <= 24, `gap total→PnL ≤ 24px (got ${gap.toFixed(1)}) ${info}`).toBe(true);
      const look = await pnlLook(pnl(pop));
      expect(look.bad, "no background / border / backdrop-filter on the PnL").toEqual([]);
      expect(look.shadow, "PnL has a text-shadow").toBe(true);
      expect(await hScroll(pop), "no horizontal scroll").toBe(false);
      expect(errorsOf(pop)).toEqual([]);
    });
  }

  test("background art sits lower than before: up y > -46px, down y > -20px", async ({ context, extensionId, serviceWorker }) => {
    const up = W("mood-up"), dn = W("mood-dn");
    await seedWallets(serviceWorker, [[up, "Up"], [dn, "Down"]]);
    const data = { [up]: pages([pos({ name: "UPP / SOL", valueUsd: 10, pnlUsd: 2 })]), [dn]: pages([pos({ name: "DWN / SOL", valueUsd: 10, pnlUsd: -2 })]) };
    await localSet(serviceWorker, { [KEY_SELECTED]: up });
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(panel(pop)).toHaveAttribute("data-mood", "up");
    const yUp = await bgY(pop);
    expect(yUp > -46, `up: background y ${yUp} > -46px`).toBe(true);
    await localSet(serviceWorker, { [KEY_SELECTED]: dn });
    await pop.reload();
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(panel(pop)).toHaveAttribute("data-mood", "down");
    const yDn = await bgY(pop);
    expect(yDn > -20, `down: background y ${yDn} > -20px`).toBe(true);
    expect(errorsOf(pop)).toEqual([]);
  });
});
