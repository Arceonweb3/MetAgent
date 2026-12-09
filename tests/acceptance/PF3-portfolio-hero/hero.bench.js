// @ts-check
// Hidden black-box benchmark for task PF3-portfolio-hero (Portfolio hero: total right, PnL left, Mona Sans, round gray monogram button).
// Updated for PF5-unified-wallets: one "Wallets" list (no "Your wallets" / "Tracker"), "All wallets" sums every
// wallet, at most 10 wallets in total, and the PnL sits right beside the total (no pill, total ≥ 36px).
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
const W = (seed) => address(`pf3h-wallet:${seed}`);
const short = (a) => new RegExp(`${a.slice(0, 4)}\\s*(…|\\.\\.\\.)\\s*${a.slice(-4)}`);

let posN = 0;
/** An LpPosition as the background replies with it */
function pos({ name = "POP / SOL", type = "DLMM", status = "open", inRange = true, valueUsd = 100, pnlUsd = 5, pnlPct = 5,
  depositUsd = 100, withdrawUsd = 0, feesUsd = 1.25, createdAt = NOW - 3 * 3600 } = {}) {
  const id = ++posN;
  const pool = address(`pf3h-pool:${name}:${id}`);
  return {
    address: address(`pf3h-pos:${name}:${id}`), pool, type, name, status,
    base: { mint: address(`pf3h-mint:${name}`), symbol: name.split(" / ")[0] },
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
const cards = (pop) => panel(pop).locator("article.metagent-portfolio-card");
const visibleCards = (pop) => panel(pop).locator("article.metagent-portfolio-card:visible");
const log = (pop) => pop.evaluate(() => /** @type {any} */ (globalThis).__bench.log);
const total = (pop) => pop.locator("#metagent-portfolio-total");
const pnl = (pop) => pop.locator("#metagent-portfolio-pnl");
const btn = (pop, name) => panel(pop).getByRole("button", { name, exact: true });

// "$450.25" with optional thousands separators
const money = (n) => {
  const [i, f] = Math.abs(n).toFixed(2).split(".");
  const withSep = i.replace(/\B(?=(\d{3})+(?!\d))/g, "[,\\s ]?");
  return `\\$\\s*${withSep}\\.${f}`;
};
const signed = (n) => n >= 0 ? `(\\+\\s*${money(n)}|\\$\\s*\\+\\s*${money(n).slice(5)})` : `([-−–]\\s*${money(n)}|\\$\\s*[-−–]\\s*${money(n).slice(5)})`;
const pct = (n) => {
  const a = Math.abs(n);
  const num = `(${a.toFixed(2).replace(".", "\\.")}|${a.toFixed(1).replace(".", "\\.")}${Number.isInteger(a) ? `|${a}` : ""})`;
  return n >= 0 ? `\\+\\s*${num}\\s*%` : `[-−–]\\s*${num}\\s*%`;
};
const re = (s) => new RegExp(s);

async function bgImages(pop) {
  return panel(pop).evaluate((root) => {
    const out = [];
    for (const el of [root, ...root.querySelectorAll("*")]) for (const pe of [null, "::before", "::after"]) { const v = getComputedStyle(el, pe).backgroundImage; if (v && v !== "none") out.push(v); }
    return out.join(" ");
  });
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ── Drawer helpers ──
const walletsBtn = (pop) => panel(pop).getByRole("button", { name: /^Wallets/ });
const drawer = (pop) => pop.locator("#metagent-wallet-drawer");
async function openDrawer(pop) {
  if (!(await drawer(pop).isVisible().catch(() => false))) await walletsBtn(pop).click();
  await expect(drawer(pop)).toBeVisible();
}
/** the drawer's "Wallets" list: a labelled group / list / region in the drawer */
async function section(pop, name) {
  for (const role of /** @type {const} */ (["group", "list", "region"])) {
    const g = drawer(pop).getByRole(role, { name, exact: true });
    if (await g.count()) return g.first();
  }
  throw new Error(`no labelled group/list named "${name}" in the drawer`);
}
const rowIn = (sec, text) => sec.getByRole("button", { name: /^(?!Remove\b)/ }).filter({ hasText: text });
const allRow = (sec) => sec.getByRole("button", { name: /All wallets/ });
const hScroll = (pop) => pop.evaluate(() => document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth);
async function axe(pop, include, label) {
  const r = await new AxeBuilder({ page: pop }).include(include).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`), `axe (${label})`).toEqual([]);
}

// ── PF3 hero helpers ──
const profile = (pop) => pop.locator("#metagent-portfolio-wallets");

/** text actually painted inside the element (sr-only / hidden text excluded), whitespace removed, CSS uppercase applied */
const visibleText = (loc) => loc.evaluate((root) => {
  const rr = root.getBoundingClientRect();
  let out = "";
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const t = n.textContent || "";
    if (!t.trim()) continue;
    const el = n.parentElement;
    if (!el) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility !== "visible") continue;
    let hidden = false;
    for (let a = el; a && a !== root.parentElement; a = a.parentElement) if (parseFloat(getComputedStyle(a).opacity) === 0) hidden = true;
    if (hidden) continue;
    const er = el.getBoundingClientRect();
    if (er.width <= 1 || er.height <= 1) continue;
    if (cs.clip && cs.clip !== "auto") continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    const rects = [...r.getClientRects()].filter((q) => q.width > 1 && q.height > 1);
    if (!rects.some((q) => q.right > rr.left && q.left < rr.right && q.bottom > rr.top && q.top < rr.bottom)) continue;
    out += cs.textTransform === "uppercase" ? t.toUpperCase() : t;
  }
  return out.replace(/\s+/g, "");
});

/** every painted background colour in the button (element, descendants, pseudo elements) with its HSL saturation */
const surfaces = (loc) => loc.evaluate((b) => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const sat = ({ r, g, b: bl }) => { r /= 255; g /= 255; bl /= 255; const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl); if (mx === mn) return 0; const l = (mx + mn) / 2; const d = mx - mn; return l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); };
  const list = [];
  for (const el of [b, ...b.querySelectorAll("*")]) for (const pe of [null, "::before", "::after"]) {
    const cs = getComputedStyle(el, pe);
    if (pe && (cs.content === "none" || cs.content === "normal")) continue;
    if (cs.display === "none") continue;
    const where = `${el.tagName.toLowerCase()}.${el.className?.baseVal ?? el.className}${pe || ""}`;
    const c = parse(cs.backgroundColor);
    if (c && c.a > 0.05) list.push({ where, col: cs.backgroundColor, sat: Math.round(sat(c) * 100) });
    for (const m of (cs.backgroundImage || "").matchAll(/rgba?\([^)]+\)/g)) { const c2 = parse(m[0]); if (c2 && c2.a > 0.05) list.push({ where: where + " (gradient)", col: m[0], sat: Math.round(sat(c2) * 100) }); }
  }
  return list;
});

/** union of the client rects of an element's contents (the painted text), plus its own box */
const boxes = (loc) => loc.evaluate((e) => {
  const r = document.createRange();
  r.selectNodeContents(e);
  const rs = [...r.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
  const b = e.getBoundingClientRect();
  const t = rs.length ? { L: Math.min(...rs.map((q) => q.left)), R: Math.max(...rs.map((q) => q.right)), T: Math.min(...rs.map((q) => q.top)), B: Math.max(...rs.map((q) => q.bottom)) } : { L: b.left, R: b.right, T: b.top, B: b.bottom };
  return { text: t, box: { L: b.left, R: b.right, T: b.top, B: b.bottom } };
});
const family = (loc) => loc.evaluate((e) => getComputedStyle(e).fontFamily.replace(/["']/g, "").trim());
const noLetters = (s) => !/[\p{L}\p{N}]/u.test(s);

// ── Tests ──
test.describe("PF3 portfolio hero", () => {
  test("layout: total value + label on the left (≥ 36px), PnL right beside it, same row (long PnL may wrap below), no overlap", async ({ context, extensionId, serviceWorker }) => {
    const a = W("l-a");
    const b = W("l-b");
    const c = W("l-c");
    await seedWallets(serviceWorker, [[a, "Alpha"], [b, "Beta"], [c, "Gamma"]]);
    const data = {
      [c]: pages([pos({ name: "CCC / SOL", valueUsd: 9876543.21, pnlUsd: -987654321.98, pnlPct: -99.01, depositUsd: 997530865.19 })]),
      [a]: pages([pos({ name: "AAA / SOL", valueUsd: 10000, pnlUsd: -1000, depositUsd: 11000 })]),
      [b]: pages([pos({ name: "BBB / SOL", valueUsd: 2345.67, pnlUsd: -234.56, depositUsd: 2580.23 })]),
    };
    // "All wallets" holds every wallet, so the very long PnL is shown there too: let it wrap
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(3, { timeout: 15000 });
    await expect(total(pop)).toHaveText(/\$\s*\d/);
    await expect(pnl(pop)).toHaveText(/[-−–]/);
    const check = async (label, mayWrap = false) => {
      const pb = await panel(pop).boundingBox();
      if (!pb) throw new Error("no panel box");
      const mid = pb.x + pb.width / 2;
      const right = pb.x + pb.width;
      const T = await boxes(total(pop));
      const P = await boxes(pnl(pop));
      const Lb = await boxes(panel(pop).getByText("Total value", { exact: true }).first());
      const info = `${label}: panel [${pb.x}, ${right}] total ${JSON.stringify(T)} pnl ${JSON.stringify(P)} label ${JSON.stringify(Lb.text)}`;
      expect((T.text.L + T.text.R) / 2 < mid, `total value sits on the left half (${info})`).toBe(true);
      expect(T.text.L - pb.x <= 48, `total's left edge near the panel's left side (${info})`).toBe(true);
      expect((Lb.text.L + Lb.text.R) / 2 < mid, `"Total value" label sits on the left (${info})`).toBe(true);
      expect(Lb.text.L - pb.x <= 48, `"Total value" label's left edge near the panel's left side (${info})`).toBe(true);
      expect(P.text.R <= right, `PnL stays inside the panel (${info})`).toBe(true);
      const sameRow = P.box.B > T.box.T && T.box.B > P.box.T;
      if (!mayWrap || sameRow) {
        expect(sameRow, `PnL and total on the same row (vertical overlap) (${info})`).toBe(true);
        const gap = P.text.L - T.text.R;
        expect(gap >= 0 && gap <= 24, `PnL right beside the total, gap 0–24px (got ${gap}) (${info})`).toBe(true);
      } else if (!sameRow) {
        expect(P.box.T >= T.box.B - 1, `a wrapped PnL sits below the total, not above (${info})`).toBe(true);
      }
      const hit = (a, b) => a.L < b.R - 1 && b.L < a.R - 1 && a.T < b.B - 1 && b.T < a.B - 1;
      expect(hit(P.text, T.text) || hit(P.text, Lb.text), `PnL never overlaps the total or its label (${info})`).toBe(false);
      const fs = await total(pop).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(fs, `total font-size ≥ 36px (${label})`).toBeGreaterThanOrEqual(36);
      expect(await hScroll(pop), `no horizontal scroll (${label})`).toBe(false);
    };
    await check("all view", true);
    // single wallet view
    await localSet(serviceWorker, { [KEY_SELECTED]: a });
    await pop.reload();
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(total(pop)).toHaveText(/\$\s*\d/);
    await check("single wallet");
    // a very long PnL may wrap below the total, never overlap it
    await localSet(serviceWorker, { [KEY_SELECTED]: c });
    await pop.reload();
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(pnl(pop)).toHaveText(/[-−–]/);
    await check("very long PnL", true);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("fonts: total, PnL and pair name use MetAgent Mona Sans, and the face loads", async ({ context, extensionId, serviceWorker }) => {
    const a = W("f-a");
    await seedWallets(serviceWorker, [[a, "Fonty", "mine"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages([pos({ name: "FNT / SOL", valueUsd: 50, pnlUsd: 2 })]) } });
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    for (const [label, loc] of [["total", total(pop)], ["PnL", pnl(pop)], ["pair name", panel(pop).locator(".metagent-portfolio-pair").first()]]) {
      await expect(loc).toBeVisible();
      const f = await family(/** @type {any} */ (loc));
      expect(f.startsWith("MetAgent Mona Sans"), `${label} font-family starts with MetAgent Mona Sans (got "${f}")`).toBe(true);
    }
    await expect.poll(() => pop.evaluate(async () => {
      await document.fonts.ready;
      const faces = [];
      document.fonts.forEach((f) => faces.push(f));
      return faces.some((f) => f.family.replace(/["']/g, "") === "MetAgent Mona Sans" && f.status === "loaded") && document.fonts.check('16px "MetAgent Mona Sans"');
    }), { timeout: 10000, message: "MetAgent Mona Sans face is loaded" }).toBe(true);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("profile button monogram rules: words, single word, short, emoji graphemes, trimming, no name → address", async ({ context, extensionId, serviceWorker }) => {
    const noName = W("m-noname");
    const cases = [
      [W("m-1"), "Main wallet", "mine", "MW"],
      [W("m-2"), "degen", "mine", "DE"],
      [W("m-3"), "x", "mine", "X"],
      [W("m-4"), "my big bag", "mine", "MB"],
      [W("m-5"), "  lo   fi  ", "mine", "LF"],
      [W("m-6"), "élan vital", "mine", "ÉV"],
      [W("m-7"), "🚀moon", "mine", "🚀M"],
      [noName, "", "mine", noName.slice(0, 2).toUpperCase()],
      [W("m-t1"), "🐳 Whale", "tracker", "🐳W"],
      [W("m-t2"), "👨‍👩‍👧 fam", "tracker", "👨‍👩‍👧F"],
    ]; // 10: the most one list holds (old "tracker" entries load as plain wallets)
    await seedWallets(serviceWorker, cases.map(([ad, n, g]) => [ad, n, g]));
    const data = Object.fromEntries(cases.map(([ad], i) => [ad, pages([pos({ name: `M${i} / SOL`, valueUsd: 10 + i })])]));
    const pop = await open(context, extensionId, { data });
    const got = [];
    for (const [ad, name, group, want] of cases) {
      await localSet(serviceWorker, { [KEY_SELECTED]: ad });
      await pop.reload();
      await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
      await expect(profile(pop)).toBeVisible();
      await expect.poll(() => visibleText(profile(pop)), { timeout: 5000 }).toBe(want).catch(() => {});
      const vt = await visibleText(profile(pop));
      if (vt !== want) got.push(`${group} "${name || "(no name)"}" → expected "${want}", got visible "${vt}"`);
      const trimmed = name.trim();
      if (trimmed) {
        const acc = await profile(pop).evaluate((e) => e.getAttribute("aria-label") || "");
        if (!acc.includes(trimmed.replace(/\s+/g, " ")) && !acc.includes(trimmed)) got.push(`"${name}": accessible label doesn't name the wallet (got "${acc}")`);
      }
    }
    expect(got).toEqual([]);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("profile button look and behaviour: round, gray, ≤44px, no wallet words, All view without letters, drawer by click/Enter, aria-expanded, switching updates, focus ring", async ({ context, extensionId, serviceWorker }) => {
    const a = W("b-main");
    const d = W("b-degen");
    const t = W("b-whale");
    await seedWallets(serviceWorker, [[a, "Main wallet"], [d, "degen"], [t, "🐳 Whale"]]);
    const data = {
      [a]: pages([pos({ name: "MAI / SOL", valueUsd: 100 })]),
      [d]: pages([pos({ name: "DEG / SOL", valueUsd: 50 })]),
      [t]: pages([pos({ name: "WHL / SOL", valueUsd: 900 })]),
    };
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(3, { timeout: 15000 });
    const b = profile(pop);
    await expect(b).toHaveCount(1);
    await expect(b).toHaveAttribute("aria-haspopup", "dialog");
    await expect(b).toHaveAttribute("aria-expanded", "false");
    expect(await b.evaluate((e) => e.tagName === "BUTTON" || e.getAttribute("role") === "button"), "it is a button").toBe(true);
    await pop.mouse.move(2, 590);

    const shape = async (label) => {
      const bb = await b.boundingBox();
      if (!bb) throw new Error("no button box");
      expect(Math.abs(bb.width - bb.height) <= 2, `${label}: roughly square (got ${bb.width}×${bb.height})`).toBe(true);
      expect(bb.width <= 44 && bb.height <= 44 && bb.width >= 20, `${label}: ≤ 44px (got ${bb.width}×${bb.height})`).toBe(true);
      const round = await b.evaluate((e) => {
        const R = e.getBoundingClientRect();
        const cands = [e, ...[...e.querySelectorAll("*")].filter((c) => { const r = c.getBoundingClientRect(); return Math.abs(r.width - R.width) < 3 && Math.abs(r.height - R.height) < 3; })];
        return cands.map((c) => getComputedStyle(c).borderTopLeftRadius).some((v) => {
          if (v.endsWith("%")) return parseFloat(v) >= 50;
          return parseFloat(v) >= Math.min(R.width, R.height) / 2 - 1;
        });
      });
      expect(round, `${label}: round (border-radius ≥ half its size)`).toBe(true);
      const s = await surfaces(b);
      expect(s.length, `${label}: has a background colour`).toBeGreaterThan(0);
      expect(s.filter((x) => x.sat > 15), `${label}: backgrounds are gray (HSL saturation ≤ 15%): ${JSON.stringify(s)}`).toEqual([]);
    };

    // All wallets view
    let vt = await visibleText(b);
    expect(noLetters(vt), `All view shows no letters (visible "${vt}")`).toBe(true);
    await expect(b).toHaveAccessibleName(/\S/);
    await shape("All view");

    // click opens the drawer
    await b.click();
    await expect(drawer(pop)).toBeVisible();
    await expect(b).toHaveAttribute("aria-expanded", "true");
    await pop.keyboard.press("Escape");
    await expect(drawer(pop)).toBeHidden();
    await expect(b).toBeFocused();
    await expect(b).toHaveAttribute("aria-expanded", "false");
    // Enter opens it too
    await pop.keyboard.press("Enter");
    await expect(drawer(pop)).toBeVisible();
    await expect(b).toHaveAttribute("aria-expanded", "true");

    // switch to Main wallet in the drawer
    await rowIn(await section(pop, "Wallets"), "Main wallet").click();
    await expect(drawer(pop)).toBeHidden();
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect.poll(() => visibleText(b)).toBe("MW");
    await expect(b).toHaveAccessibleName(/Main wallet/);
    await pop.mouse.move(2, 590);
    await shape("Main wallet");
    vt = await visibleText(b);
    expect(/All wallets|Mainwallet/i.test(vt), "no wallet words as visible text").toBe(false);

    // switch to degen
    await b.click();
    await rowIn(await section(pop, "Wallets"), "degen").click();
    await expect(drawer(pop)).toBeHidden();
    await expect.poll(() => visibleText(b)).toBe("DE");
    await expect(b).toHaveAccessibleName(/degen/);

    // a wallet saved as "tracker" before PF5: now a plain wallet in the same list
    await b.click();
    await rowIn(await section(pop, "Wallets"), "Whale").click();
    await expect(drawer(pop)).toBeHidden();
    await expect.poll(() => visibleText(b)).toBe("🐳W");
    await expect(b).toHaveAccessibleName(/Whale/);
    await pop.mouse.move(2, 590);
    await shape("Whale");

    // back to All
    await b.click();
    await allRow(await section(pop, "Wallets")).click();
    await expect(drawer(pop)).toBeHidden();
    await expect(visibleCards(pop)).toHaveCount(3, { timeout: 15000 });
    await expect.poll(async () => noLetters(await visibleText(b))).toBe(true);
    await expect(b).toHaveAccessibleName(/\S/);

    // focus ring by keyboard, different from rest
    await pop.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    const rest = await b.evaluate((e) => { const cs = getComputedStyle(e); return `${cs.outlineStyle} ${cs.outlineWidth} | ${cs.boxShadow}`; });
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await pop.keyboard.press("Tab");
      reached = await pop.evaluate(() => document.activeElement?.id === "metagent-portfolio-wallets");
    }
    expect(reached, "the button is reachable by Tab").toBe(true);
    const focused = await b.evaluate((e) => { const cs = getComputedStyle(e); return { fv: e.matches(":focus-visible"), ring: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (!!cs.boxShadow && cs.boxShadow !== "none"), s: `${cs.outlineStyle} ${cs.outlineWidth} | ${cs.boxShadow}` }; });
    expect(focused.fv && focused.ring && focused.s !== rest, `visible focus ring (rest "${rest}", focused "${focused.s}")`).toBe(true);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("unchanged: refresh reloads, cards render, no horizontal scroll, axe clean on the panel", async ({ context, extensionId, serviceWorker }) => {
    const a = W("u-a");
    await seedWallets(serviceWorker, [[a, "Unchanged", "mine"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages([pos({ name: "UNC / SOL", valueUsd: 75, pnlUsd: 3 }), pos({ name: "UN2 / SOL", valueUsd: 25, pnlUsd: -1 })]) } });
    await expect(visibleCards(pop)).toHaveCount(2, { timeout: 15000 });
    await expect(total(pop)).toHaveText(re(money(100)));
    const refresh = pop.locator("#metagent-portfolio-refresh");
    await expect(refresh).toBeVisible();
    const before = (await log(pop)).length;
    await refresh.click();
    await expect.poll(async () => (await log(pop)).length).toBeGreaterThan(before);
    await expect(visibleCards(pop)).toHaveCount(2, { timeout: 15000 });
    expect(await hScroll(pop), "no horizontal scroll at 420px").toBe(false);
    await axe(pop, "#metagent-popup-panel-portfolio", "portfolio panel");
    await localSet(serviceWorker, { [KEY_SELECTED]: a });
    await pop.reload();
    await expect(visibleCards(pop)).toHaveCount(2, { timeout: 15000 });
    expect(await hScroll(pop), "no horizontal scroll (single wallet)").toBe(false);
    await axe(pop, "#metagent-popup-panel-portfolio", "portfolio panel, single wallet");
    expect(errorsOf(pop)).toEqual([]);
  });
});
