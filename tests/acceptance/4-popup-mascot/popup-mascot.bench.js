// @ts-check
// Hidden black-box benchmark for task 4-popup-mascot (animated mascot poses in the popup's Stats tab).
// Tests only the behaviour and interfaces named in the task brief:
//   #metagent-popup-panel-stats, the mascot's role/name, the Period radiogroup, the bottom tabs,
//   MSG.GET_STATS (delayed / failed from the test side by wrapping runtime.sendMessage in the popup page),
//   emulateMedia({ reducedMotion }), document.getAnimations().
// Design references: snapshots of the committed assets/design/mascot/metagent-mascot-<pose>.svg in ./design.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const DIST = process.env.METAGENT_EXTENSION_PATH || path.join(REPO, "dist");
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { MSG } = await imp("src/shared/protocol.js");
const PRESETS = ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"];

const W = 420;
const H = 600;
const NAMES = { waving: "MetAgent mascot, waving", thinking: "MetAgent mascot, thinking", idle: "MetAgent mascot, idle" };
const SHORT = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [v, k]));
const DESIGN = Object.fromEntries(["idle", "wave", "think"].map((p) => [p, fs.readFileSync(path.join(HERE, "design", `metagent-mascot-${p}.svg`), "utf8")]));

// Timing tolerances around the brief's "about 4 s" greeting and "about 300 ms" thinking threshold
const GREET_MIN = 3300;     // still waving at least this long after Stats came on screen
const GREET_MAX = 5000;     // idle by then
const THINK_NEVER = 200;    // no thinking pose this soon after a request
const THINK_BY = 600;       // thinking pose by then while the request is still pending
const SETTLE = 250;         // pose follows an answer within this

// ── Fixtures: the built extension in a fresh profile ──
const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await use(sw);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(serviceWorker.url().split("/")[2]);
  },
});

