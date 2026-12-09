// @ts-check
// Hidden black-box benchmark for task PF4-dark-drawer (dark Midnight drawer look; behaviour unchanged).
// Updated for PF5-unified-wallets: one "Wallets" list ("All wallets" + every wallet), no eye marks, one
// "Add wallet" form; wallets are stored without a group; old "tracker" entries show as plain wallets.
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
const W = (seed) => address(`pf4d-wallet:${seed}`);
const short = (a) => new RegExp(`${a.slice(0, 4)}\\s*(…|\\.\\.\\.)\\s*${a.slice(-4)}`);

let posN = 0;
/** An LpPosition as the background replies with it */
function pos({ name = "POP / SOL", type = "DLMM", status = "open", inRange = true, valueUsd = 100, pnlUsd = 5, pnlPct = 5,
  depositUsd = 100, withdrawUsd = 0, feesUsd = 1.25, createdAt = NOW - 3 * 3600 } = {}) {
  const id = ++posN;
  const pool = address(`pf4d-pool:${name}:${id}`);
  return {
    address: address(`pf4d-pos:${name}:${id}`), pool, type, name, status,
    base: { mint: address(`pf4d-mint:${name}`), symbol: name.split(" / ")[0] },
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

// ── PF4 helpers ──
const dAlert = (pop) => pop.locator('#metagent-wallet-drawer [role="alert"]').filter({ hasText: /\S/ }).first();
const field = (pop, label) => drawer(pop).getByLabel(label, { exact: true });
const dBtn = (pop, name) => drawer(pop).getByRole("button", { name, exact: true });
const stored = async (sw) => (await localGet(sw, KEY_WALLETS)) || [];
async function openD(pop) {
  if (!(await drawer(pop).isVisible().catch(() => false))) await profile(pop).click();
  await expect(drawer(pop)).toBeVisible();
  await expect.poll(async () => Math.round((await drawer(pop).boundingBox())?.x ?? 99), { timeout: 3000 }).toBe(0);
}
async function editOn(pop) {
  await openD(pop);
  const t = dBtn(pop, "Edit");
  if ((await t.getAttribute("aria-pressed")) !== "true") await t.click();
  await expect(t).toHaveAttribute("aria-pressed", "true");
}

// colour maths (in page and in node)
const COLOUR_FNS = `
  const parse = (c) => { const m = String(c).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[,\\s/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const hsl = ({ r, g, b }) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2; if (mx === mn) return { h: 0, s: 0, l }; const d = mx - mn; const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s, l }; };
`;

/** the drawer's painted surface: the drawer or a child filling it with a background colour */
const surfaceInfo = (pop) => drawer(pop).evaluate((e, F) => {
  const { parse, lum } = new Function(`${F}; return { parse, lum };`)();
  const R = e.getBoundingClientRect();
  const cands = [e, ...[...e.children].filter((c) => { const r = c.getBoundingClientRect(); return Math.abs(r.width - R.width) < 3 && Math.abs(r.height - R.height) < 3; })];
  const s = cands.find((c) => (parse(getComputedStyle(c).backgroundColor)?.a ?? 0) > 0.5) || e;
  const col = getComputedStyle(s).backgroundColor;
  const c = parse(col);
  const imgs = [...new Set([e, s])].flatMap((el) => [null, "::before", "::after"].map((pe) => getComputedStyle(el, pe).backgroundImage)).filter((v) => v && v !== "none").join(" ");
  return { col, alpha: c?.a ?? 0, lum: c ? lum(c) : 1, imgs };
}, COLOUR_FNS);

const textColour = (loc) => loc.evaluate((e, F) => {
  const { parse, lum } = new Function(`${F}; return { parse, lum };`)();
  const col = getComputedStyle(e).color;
  return { col, lum: lum(parse(col)) };
}, COLOUR_FNS);

/** the avatar inside a row button: the largest round, roughly square element with a background, 16–48px */
const avatarOf = (row) => row.evaluate((btn, F) => {
  const { parse, hsl } = new Function(`${F}; return { parse, hsl };`)();
  const cands = [...btn.querySelectorAll("*")].filter((el) => {
    if (el instanceof SVGElement && !(el instanceof SVGSVGElement)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 16 || r.width > 48 || Math.abs(r.width - r.height) > 2) return false;
    const cs = getComputedStyle(el);
    const rad = cs.borderTopLeftRadius;
    const round = rad.endsWith("%") ? parseFloat(rad) >= 50 : parseFloat(rad) >= r.width / 2 - 1;
    const bg = parse(cs.backgroundColor);
    return round && ((bg && bg.a > 0.05) || (cs.backgroundImage && cs.backgroundImage !== "none"));
  }).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
  const av = cands[0];
  if (!av) return null;
  av.setAttribute("data-bench-avatar", "1");
  const cs = getComputedStyle(av);
  const cols = [];
  const bg = parse(cs.backgroundColor);
  if (bg && bg.a > 0.05) cols.push({ col: cs.backgroundColor, sat: Math.round(hsl(bg).s * 100) });
  for (const m of (cs.backgroundImage || "").matchAll(/rgba?\([^)]+\)/g)) { const c = parse(m[0]); if (c && c.a > 0.05) cols.push({ col: m[0], sat: Math.round(hsl(c).s * 100) }); }
  // an eye mark: an svg (or small badge) overlapping the avatar's box, inside the row
  const A = av.getBoundingClientRect();
  const svgs = [...btn.querySelectorAll("svg")].filter((s) => { const r = s.getBoundingClientRect(); return r.width > 0 && r.left < A.right && r.right > A.left && r.top < A.bottom && r.bottom > A.top; });
  return { cols, svgCount: svgs.length };
}, COLOUR_FNS);

const parseNode = new Function(`${COLOUR_FNS}; return { parse, lum, hsl };`)();
const contrast = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

/** a 2px coloured line along the drawer's top edge (border-top, a child, or a pseudo-element) */
const topLine = (pop) => drawer(pop).evaluate((e, F) => {
  const { parse, hsl } = new Function(`${F}; return { parse, hsl };`)();
  const R = e.getBoundingClientRect();
  const coloured = (cs, prop = "backgroundColor") => {
    const c = parse(cs[prop]);
    if (c && c.a > 0.3 && hsl(c).s > 0.3) return true;
    const im = cs.backgroundImage || "";
    if (/gradient/.test(im)) return [...im.matchAll(/rgba?\([^)]+\)/g)].some((m) => { const x = parse(m[0]); return x && x.a > 0.3 && hsl(x).s > 0.3; });
    return false;
  };
  const found = [];
  const ecs = getComputedStyle(e);
  if (Math.abs(parseFloat(ecs.borderTopWidth) - 2) < 0.6 && ecs.borderTopStyle !== "none" && coloured(ecs, "borderTopColor")) found.push("border-top");
  const els = [e, ...e.querySelectorAll("*")];
  for (const el of els) {
    for (const pe of ["::before", "::after"]) {
      const cs = getComputedStyle(el, pe);
      if (cs.content === "none" || cs.content === "normal" || cs.display === "none") continue;
      const h = parseFloat(cs.height);
      if (Math.abs(h - 2) < 0.6 && coloured(cs)) {
        const r = el.getBoundingClientRect();
        if (Math.abs(r.top - R.top) <= 3 && (cs.width === "auto" || parseFloat(cs.width) >= R.width * 0.6 || (cs.left === "0px" && cs.right === "0px"))) found.push(`${el.className}${pe}`);
      }
      // a border-top on a pseudo element filling the top
      if (Math.abs(parseFloat(cs.borderTopWidth) - 2) < 0.6 && cs.borderTopStyle !== "none" && coloured(cs, "borderTopColor") && Math.abs(el.getBoundingClientRect().top - R.top) <= 3) found.push(`${el.className}${pe} border`);
    }
    if (el === e) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (Math.abs(r.height - 2) < 0.6 && Math.abs(r.top - R.top) <= 3 && r.width >= R.width * 0.6 && coloured(cs)) found.push(String(el.className));
    if (Math.abs(r.top - R.top) <= 3 && r.width >= R.width * 0.6 && Math.abs(parseFloat(cs.borderTopWidth) - 2) < 0.6 && cs.borderTopStyle !== "none" && coloured(cs, "borderTopColor")) found.push(`${el.className} border`);
  }
  return found;
}, COLOUR_FNS);

/** focus ring of the focused element: present, and its colour's contrast against the drawer surface */
const focusRing = (pop, surfLum) => pop.evaluate(({ F, surfLum }) => {
  const { parse, lum } = new Function(`${F}; return { parse, lum };`)();
  const el = document.activeElement;
  if (!el || !el.closest("#metagent-wallet-drawer")) return { inside: false };
  const cs = getComputedStyle(el);
  const cols = [];
  if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) cols.push(cs.outlineColor);
  if (cs.boxShadow && cs.boxShadow !== "none") for (const m of cs.boxShadow.matchAll(/rgba?\([^)]+\)/g)) cols.push(m[0]);
  const best = Math.max(0, ...cols.map((c) => { const x = parse(c); if (!x || x.a < 0.4) return 0; const l = lum(x); return (Math.max(l, surfLum) + 0.05) / (Math.min(l, surfLum) + 0.05); }));
  return { inside: true, what: `${el.tagName} ${el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 24)}`, cols, best, fv: el.matches(":focus-visible") };
}, { F: COLOUR_FNS, surfLum });

// ── Tests ──
test.describe("PF4 dark drawer", () => {
  test("look: very dark surface with dot grid + sheen, 2px coloured top line, light Mona Sans text, gray monogram avatars, no eye marks, orange selected row", async ({ context, extensionId, serviceWorker }) => {
    const a = W("main");
    const d = W("degen");
    const u = W("noname");
    const t = W("whale");
    const f = W("fam");
    await seedWallets(serviceWorker, [[a, "Main wallet", "mine"], [d, "degen", "mine"], [u, "", "mine"], [t, "🐳 Whale", "tracker"], [f, "👨‍👩‍👧 fam", "tracker"]]);
    const data = {
      [a]: pages([pos({ name: "MAI / SOL", valueUsd: 100 })]),
      [d]: pages([pos({ name: "DEG / SOL", valueUsd: 50 })]),
      [u]: pages([pos({ name: "UNN / SOL", valueUsd: 25 })]),
      [t]: pages([pos({ name: "WHL / SOL", valueUsd: 900 })]),
      [f]: pages([pos({ name: "FAM / SOL", valueUsd: 9 })]),
    };
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(5, { timeout: 15000 });
    await openD(pop);

    // 1. surface
    const s = await surfaceInfo(pop);
    expect(s.alpha, `drawer has an opaque-ish background (got ${s.col})`).toBeGreaterThan(0.5);
    expect(s.lum, `drawer background is very dark (got ${s.col}, luminance ${s.lum.toFixed(4)})`).toBeLessThan(0.02);
    expect(s.imgs, "drawer background carries a radial-gradient (dot grid)").toMatch(/radial-gradient/);
    expect(s.imgs, "drawer background carries a linear-gradient (sheen)").toMatch(/linear-gradient/);

    // 6. top line
    expect((await topLine(pop)).length, "a 2px coloured line along the drawer's top edge").toBeGreaterThan(0);

    // 2./3. title, names, values: light, Mona Sans
    const title = drawer(pop).getByText("Wallets", { exact: true }).first();
    await expect(title).toBeVisible();
    const mine = await section(pop, "Wallets");
    const mainRow = rowIn(mine, "Main wallet");
    const nameEl = mainRow.getByText("Main wallet", { exact: true }).first();
    await expect(mainRow).toContainText(re(money(100)));
    const valueEl = mainRow.getByText(re(`^\\s*${money(100)}\\s*$`)).first();
    for (const [label, loc] of [["title", title], ["wallet name", nameEl], ["wallet value", valueEl]]) {
      const c = await textColour(loc);
      expect(c.lum, `${label} text is light (got ${c.col}, luminance ${c.lum.toFixed(3)})`).toBeGreaterThan(0.7);
    }
    for (const [label, loc] of [["title", title], ["wallet name", nameEl]]) {
      const fam = await family(loc);
      expect(fam.startsWith("MetAgent Mona Sans"), `${label} font-family starts with MetAgent Mona Sans (got "${fam}")`).toBe(true);
    }

    // 5. avatars
    // old "tracker" entries: plain rows in the same list, no eye
    const rows = [
      [mine, "Main wallet", "MW"],
      [mine, "degen", "DE"],
      [mine, short(u), u.slice(0, 2).toUpperCase()],
      [mine, "Whale", "🐳W"],
      [mine, "fam", "👨‍👩‍👧F"],
    ];
    const bad = [];
    for (const [sec, text, want] of rows) {
      const row = rowIn(sec, text).first();
      const av = await avatarOf(row);
      if (!av) { bad.push(`${text}: no round avatar found in the row`); continue; }
      const letters = await visibleText(row.locator("[data-bench-avatar]"));
      const lettersOnly = letters;
      if (lettersOnly !== want) bad.push(`${text}: avatar shows "${letters}", expected "${want}"`);
      if (!av.cols.length) bad.push(`${text}: avatar has no background colour`);
      if (av.cols.some((c) => c.sat > 15)) bad.push(`${text}: avatar not gray ${JSON.stringify(av.cols)}`);
      if (av.svgCount > 0) bad.push(`${text}: avatar still carries an eye mark`);
      await row.evaluate((b) => b.querySelector("[data-bench-avatar]")?.removeAttribute("data-bench-avatar"));
    }
    const all = allRow(mine);
    const allAv = await avatarOf(all);
    if (!allAv) bad.push("All wallets: no round mark found");
    else if (!noLetters(await visibleText(all.locator("[data-bench-avatar]")))) bad.push("All wallets: mark shows letters");
    expect(bad).toEqual([]);

    // 4. selected row: orange border, readable
    const orange = async (row, label) => {
      const info = await row.evaluate((b, F) => {
        const { parse, hsl } = new Function(`${F}; return { parse, hsl };`)();
        const out = [];
        for (const el of [b, b.parentElement]) {
          if (!el) continue;
          const cs = getComputedStyle(el);
          for (const side of ["Top", "Right", "Bottom", "Left"]) {
            if (parseFloat(cs[`border${side}Width`]) <= 0 || cs[`border${side}Style`] === "none") continue;
            const c = parse(cs[`border${side}Color`]);
            if (!c || c.a < 0.3) continue;
            const x = hsl(c);
            out.push({ col: cs[`border${side}Color`], h: Math.round(x.h), s: Math.round(x.s * 100) });
          }
        }
        return out;
      }, COLOUR_FNS);
      expect(info.some((c) => c.h >= 20 && c.h <= 40 && c.s > 70), `${label}: orange border (hue 20–40°, sat > 70%), got ${JSON.stringify(info)}`).toBe(true);
    };
    await expect(all).toHaveAttribute("aria-current", "true");
    await orange(all, "All wallets (selected)");
    await mainRow.click();
    await expect(drawer(pop)).toBeHidden();
    await openD(pop);
    const mainRow2 = rowIn(await section(pop, "Wallets"), "Main wallet");
    await expect(mainRow2).toHaveAttribute("aria-current", "true");
    await orange(mainRow2, "Main wallet (selected)");
    await axe(pop, "#metagent-wallet-drawer", "list view, a wallet selected");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("contrast: axe clean in list, Edit mode, the add form and its error; focus rings visible against the dark surface; no horizontal scroll", async ({ context, extensionId, serviceWorker }) => {
    const a = W("ax-main");
    const t = W("ax-whale");
    await seedWallets(serviceWorker, [[a, "Main wallet", "mine"], [t, "Whale", "tracker"]]);
    const pop = await open(context, extensionId, { data: { [a]: pages([pos({ name: "AXM / SOL", valueUsd: 10 })]), [t]: pages([pos({ name: "AXW / SOL", valueUsd: 20 })]) } });
    await expect(visibleCards(pop)).toHaveCount(2, { timeout: 15000 });
    await openD(pop);
    const surf = await surfaceInfo(pop);
    await axe(pop, "#metagent-wallet-drawer", "list view");
    expect(await hScroll(pop), "no h-scroll (list)").toBe(false);

    // focus rings in list view: Tab through every control
    const weak = [];
    const seen = new Set();
    for (let i = 0; i < 14; i++) {
      await pop.keyboard.press("Tab");
      const r = await focusRing(pop, surf.lum);
      if (!r.inside) { weak.push("focus left the drawer"); continue; }
      if (seen.has(r.what)) continue;
      seen.add(r.what);
      if (!(r.best >= 3)) weak.push(`${r.what}: ring ${JSON.stringify(r.cols)} contrast ${r.best?.toFixed?.(2)}`);
    }
    expect(weak, "every control shows a focus ring with ≥ 3:1 contrast against the drawer").toEqual([]);
    expect(seen.size, "several controls reached by Tab").toBeGreaterThan(3);

    await editOn(pop);
    await expect(drawer(pop).getByRole("button", { name: /^Remove / }).first()).toBeVisible();
    await axe(pop, "#metagent-wallet-drawer", "Edit mode");
    await dBtn(pop, "Edit").click();

    for (const [btnName, label] of [["Add wallet", "add form"]]) {
      await dBtn(pop, btnName).click();
      await expect(field(pop, "Wallet address")).toBeVisible();
      await axe(pop, "#metagent-wallet-drawer", label);
      // tab rings in the form
      const w2 = [];
      for (let i = 0; i < 6; i++) {
        await pop.keyboard.press("Tab");
        const r = await focusRing(pop, surf.lum);
        if (r.inside && !(r.best >= 3)) w2.push(`${r.what}: ${JSON.stringify(r.cols)} ${r.best?.toFixed?.(2)}`);
      }
      expect(w2, `${label}: focus rings visible`).toEqual([]);
      await field(pop, "Wallet address").fill("not-a-wallet");
      await dBtn(pop, "Save wallet").click();
      await expect(dAlert(pop)).toBeVisible();
      await axe(pop, "#metagent-wallet-drawer", `${label} with error`);
      expect(await hScroll(pop), `no h-scroll (${label})`).toBe(false);
      await dBtn(pop, "Cancel").click();
      await expect(field(pop, "Wallet address")).toHaveCount(0);
    }
    expect(errorsOf(pop)).toEqual([]);
  });

  test("behaviour unchanged: open from profile, Escape/backdrop/Close return focus, Tab trapped, pick switches view, values shown, add saves (twice), bad address errors", async ({ context, extensionId, serviceWorker }) => {
    const a = W("bh-alice");
    const b = W("bh-bob");
    const n = W("bh-new");
    const n2 = W("bh-new-trk");
    await seedWallets(serviceWorker, [[a, "Alice", "mine"], [b, "Bob", "mine"]]);
    const data = {
      [a]: pages([pos({ name: "ALI / SOL", valueUsd: 200 })]),
      [b]: pages([pos({ name: "BOB / SOL", valueUsd: 100 })]),
      [n]: pages([pos({ name: "NEW / SOL", valueUsd: 7 })]),
      [n2]: pages([pos({ name: "NTK / SOL", valueUsd: 8 })]),
    };
    const pop = await open(context, extensionId, { data });
    await expect(visibleCards(pop)).toHaveCount(2, { timeout: 15000 });
    const p = profile(pop);
    await p.click();
    const d = drawer(pop);
    await expect(d).toBeVisible();
    await expect(d).toHaveAttribute("role", "dialog");
    await expect(p).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => Math.round((await d.boundingBox())?.x ?? 99), { timeout: 3000 }).toBe(0);
    // values per wallet
    const mine = await section(pop, "Wallets");
    await expect(rowIn(mine, "Alice")).toContainText(re(money(200)));
    await expect(rowIn(mine, "Bob")).toContainText(re(money(100)));
    // Tab trapped
    const out = [];
    for (let i = 0; i < 20; i++) {
      await pop.keyboard.press(i % 5 === 4 ? "Shift+Tab" : "Tab");
      if (!(await pop.evaluate(() => !!document.activeElement?.closest("#metagent-wallet-drawer")))) out.push(i);
    }
    expect(out, "focus left the open drawer").toEqual([]);
    // Escape
    await pop.keyboard.press("Escape");
    await expect(d).toBeHidden();
    await expect(p).toBeFocused();
    await expect(p).toHaveAttribute("aria-expanded", "false");
    // backdrop
    await p.click();
    await expect.poll(async () => Math.round((await d.boundingBox())?.x ?? 99), { timeout: 3000 }).toBe(0);
    const w = (await d.boundingBox())?.width ?? 300;
    await pop.mouse.click(Math.min(415, w + (420 - w) / 2), 300);
    await expect(d).toBeHidden();
    await expect(p).toBeFocused();
    // Close
    await p.click();
    await dBtn(pop, "Close").click();
    await expect(d).toBeHidden();
    await expect(p).toBeFocused();
    // pick a row
    await openD(pop);
    await rowIn(await section(pop, "Wallets"), "Bob").click();
    await expect(d).toBeHidden();
    await expect(visibleCards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(visibleCards(pop)).toContainText("BOB / SOL");
    await expect.poll(() => localGet(serviceWorker, KEY_SELECTED)).toBe(b);
    // Edit shows Remove buttons
    await editOn(pop);
    await expect(dBtn(pop, "Remove Alice")).toBeVisible();
    await dBtn(pop, "Edit").click();
    // bad address
    await dBtn(pop, "Add wallet").click();
    await field(pop, "Wallet address").fill("0xdeadbeef");
    await dBtn(pop, "Save wallet").click();
    await expect(dAlert(pop)).toBeVisible();
    expect((await stored(serviceWorker)).length).toBe(2);
    // add wallet saves, without a group
    await field(pop, "Wallet address").fill(n);
    await field(pop, "Name (optional)").fill("Newbie");
    await dBtn(pop, "Save wallet").click();
    await expect.poll(async () => JSON.stringify((await stored(serviceWorker)).find((x) => x.address === n) ?? null)).toBe(JSON.stringify({ address: n, name: "Newbie" }));
    await expect(visibleCards(pop).filter({ hasText: "NEW / SOL" })).toHaveCount(1, { timeout: 15000 });
    // a second add lands in the same list
    await openD(pop);
    await expect(dBtn(pop, "Track a wallet")).toHaveCount(0);
    await dBtn(pop, "Add wallet").click();
    await field(pop, "Wallet address").fill(n2);
    await field(pop, "Name (optional)").fill("Watcher");
    await dBtn(pop, "Save wallet").click();
    await expect.poll(async () => (await stored(serviceWorker)).some((x) => x.address === n2)).toBe(true);
    await openD(pop);
    await expect(rowIn(await section(pop, "Wallets"), "Watcher")).toBeVisible();
    expect(await hScroll(pop), "no h-scroll").toBe(false);
    expect(errorsOf(pop)).toEqual([]);
  });
});