// ── In-page instrumentation (init script, runs before the popup's own code) ──
// 1. Wraps runtime.sendMessage: GET_STATS answers can be delayed or turned into failures; every request is logged.
// 2. Records a timeline of which mascot names are visible in the Stats panel (MutationObserver + 16 ms poll).
function benchInit({ type, delay, failAll }) {
  const B = {
    delays: [], defaultDelay: delay, fail: !!failAll, failQueue: [], log: [], states: [], installed: false,
  };
  // @ts-ignore
  globalThis.__bench = B;
  const wrap = (api) => {
    const rt = api?.runtime;
    if (!rt || typeof rt.sendMessage !== "function" || rt.sendMessage.__benchFake) return;
    const orig = rt.sendMessage.bind(rt);
    const fake = function (...args) {
      const msg = args.find((a) => a && typeof a === "object" && typeof a.type === "string");
      if (msg && msg.type === type) {
        const d = B.delays.length ? B.delays.shift() : B.defaultDelay;
        const fail = B.failQueue.length ? B.failQueue.shift() : B.fail;
        const e = { t0: performance.now(), d, fail, period: msg.period, t1: null };
        B.log.push(e);
        const p = new Promise((res, rej) => {
          setTimeout(() => {
            if (fail) { e.t1 = performance.now(); rej(new Error("Could not establish connection. Receiving end does not exist.")); return; }
            Promise.resolve(orig(msg)).then((v) => { e.t1 = performance.now(); res(v); }, (err) => { e.t1 = performance.now(); rej(err); });
          }, d);
        });
        const cb = args.find((a) => typeof a === "function");
        if (cb) { p.then(cb, () => cb(undefined)); return undefined; }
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
  wrap(globalThis.chrome); wrap(globalThis.browser);

  const nameOf = (el) => {
    const lb = el.getAttribute("aria-labelledby");
    if (lb) return lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ").replace(/\s+/g, " ").trim();
    const al = el.getAttribute("aria-label");
    if (al != null) return al.replace(/\s+/g, " ").trim();
    const t = [...el.children].find((c) => c.tagName.toLowerCase() === "title");
    return t ? (t.textContent || "").replace(/\s+/g, " ").trim() : "";
  };
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    return typeof el.checkVisibility === "function" ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
  };
  let last = "";
  const snap = () => {
    const panel = document.getElementById("metagent-popup-panel-stats");
    const pv = !!panel && vis(panel);
    const names = pv ? [...panel.querySelectorAll('[role="img"]')].filter((e) => /^MetAgent mascot/.test(nameOf(e)) && vis(e)).map(nameOf) : [];
    const key = `${pv}|${names.join(";")}`;
    if (key !== last) { last = key; B.states.push({ t: performance.now(), pv, names }); }
  };
  // @ts-ignore
  globalThis.__benchNameOf = nameOf;
  // @ts-ignore
  globalThis.__benchVis = vis;
  new MutationObserver(snap).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  setInterval(snap, 16);
}

/**
 * Opens popup.html as a page at 420×600 with the instrumentation installed.
 * @param {import("@playwright/test").BrowserContext} context
 */
async function openPopup(context, extensionId, { delay = 0, failAll = false, reducedMotion = "no-preference" } = {}) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  pop.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  // @ts-ignore
  pop.benchErrors = errors;
  await pop.setViewportSize({ width: W, height: H });
  await pop.emulateMedia({ reducedMotion: /** @type {any} */ (reducedMotion) });
  await pop.addInitScript(benchInit, { type: MSG.GET_STATS, delay, failAll });
  await pop.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(pop.locator("#metagent-popup-panel-stats")).toBeVisible({ timeout: 15000 });
  expect(await pop.evaluate(() => /** @type {any} */ (globalThis).__bench?.installed), "benchmark GET_STATS stub installed").toBe(true);
  return pop;
}
const errorsOf = (pop) => /** @type {any} */ (pop).benchErrors;
const panelOf = (pop) => pop.locator("#metagent-popup-panel-stats");
const radio = (pop, name) => panelOf(pop).getByRole("radiogroup", { name: "Period" }).getByRole("radio", { name, exact: true });
const tabBtn = (pop, id) => pop.locator(`#metagent-popup-tab-${id}`);

async function bench(pop) {
  return pop.evaluate(() => {
    const B = /** @type {any} */ (globalThis).__bench;
    return { now: performance.now(), states: B.states, log: B.log };
  });
}
const setStub = (pop, patch) => pop.evaluate((p) => Object.assign(/** @type {any} */ (globalThis).__bench, p), patch);

// ── Timeline analysis ──
const label = (s) => !s.pv ? "hidden" : s.names.length === 1 ? (SHORT[s.names[0]] || `unknown name "${s.names[0]}"`) : `${s.names.length} visible mascots${s.names.length ? ` (${s.names.join(", ")})` : ""}`;
/** First moment the Stats panel shows a mascot */
function firstShown(states) {
  const s = states.find((x) => x.pv && x.names.length);
  return s ? s.t : null;
}
/** Labels of all states overlapping [a, b], ignoring states before `from` (before the first render). */
function labelsIn(tl, a, b, from = -Infinity) {
  const out = [];
  const st = tl.states;
  for (let i = 0; i < st.length; i++) {
    const start = st[i].t;
    const end = i + 1 < st.length ? st[i + 1].t : tl.now;
    if (end <= Math.max(a, from) || start > b) continue;
    if (end <= from) continue;
    const l = label(st[i]);
    if (!out.includes(l)) out.push(l);
  }
  return out;
}
function describeTimeline(tl, origin) {
  return tl.states.map((s) => `${Math.round(s.t - origin)}ms:${label(s)}`).join("  ");
}
/** All labels after the first render: never more or less than one visible mascot while the panel shows */
function assertOneMascotThroughout(tl, origin, what) {
  const from = firstShown(tl.states);
  expect(from, `${what}: a mascot appears in the Stats panel`).not.toBeNull();
  const bad = tl.states.filter((s) => s.t >= /** @type {number} */ (from) && s.pv && s.names.length !== 1);
  expect(bad.map((s) => `${Math.round(s.t - origin)}ms: ${label(s)}`), `${what}: exactly one visible mascot at all times (timeline: ${describeTimeline(tl, origin)})`).toEqual([]);
  const unknown = tl.states.filter((s) => s.pv && s.names.length === 1 && !SHORT[s.names[0]]);
  expect(unknown.map((s) => s.names[0]), `${what}: mascot names are one of ${Object.values(NAMES).join(" / ")}`).toEqual([]);
}
function expectPose(tl, a, b, pose, origin, what) {
  if (b <= a) return;
  const got = labelsIn(tl, a, b, firstShown(tl.states) ?? -Infinity);
  expect(got, `${what}: pose from ${Math.round(a - origin)} to ${Math.round(b - origin)} ms (timeline: ${describeTimeline(tl, origin)})`).toEqual([pose]);
}
function expectNever(tl, pose, origin, what) {
  const hits = tl.states.filter((s) => s.pv && s.names.includes(NAMES[pose]));
  expect(hits.map((s) => `${Math.round(s.t - origin)}ms`), `${what}: the ${pose} pose never shows (timeline: ${describeTimeline(tl, origin)})`).toEqual([]);
}

// ── In-page probes ──
async function runningAnimations(pop) {
  return pop.evaluate(() => {
    const panel = document.getElementById("metagent-popup-panel-stats");
    return document.getAnimations()
      .filter((a) => !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition))
      .filter((a) => a.playState === "running" && a.effect && /** @type {any} */ (a.effect).target && panel?.contains(/** @type {any} */ (a.effect).target))
      .map((a) => /** @type {any} */ (a).animationName || a.constructor.name);
  });
}
async function tileValues(pop) {
  return pop.evaluate(() => {
    const panel = document.getElementById("metagent-popup-panel-stats");
    const out = {};
    for (const n of ["Tokens scanned", "Pools opened", "Time saved"]) {
      const g = [...(panel?.querySelectorAll('[role="group"]') || [])].find((e) => (e.getAttribute("aria-label") || "").trim() === n);
      out[n] = g ? /** @type {HTMLElement} */ (g).innerText.replace(n, "").replace(/estimate/i, "").replace(/\s+/g, " ").trim() : null;
    }
    return out;
  });
}
async function domCensus(pop) {
  return pop.evaluate(() => {
    const panel = /** @type {HTMLElement} */ (document.getElementById("metagent-popup-panel-stats"));
    const ids = {};
    for (const e of document.querySelectorAll("[id]")) ids[e.id] = (ids[e.id] || 0) + 1;
    const dups = Object.entries(ids).filter(([, n]) => n > 1).map(([id, n]) => `${id}×${n}`);
    return {
      panelElements: panel.querySelectorAll("*").length,
      panelSvgs: panel.querySelectorAll("svg").length,
      mascotImgs: [...panel.querySelectorAll('[role="img"]')].filter((e) => /^MetAgent mascot/.test(/** @type {any} */ (globalThis).__benchNameOf(e))).length,
      styles: document.querySelectorAll("style").length,
      docElements: document.querySelectorAll("*").length,
      dups,
    };
  });
}
async function noHorizontalScroll(pop, what) {
  const r = await pop.evaluate(() => {
    const d = document.documentElement;
    const p = /** @type {HTMLElement} */ (document.getElementById("metagent-popup-panel-stats"));
    return { doc: d.scrollWidth - d.clientWidth, body: document.body.scrollWidth - document.body.clientWidth, panel: p.scrollWidth - p.clientWidth };
  });
  expect(r.doc, `${what}: no horizontal scroll on the page`).toBeLessThanOrEqual(1);
  expect(r.panel, `${what}: no horizontal scroll in the Stats panel`).toBeLessThanOrEqual(1);
}
async function axeSerious(pop) {
  const result = await new AxeBuilder({ page: pop }).withTags(["wcag2a", "wcag2aa"]).analyze();
  return result.violations.filter((v) => ["serious", "critical"].includes(/** @type {string} */ (v.impact)))
    .map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
}

// Signature of an SVG: painted shapes (geometry + resolved paint), gradient stops, animations (timing + keyframes + pivot).
function svgSignature(svg) {
  const SKIP = new Set(["defs", "clippath", "mask", "pattern", "symbol", "marker", "lineargradient", "radialgradient", "style", "title", "desc", "metadata"]);
  const SHAPES = new Set(["path", "line", "circle", "rect", "ellipse", "polygon", "polyline"]);
  const r2 = (n) => String(Math.round(parseFloat(n) * 100) / 100);
  const normD = (d) => (d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map((t) => /^[a-zA-Z]$/.test(t) ? t : r2(t)).join(" ");
  const normPaint = (v) => String(v || "").replace(/url\([^)]*\)/g, "url").replace(/\s+/g, "").toLowerCase();
  const normVal = (v) => v == null ? "" : String(v).toLowerCase().replace(/\s+/g, "").replace(/\b0px\b/g, "0");
  const skipped = (el) => { for (let p = el.parentElement; p && p !== svg.parentElement; p = p.parentElement) if (SKIP.has(p.tagName.toLowerCase())) return true; return false; };
  const shapes = [];
  for (const el of svg.querySelectorAll("*")) {
    const tag = el.tagName.toLowerCase();
    if (!SHAPES.has(tag) || skipped(el)) continue;
    const cs = getComputedStyle(el);
    const geo = ["x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2"].filter((a) => el.hasAttribute(a)).map((a) => `${a}=${r2(el.getAttribute(a))}`);
    if (el.hasAttribute("d")) geo.push(`d=${normD(el.getAttribute("d"))}`);
    if (el.hasAttribute("points")) geo.push(`points=${normD(el.getAttribute("points"))}`);
    let op = 1;
    for (let p = el; p && p !== svg.parentElement; p = p.parentElement) if (p.hasAttribute("opacity")) op *= parseFloat(p.getAttribute("opacity"));
    shapes.push(`${tag} ${geo.join(" ")} | fill=${normPaint(cs.fill)} fo=${cs.fillOpacity} stroke=${normPaint(cs.stroke)} so=${cs.strokeOpacity} sw=${cs.strokeWidth} lc=${cs.strokeLinecap} op=${r2(op)}`);
  }
  const grads = [...svg.querySelectorAll("linearGradient, radialGradient")].map((g) => {
    const attrs = ["x1", "y1", "x2", "y2", "cx", "cy", "r", "gradientUnits"].filter((a) => g.hasAttribute(a)).map((a) => `${a}=${g.getAttribute(a)}`).join(" ");
    const stops = [...g.querySelectorAll("stop")].map((s) => `${s.getAttribute("offset")}:${(s.getAttribute("stop-color") || "").toLowerCase()}:${s.getAttribute("stop-opacity") ?? "1"}`).join(",");
    return `${g.tagName.toLowerCase()} ${attrs} [${stops}]`;
  });
  const anims = svg.getAnimations({ subtree: true })
    .filter((a) => !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition))
    .map((a) => {
      const eff = /** @type {KeyframeEffect} */ (a.effect);
      const t = eff.getTiming();
      const target = /** @type {Element} */ (eff.target);
      const cs = getComputedStyle(target);
      const kf = eff.getKeyframes().map((k) => `${Math.round(/** @type {number} */ (k.computedOffset) * 1000) / 1000}/${k.easing}/${normVal(k.transform)}/${normVal(k.opacity)}`).join(";");
      return {
        sig: `on=${target.tagName.toLowerCase()} shapes=${target.querySelectorAll("path,line,circle,rect,ellipse").length} dur=${t.duration} delay=${t.delay} it=${t.iterations} dir=${t.direction} fill=${t.fill} origin=${normVal(cs.transformOrigin)} box=${cs.transformBox} kf=[${kf}]`,
        running: a.playState === "running",
      };
    });
  return { shapes: shapes.sort(), grads: grads.sort(), anims: anims.map((a) => a.sig).sort(), notRunning: anims.filter((a) => !a.running).map((a) => a.sig) };
}
function visibleMascotHandle(pop) {
  return pop.evaluateHandle(() => {
    const panel = /** @type {HTMLElement} */ (document.getElementById("metagent-popup-panel-stats"));
    const g = /** @type {any} */ (globalThis);
    return [...panel.querySelectorAll('[role="img"]')].find((e) => /^MetAgent mascot/.test(g.__benchNameOf(e)) && g.__benchVis(e)) || null;
  });
}
async function mascotSignature(pop) {
  const h = await visibleMascotHandle(pop);
  const info = await h.evaluate((el) => el ? { tag: el.tagName.toLowerCase(), name: /** @type {any} */ (globalThis).__benchNameOf(el) } : null);
  expect(info, "a visible mascot").not.toBeNull();
  const svg = await h.evaluateHandle((el) => el && el.tagName.toLowerCase() === "svg" ? el : el?.querySelector("svg"));
  const sig = await svg.evaluate(svgSignature);
  return { ...info, sig };
}
const designCache = {};
async function designSignature(context, pose) {
  if (designCache[pose]) return designCache[pose];
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setContent(`<!doctype html><html><body style="margin:0">${DESIGN[pose]}</body></html>`);
  await page.waitForTimeout(100);
  const sig = await page.locator("svg").first().evaluate(svgSignature);
  await page.close();
  designCache[pose] = sig;
  return sig;
}
function multisetDiff(want, got) {
  const g = [...got];
  const missing = [];
  for (const w of want) { const i = g.indexOf(w); if (i >= 0) g.splice(i, 1); else missing.push(w); }
  const cut = (arr) => arr.slice(0, 4).map((s) => s.length > 220 ? `${s.slice(0, 220)}…` : s);
  return { missing: missing.length, extra: g.length, firstMissing: cut(missing), firstExtra: cut(g) };
}
function expectSameAsDesign(design, got, what) {
  for (const k of ["shapes", "grads", "anims"]) {
    const d = multisetDiff(design[k], got[k]);
    expect(d, `${what}: ${k} same as the committed design (missing = in design but not in popup; extra = in popup but not in design)`)
      .toEqual({ missing: 0, extra: 0, firstMissing: [], firstExtra: [] });
  }
}

// Clipping probe: which painted parts of the visible mascot extend past what is actually shown.
// mode "marks": the waving hand's two marks (found by their design geometry). mode "all": every shape that is
// not deliberately clipped/masked inside the SVG.
function clipProbe({ mode }) {
  const g = /** @type {any} */ (globalThis);
  const panel = /** @type {HTMLElement} */ (document.getElementById("metagent-popup-panel-stats"));
  const host = [...panel.querySelectorAll('[role="img"]')].find((e) => /^MetAgent mascot/.test(g.__benchNameOf(e)) && g.__benchVis(e));
  if (!host) return { error: "no visible mascot" };
  const svg = /** @type {SVGSVGElement} */ (host.tagName.toLowerCase() === "svg" ? host : host.querySelector("svg"));
  const r2 = (n) => String(Math.round(parseFloat(n) * 100) / 100);
  const normD = (d) => (d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map((t) => /^[a-zA-Z]$/.test(t) ? t : r2(t)).join(" ");
  const SKIP = new Set(["defs", "clippath", "mask", "pattern", "symbol", "marker", "lineargradient", "radialgradient"]);
  const SHAPES = "path,line,circle,rect,ellipse,polygon,polyline";
  const inSkipped = (el) => { for (let p = el.parentElement; p && p !== svg; p = p.parentElement) if (SKIP.has(p.tagName.toLowerCase())) return true; return false; };
  const clippedInside = (el) => {
    for (let p = el; p && p !== svg; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (p.hasAttribute("clip-path") || p.hasAttribute("mask") || (cs.clipPath && cs.clipPath !== "none") || (cs.mask && cs.mask !== "none" && cs.maskImage !== "none")) return true;
    }
    return false;
  };
  // Visible box: viewport ∩ SVG (unless overflow visible) ∩ every clipping ancestor
  let box = { l: 0, t: 0, r: window.innerWidth, b: window.innerHeight };
  const cut = (r) => { box = { l: Math.max(box.l, r.left), t: Math.max(box.t, r.top), r: Math.min(box.r, r.right), b: Math.min(box.b, r.bottom) }; };
  const svgCs = getComputedStyle(svg);
  if (svgCs.overflowX !== "visible" || svgCs.overflowY !== "visible" || svgCs.overflow !== "visible") cut(svg.getBoundingClientRect());
  for (let p = svg.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== "visible" || cs.overflowY !== "visible" || (cs.clipPath && cs.clipPath !== "none") || cs.contain.includes("paint")) cut(p.getBoundingClientRect());
  }
  const ctm = svg.getScreenCTM();
  const scale = ctm ? Math.hypot(ctm.a, ctm.b) : 1;
  let shapes = [...svg.querySelectorAll(SHAPES)].filter((el) => !inSkipped(el));
  const notes = [];
  if (mode === "marks") {
    shapes = shapes.filter((el) => el.tagName.toLowerCase() === "path" && /^M 398 236\.6 |^M 402\.4 221\.2 /.test(normD(el.getAttribute("d") || "")));
    if (shapes.length !== 2) return { error: `the waving hand's two marks were not found (found ${shapes.length})` };
    for (const el of shapes) if (clippedInside(el)) notes.push("a mark lies under a clip-path or mask inside the SVG");
  } else {
    shapes = shapes.filter((el) => !clippedInside(el));
  }
  const over = [];
  const rects = [];
  for (const el of shapes) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const cs = getComputedStyle(el);
    const sw = cs.stroke && cs.stroke !== "none" ? (parseFloat(cs.strokeWidth) || 0) * scale / 2 : 0;
    const R = { l: r.left - sw, t: r.top - sw, r: r.right + sw, b: r.bottom + sw };
    rects.push(R);
    const o = { left: box.l - R.l, top: box.t - R.t, right: R.r - box.r, bottom: R.b - box.b };
    const worst = Math.max(o.left, o.top, o.right, o.bottom);
    if (worst > 1) over.push(`${el.tagName.toLowerCase()} ${normD(el.getAttribute("d") || "").slice(0, 24) || ["cx", "cy", "r", "x", "y"].map((a) => el.getAttribute(a)).filter(Boolean).join(",")} cut by ${Math.round(worst)}px (${Object.entries(o).filter(([, v]) => v > 1).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ")})`);
  }
  // Bubble text overlap (marks only)
  let overlapsText = false;
  if (mode === "marks") {
    const bubble = [...panel.querySelectorAll("p, div, span")].filter((e) => /^(Hi!|About |I can't)/.test((/** @type {HTMLElement} */ (e).innerText || "").trim()))
      .sort((a, b) => a.querySelectorAll("*").length - b.querySelectorAll("*").length)[0];
    if (bubble) {
      const range = document.createRange();
      range.selectNodeContents(bubble);
      for (const tr of range.getClientRects()) for (const R of rects) {
        const w = Math.min(tr.right, R.r) - Math.max(tr.left, R.l);
        const h = Math.min(tr.bottom, R.b) - Math.max(tr.top, R.t);
        if (w > 1 && h > 1) overlapsText = true;
      }
    }
  }
  return { over, notes, overlapsText, count: shapes.length };
}
async function sampleClip(pop, mode, ms, steps = 12) {
  const over = new Set();
  const notes = new Set();
  let overlapsText = false;
  for (let i = 0; i < steps; i++) {
    const r = await pop.evaluate(clipProbe, { mode });
    if (r.error) return { error: r.error };
    r.over.forEach((x) => over.add(x));
    r.notes.forEach((x) => notes.add(x));
    overlapsText ||= r.overlapsText;
    await pop.waitForTimeout(ms / steps);
  }
  return { over: [...over].slice(0, 6), notes: [...notes], overlapsText };
}

// ═══════════════════════════════════════════════════════════════
test.describe("4-popup-mascot", () => {
  test("greeting on open: waving for ~4 s, then idle; one visible inline-SVG mascot; rest of Stats intact", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const m = panelOf(pop).getByRole("img", { name: /^MetAgent mascot/ });
    await expect(m.filter({ visible: true })).toHaveCount(1);
    const tag = await m.filter({ visible: true }).first().evaluate((e) => e.tagName.toLowerCase());
    expect(tag, "the mascot with role img is an inline <svg>").toBe("svg");
    await expect(m.filter({ visible: true }).first()).toHaveAccessibleName(NAMES.waving);
    // Rest of the Stats tab
    const group = panelOf(pop).getByRole("radiogroup", { name: "Period" });
    await expect(group.getByRole("radio")).toHaveCount(3);
    await expect(radio(pop, "7 days")).toHaveAttribute("aria-checked", "true");
    for (const n of ["Tokens scanned", "Pools opened", "Time saved"]) await expect(panelOf(pop).getByRole("group", { name: n })).toBeVisible();
    await expect(panelOf(pop).getByText("Scan a token on any trading page", { exact: false })).toBeVisible();
    await expect(panelOf(pop).getByText(/^Hi! /)).toBeVisible();
    await noHorizontalScroll(pop, "waving");
    await pop.waitForTimeout(6000);
    await noHorizontalScroll(pop, "idle");
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    assertOneMascotThroughout(tl, tg, "open");
    expectPose(tl, tg, tg + GREET_MIN, "waving", tg, "greeting on open");
    expectPose(tl, tg + GREET_MAX, tl.now, "idle", tg, "after the greeting");
    expectNever(tl, "thinking", tg, "instant GET_STATS");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("slow first load (1.5 s): waving, thinking after ~300 ms, back to waving, then idle", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { delay: 1500 });
    await pop.waitForTimeout(6500);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const e = tl.log[0];
    expect(e && e.t1, "first GET_STATS answered").toBeTruthy();
    assertOneMascotThroughout(tl, tg, "slow first load");
    expectPose(tl, e.t0, e.t0 + THINK_NEVER, "waving", tg, "start of a slow first load");
    expectPose(tl, e.t0 + THINK_BY, e.t1 - 40, "thinking", tg, "first load still pending");
    expectPose(tl, e.t1 + SETTLE, tg + GREET_MIN, "waving", tg, "numbers arrived inside the greeting");
    expectPose(tl, tg + GREET_MAX, tl.now, "idle", tg, "after the greeting");
    const v = await tileValues(pop);
    expect(Object.values(v).every((x) => x && /\d/.test(x)), `tiles filled after a slow load: ${JSON.stringify(v)}`).toBe(true);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("slow first load (2.5 s): thinking until the numbers arrive, then the rest of the greeting", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { delay: 2500 });
    await pop.waitForTimeout(6500);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const e = tl.log[0];
    assertOneMascotThroughout(tl, tg, "slow first load");
    expectPose(tl, e.t0 + THINK_BY, e.t1 - 40, "thinking", tg, "first load still pending");
    expectPose(tl, e.t1 + SETTLE, tg + GREET_MIN, "waving", tg, "numbers arrived before 4 s");
    expectPose(tl, tg + GREET_MAX, tl.now, "idle", tg, "after the greeting");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("fast loads (150 ms) never show the thinking pose, on open or on Period changes", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { delay: 150 });
    await pop.waitForTimeout(5200);
    for (const p of ["30 days", "All time", "7 days", "30 days"]) {
      await radio(pop, p).click();
      await pop.waitForTimeout(500);
    }
    await pop.waitForTimeout(300);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    expect(tl.log.length, "GET_STATS requested on open and on each Period change").toBeGreaterThanOrEqual(5);
    assertOneMascotThroughout(tl, tg, "fast loads");
    expectNever(tl, "thinking", tg, "150 ms loads");
    expectPose(tl, tg + GREET_MAX, tl.now, "idle", tg, "Period changes after the greeting");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("slow Period change after the greeting: idle → thinking → idle", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await pop.waitForTimeout(5200);
    await setStub(pop, { defaultDelay: 1000 });
    await radio(pop, "30 days").click();
    await pop.waitForTimeout(2000);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const e = tl.log[tl.log.length - 1];
    expect(e.period, "last request is for 30 days").toBe("30d");
    assertOneMascotThroughout(tl, tg, "slow Period change");
    expectPose(tl, e.t0, e.t0 + THINK_NEVER, "idle", tg, "right after choosing 30 days");
    expectPose(tl, e.t0 + THINK_BY, e.t1 - 40, "thinking", tg, "30 days still loading");
    expectPose(tl, e.t1 + SETTLE, tl.now, "idle", tg, "30 days loaded");
    await expect(radio(pop, "30 days")).toHaveAttribute("aria-checked", "true");
    const v = await tileValues(pop);
    expect(Object.values(v).every((x) => x && /\d/.test(x)), `tiles filled: ${JSON.stringify(v)}`).toBe(true);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("rapid Period switching, last request slow: thinking until the last answer, earlier answers don't end it", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await pop.waitForTimeout(5200);
    await setStub(pop, { delays: [100, 100, 1500] });
    await radio(pop, "30 days").click();
    await radio(pop, "All time").click();
    await radio(pop, "7 days").click();
    await pop.waitForTimeout(2500);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const e = tl.log[tl.log.length - 1];
    expect(e.period, "last request is for 7 days").toBe("7d");
    assertOneMascotThroughout(tl, tg, "rapid switching");
    expectPose(tl, e.t0 + THINK_BY, e.t1 - 40, "thinking", tg, "last (slow) request pending, earlier ones answered");
    expectPose(tl, e.t1 + SETTLE, tl.now, "idle", tg, "last answer arrived");
    await expect(radio(pop, "7 days")).toHaveAttribute("aria-checked", "true");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("rapid Period switching, earlier requests slow: ends idle after the last answer and stays idle when stale answers arrive", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await pop.waitForTimeout(5200);
    await setStub(pop, { delays: [1500, 1500, 500] });
    await radio(pop, "30 days").click();
    await radio(pop, "All time").click();
    await radio(pop, "7 days").click();
    await pop.waitForTimeout(2600);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const last3 = tl.log.slice(-3);
    const e = last3[2];
    expect(e.period, "last request is for 7 days").toBe("7d");
    expect(last3.every((x) => x.t1), "all three answered").toBe(true);
    assertOneMascotThroughout(tl, tg, "rapid switching");
    expectPose(tl, e.t1 + SETTLE, tl.now, "idle", tg, "after the last answer (stale answers arrive ~1 s later)");
    await expect(radio(pop, "7 days")).toHaveAttribute("aria-checked", "true");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("failing GET_STATS: thinking ends when the load fails (Period change and first load)", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await pop.waitForTimeout(5200);
    await setStub(pop, { delays: [1200], failQueue: [true] });
    await radio(pop, "30 days").click();
    await pop.waitForTimeout(2200);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const e = tl.log[tl.log.length - 1];
    expect(e.fail).toBe(true);
    assertOneMascotThroughout(tl, tg, "failing Period change");
    expectPose(tl, e.t0 + THINK_BY, e.t1 - 40, "thinking", tg, "failing request pending");
    expectPose(tl, e.t1 + SETTLE, tl.now, "idle", tg, "after the request failed");
    const v = await tileValues(pop);
    expect(Object.values(v), "tiles show a dash after a failed load").toEqual(["—", "—", "—"]);
    expect(errorsOf(pop)).toEqual([]);

    // Slow failing first load
    const pop2 = await openPopup(context, extensionId, { delay: 1200, failAll: true });
    await pop2.waitForTimeout(6000);
    const tl2 = await bench(pop2);
    const tg2 = /** @type {number} */ (firstShown(tl2.states));
    const e2 = tl2.log[0];
    assertOneMascotThroughout(tl2, tg2, "failing first load");
    expectPose(tl2, e2.t0 + THINK_BY, e2.t1 - 40, "thinking", tg2, "failing first load pending");
    expectPose(tl2, e2.t1 + SETTLE, tg2 + GREET_MIN, "waving", tg2, "first load failed inside the greeting");
    expectPose(tl2, tg2 + GREET_MAX, tl2.now, "idle", tg2, "after the greeting");
    expect(errorsOf(pop2)).toEqual([]);

    // Fast failing first load: greeting as usual, no thinking
    const pop3 = await openPopup(context, extensionId, { delay: 0, failAll: true });
    await pop3.waitForTimeout(5500);
    const tl3 = await bench(pop3);
    const tg3 = /** @type {number} */ (firstShown(tl3.states));
    expectPose(tl3, tg3, tg3 + GREET_MIN, "waving", tg3, "fast failing first load");
    expectPose(tl3, tg3 + GREET_MAX, tl3.now, "idle", tg3, "after the greeting");
    expectNever(tl3, "thinking", tg3, "fast failing first load");
    expect(errorsOf(pop3)).toEqual([]);
  });

  test("switching tabs mid-greeting and back starts a new greeting; switching back after idle waves again", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await pop.waitForTimeout(1500);
    await tabBtn(pop, "alerts").click();
    await expect(panelOf(pop)).toBeHidden();
    await pop.waitForTimeout(1000);
    await tabBtn(pop, "stats").click();
    await expect(panelOf(pop)).toBeVisible();
    await pop.waitForTimeout(5800);
    let tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    const backAt = (states) => { let t = null; for (let i = 1; i < states.length; i++) if (states[i].pv && !states[i - 1].pv) t = states[i].t; return t; };
    const ts = backAt(tl.states);
    expect(ts, "the Stats panel was hidden and shown again").not.toBeNull();
    assertOneMascotThroughout(tl, tg, "tab switching");
    expectPose(tl, ts + 200, ts + GREET_MIN, "waving", tg, "back on Stats mid-greeting (new greeting)");
    expectPose(tl, ts + GREET_MAX, tl.now, "idle", tg, "after the new greeting");
    // Again, after idle
    await tabBtn(pop, "settings").click();
    await expect(panelOf(pop)).toBeHidden();
    await pop.waitForTimeout(500);
    await tabBtn(pop, "stats").click();
    await expect(panelOf(pop)).toBeVisible();
    await pop.waitForTimeout(1500);
    tl = await bench(pop);
    const ts2 = /** @type {number} */ (backAt(tl.states));
    expect(ts2).toBeGreaterThan(/** @type {number} */ (ts));
    expectPose(tl, ts2 + 200, tl.now, "waving", tg, "back on Stats after the greeting had ended");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("reduced motion: no running animations in Stats, but the pose names follow the rules", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { delay: 1500, reducedMotion: "reduce" });
    const running = {};
    running.waving = await runningAnimations(pop);
    await pop.waitForTimeout(900);
    running.thinking = await runningAnimations(pop);
    await pop.waitForTimeout(1500);
    running.wavingAfterLoad = await runningAnimations(pop);
    await pop.waitForTimeout(3500);
    running.idle = await runningAnimations(pop);
    // A slow Period change while reduced
    await setStub(pop, { defaultDelay: 1000 });
    await radio(pop, "30 days").click();
    await pop.waitForTimeout(700);
    running.thinkingPeriod = await runningAnimations(pop);
    await pop.waitForTimeout(1000);
    const tl = await bench(pop);
    const tg = /** @type {number} */ (firstShown(tl.states));
    expect(running, "running CSS animations in the Stats panel with prefers-reduced-motion: reduce")
      .toEqual({ waving: [], thinking: [], wavingAfterLoad: [], idle: [], thinkingPeriod: [] });
    const e = tl.log[0];
    assertOneMascotThroughout(tl, tg, "reduced motion");
    expectPose(tl, e.t0 + THINK_BY, e.t1 - 40, "thinking", tg, "reduced motion, first load pending");
    expectPose(tl, e.t1 + SETTLE, tg + GREET_MIN, "waving", tg, "reduced motion, greeting");
    expectPose(tl, tg + GREET_MAX, tl.log[tl.log.length - 1].t0, "idle", tg, "reduced motion, after the greeting");
    const e2 = tl.log[tl.log.length - 1];
    expectPose(tl, e2.t0 + THINK_BY, e2.t1 - 40, "thinking", tg, "reduced motion, Period change pending");
    expectPose(tl, e2.t1 + SETTLE, tl.now, "idle", tg, "reduced motion, Period change done");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("poses match the committed designs: shapes, colours, animations (all running)", async ({ context, extensionId }) => {
    const designs = { wave: await designSignature(context, "wave"), idle: await designSignature(context, "idle"), think: await designSignature(context, "think") };
    expect(designs.wave.anims.length, "sanity: design wave has animations").toBeGreaterThan(0);
    const pop = await openPopup(context, extensionId);
    await pop.waitForTimeout(300);
    const wave = await mascotSignature(pop);
    expect(wave.name).toBe(NAMES.waving);
    expect(wave.tag, "the mascot is an inline <svg>").toBe("svg");
    expectSameAsDesign(designs.wave, wave.sig, "waving pose");
    expect(wave.sig.notRunning, "waving pose: every animation is running (arm swings)").toEqual([]);
    await pop.waitForTimeout(5000);
    const idle = await mascotSignature(pop);
    expect(idle.name).toBe(NAMES.idle);
    expectSameAsDesign(designs.idle, idle.sig, "idle pose");
    expect(idle.sig.notRunning, "idle pose: every animation is running (bob, blink)").toEqual([]);
    await setStub(pop, { defaultDelay: 3000 });
    await radio(pop, "30 days").click();
    await pop.waitForTimeout(900);
    const think = await mascotSignature(pop);
    expect(think.name).toBe(NAMES.thinking);
    expectSameAsDesign(designs.think, think.sig, "thinking pose");
    expect(think.sig.notRunning, "thinking pose: every animation is running").toEqual([]);
    expect(errorsOf(pop)).toEqual([]);
  });

  for (const preset of PRESETS) {
    test(`not clipped at 420×600, ${preset} preset: waving hand's marks and the whole waving / idle mascot`, async ({ context, extensionId, serviceWorker }) => {
      await serviceWorker.evaluate((t) => chrome.storage.local.set({ metagent_theme: t }), preset);
      const pop = await openPopup(context, extensionId);
      await pop.waitForTimeout(200);
      const marks = await sampleClip(pop, "marks", 2100);
      expect(marks.error, "waving hand's marks findable").toBeUndefined();
      expect(marks.notes, "marks not clipped by a clip-path/mask").toEqual([]);
      expect(marks.over, `${preset}: waving hand's marks cut off during the swing`).toEqual([]);
      expect(marks.overlapsText, `${preset}: waving hand's marks drawn over the bubble text`).toBe(false);
      const wave = await sampleClip(pop, "all", 1000, 6);
      expect(wave.over, `${preset}: parts of the waving mascot cut off`).toEqual([]);
      await pop.waitForTimeout(4200);
      await expect(panelOf(pop).getByRole("img", { name: NAMES.idle })).toBeVisible();
      const idle = await sampleClip(pop, "all", 1600, 8);
      expect(idle.over, `${preset}: parts of the idle mascot cut off`).toEqual([]);
      await noHorizontalScroll(pop, preset);
      expect(errorsOf(pop)).toEqual([]);
    });
  }

  test("thinking pose fits too (thought dots not cut off)", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, { delay: 3200 });
    await pop.waitForTimeout(800);
    await expect(panelOf(pop).getByRole("img", { name: NAMES.thinking })).toBeVisible();
    const think = await sampleClip(pop, "all", 2000, 10);
    expect(think.error).toBeUndefined();
    expect(think.over, "parts of the thinking mascot cut off").toEqual([]);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("switching poses many times does not grow the DOM (no leftover SVGs, <style>s, duplicate ids)", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const dupsSeen = [];
    dupsSeen.push(...(await domCensus(pop)).dups.map((d) => `waving: ${d}`));
    // Warm up: the Account tab builds its content on first visit
    await tabBtn(pop, "account").click();
    await pop.waitForTimeout(300);
    await tabBtn(pop, "stats").click();
    await pop.waitForTimeout(5200);
    await expect(panelOf(pop).getByRole("img", { name: NAMES.idle })).toBeVisible();
    const before = await domCensus(pop);
    dupsSeen.push(...before.dups.map((d) => `idle: ${d}`));
    await setStub(pop, { defaultDelay: 700 });
    for (const p of ["30 days", "All time", "7 days", "30 days", "All time"]) {
      await radio(pop, p).click();
      await pop.waitForTimeout(500);
      dupsSeen.push(...(await domCensus(pop)).dups.map((d) => `thinking: ${d}`));
      await pop.waitForTimeout(500);
    }
    await setStub(pop, { defaultDelay: 0 });
    for (let i = 0; i < 4; i++) {
      await tabBtn(pop, "account").click();
      await pop.waitForTimeout(250);
      await tabBtn(pop, "stats").click();
      await pop.waitForTimeout(300);
    }
    dupsSeen.push(...(await domCensus(pop)).dups.map((d) => `waving again: ${d}`));
    await pop.waitForTimeout(5200);
    await expect(panelOf(pop).getByRole("img", { name: NAMES.idle })).toBeVisible();
    const after = await domCensus(pop);
    expect([...new Set(dupsSeen)], "duplicate ids in the popup").toEqual([]);
    expect(after, "idle again after 5 thinking cycles and 4 greetings: same DOM as idle before").toEqual(before);
    const tl = await bench(pop);
    assertOneMascotThroughout(tl, /** @type {number} */ (firstShown(tl.states)), "many pose switches");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("axe (serious + critical) clean on Stats in every pose; no horizontal scroll", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const bad = {};
    bad.waving = await axeSerious(pop);
    await noHorizontalScroll(pop, "waving");
    await pop.waitForTimeout(5000);
    await expect(panelOf(pop).getByRole("img", { name: NAMES.idle })).toBeVisible();
    bad.idle = await axeSerious(pop);
    await setStub(pop, { defaultDelay: 3000 });
    await radio(pop, "All time").click();
    await expect(panelOf(pop).getByRole("img", { name: NAMES.thinking })).toBeVisible({ timeout: 1500 });
    bad.thinking = await axeSerious(pop);
    await noHorizontalScroll(pop, "thinking");
    expect(bad).toEqual({ waving: [], idle: [], thinking: [] });
    // Other tabs still work
    for (const id of ["alerts", "settings", "account"]) {
      await tabBtn(pop, id).click();
      await expect(panelOf(pop)).toBeHidden();
      await expect(tabBtn(pop, id)).toHaveAttribute("aria-selected", "true");
    }
    expect(errorsOf(pop)).toEqual([]);
  });
});
