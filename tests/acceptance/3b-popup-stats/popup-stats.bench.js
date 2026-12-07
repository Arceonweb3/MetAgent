// @ts-check
// Hidden black-box benchmark for task 3b-popup-stats (popup 420×600 with a Stats start tab).
// Tests only the behaviour and interfaces named in the task brief.
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const DIST = process.env.METAGENT_EXTENSION_PATH || path.join(REPO, "dist");
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);

const DAY = 24 * 60 * 60 * 1000;
const W = 420;
const H = 600;
const TAB_IDS = ["stats", "alerts", "settings", "account"];
const TAB_NAMES = ["Stats", "Alerts", "Settings", "Account"];
const LABELS = ["Tokens scanned", "Pools opened", "Time saved"];
const NORMAL_PAGE = "https://bench-normal.example.org/";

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
    await context.route(/^https:\/\/bench-normal\.example\.org\//, (route) => route.fulfill({
      status: 200, contentType: "text/html",
      body: "<!doctype html><html><head><title>Normal</title></head><body><h1>A normal page</h1></body></html>",
    }));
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

/**
 * Opens popup.html as a page. Does not wait for any specific tab id.
 * @param {import("@playwright/test").BrowserContext} context
 */
async function openPopup(context, extensionId, { query = "", viewport = { width: W, height: H }, reducedMotion = null, initScript = null } = {}) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  pop.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  // @ts-ignore
  pop.benchErrors = errors;
  await pop.setViewportSize(viewport);
  if (reducedMotion) await pop.emulateMedia({ reducedMotion });
  if (initScript) await pop.addInitScript(initScript.fn, initScript.arg);
  await pop.goto(`chrome-extension://${extensionId}/popup.html${query}`);
  await expect(pop.getByRole("tablist", { name: "MetAgent" })).toBeVisible({ timeout: 15000 });
  return pop;
}
const errorsOf = (pop) => /** @type {any} */ (pop).benchErrors;
const statsPanel = (pop) => pop.getByRole("tabpanel", { name: "Stats" });

// ── Seeding stats in the shape createStatsStore itself writes ──
/**
 * events: [{ kind: "scan" | "open", daysAgo, n }]; returns the storage key/value and what GET_STATS
 * reports for each period (the store's own read()).
 */
async function buildStats(events, mutate = null) {
  const { createStatsStore } = await imp("src/bg/stats.js");
  const mem = {};
  const area = {
    async get(k) { return k in mem ? { [k]: structuredClone(mem[k]) } : {}; },
    async set(o) { for (const [k, v] of Object.entries(o)) mem[k] = structuredClone(v); },
  };
  const store = createStatsStore(area);
  const now = Date.now();
  let seq = 0;
  const sorted = [...events].sort((a, b) => b.daysAgo - a.daysAgo);
  for (const ev of sorted) {
    for (let i = 0; i < ev.n; i++) {
      const t = now - ev.daysAgo * DAY;
      if (ev.kind === "scan") await store.recordScan(`BenchAddr${ev.daysAgo}x${seq++}`, t);
      else await store.recordPoolOpen(t);
    }
  }
  const keys = Object.keys(mem);
  expect(keys, "the stats store writes one storage key").toEqual(["metagent_stats"]);
  if (mutate) mutate(mem[keys[0]]);
  const expected = {};
  for (const p of ["7d", "30d", "all"]) expected[p] = await store.read(p, now);
  return { key: keys[0], value: mem[keys[0]], expected };
}

async function seed(serviceWorker, built) {
  await serviceWorker.evaluate((v) => chrome.storage.local.set(v), { [built.key]: built.value });
}

// ── Expected display formats ──
const SEP = "[,.\\s\\u00a0\\u202f'’]";
function numRe(n) {
  const s = String(n);
  if (n < 1000) return s;
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, "|").split("|").join(SEP);
}
function timeRe(sec) {
  if (sec < 60) return `${sec}\\s?s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}\\s?min`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return m === 0 ? `${numRe(h)}\\s?h(?:\\s?0\\s?min)?` : `${numRe(h)}\\s?h\\s?${m}\\s?min`;
}
const bounded = (re) => new RegExp(`(?:^|[^\\d,.])${re}(?![\\p{L}\\d])`, "u");
const DASH = "—";

// ── In-page probe: finds the tiles by their visible labels ──
// Each tile = the smallest element around the label that also shows a value (digit or dash) and
// no other tile's label.
function probe({ mode, labels }) {
  const panel = document.querySelector('[role="tabpanel"][aria-labelledby="metagent-popup-tab-stats"]');
  if (!panel) return { error: "no stats tabpanel" };
  const norm = (s) => (s || "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();
  const tiles = {};
  for (const label of labels) {
    const lc = label.toLowerCase();
    const all = [...panel.querySelectorAll("*")].filter((e) => e instanceof HTMLElement && e.getClientRects().length && norm(e.innerText).toLowerCase().startsWith(lc));
    const labelEl = all.find((e) => !all.some((o) => o !== e && e.contains(o)));
    if (!labelEl) { tiles[label] = null; continue; }
    const labelText = norm(labelEl.innerText);
    let tile = labelEl;
    let rest = "";
    while (tile && tile !== panel) {
      const t = norm(tile.innerText);
      rest = t.replace(labelText, " ").trim();
      if (/[\d—]/.test(rest)) break;
      tile = tile.parentElement;
    }
    if (!tile || tile === panel) { tiles[label] = { found: true, rest: "", el: null }; continue; }
    const text = norm(tile.innerText).toLowerCase();
    if (labels.some((o) => o !== label && text.includes(o.toLowerCase()))) { tiles[label] = { found: true, rest: "", el: null }; continue; }
    tiles[label] = { found: true, rest, el: tile };
  }
  if (mode === "values") {
    const out = {};
    for (const [k, v] of Object.entries(tiles)) {
      out[k] = v && { rest: v.rest, context: v.el ? norm((v.el.parentElement || v.el).innerText) + " " + norm(v.el.innerText) + " " + (v.el.getAttribute("aria-label") || "") + " " + (v.el.title || "") : "" };
    }
    out.__panelText = norm(panel.innerText);
    return out;
  }
  if (mode === "overflow") {
    const out = {};
    for (const [k, v] of Object.entries(tiles)) {
      if (!v?.el) { out[k] = "missing"; continue; }
      const r = v.el.getBoundingClientRect();
      const problems = [];
      for (const e of [v.el, ...v.el.querySelectorAll("*")]) {
        if (!(e instanceof HTMLElement) || !e.clientWidth) continue;
        if (e.scrollWidth > e.clientWidth + 1) problems.push(`${e.tagName.toLowerCase()}.${e.className} scrollWidth ${e.scrollWidth} > ${e.clientWidth}`);
      }
      const range = document.createRange();
      range.selectNodeContents(v.el);
      for (const tr of range.getClientRects()) {
        if (tr.width === 0) continue;
        if (tr.left < r.left - 1 || tr.right > r.right + 1 || tr.top < r.top - 1 || tr.bottom > r.bottom + 1) problems.push(`text box ${Math.round(tr.left)}–${Math.round(tr.right)} outside tile ${Math.round(r.left)}–${Math.round(r.right)}`);
      }
      if (r.right > window.innerWidth + 1 || r.left < -1) problems.push("tile outside the viewport");
      out[k] = problems;
    }
    return out;
  }
  if (mode === "colors") {
    const parts = [];
    const els = [];
    for (const v of Object.values(tiles)) if (v?.el) els.push(v.el, ...v.el.querySelectorAll("*"));
    const rg = panel.querySelector('[role="radiogroup"]');
    if (rg) els.push(rg, ...rg.querySelectorAll("*"));
    for (const e of els) {
      const cs = getComputedStyle(e);
      parts.push([cs.color, cs.backgroundColor, cs.backgroundImage, cs.borderTopColor, cs.borderLeftColor, cs.boxShadow, cs.fill, cs.stroke, cs.outlineColor].join("|"));
    }
    return { count: Object.values(tiles).filter((v) => v?.el).length, sig: parts.join(";") };
  }
  return { error: "bad mode" };
}

const readValues = (pop) => pop.evaluate(probe, { mode: "values", labels: LABELS });

/** Polls until the three tiles show the expected values. */
async function expectTiles(pop, { scans, poolOpens, time }, msg = "") {
  await expect.poll(async () => {
    const v = await readValues(pop);
    if (v.error) return v.error;
    const got = {
      scans: v["Tokens scanned"]?.rest ?? "(no tile)",
      poolOpens: v["Pools opened"]?.rest ?? "(no tile)",
      time: v["Time saved"]?.rest ?? "(no tile)",
    };
    const ok = bounded(scans).test(got.scans) && bounded(poolOpens).test(got.poolOpens) && bounded(time).test(got.time);
    return ok ? "ok" : got;
  }, { message: `tiles ${msg}: expected scans ~/${scans}/, pools ~/${poolOpens}/, time ~/${time}/`, timeout: 10000 }).toBe("ok");
}
const expectStats = (pop, s, msg) => expectTiles(pop, { scans: numRe(s.scans), poolOpens: numRe(s.poolOpens), time: timeRe(s.timeSavedSec) }, msg);

// 7d: 20 s; 30d: 2 min; all: ≥ 1 h
const MIXED = [
  { kind: "open", daysAgo: 0, n: 1 },
  { kind: "scan", daysAgo: 20, n: 3 },
  { kind: "open", daysAgo: 20, n: 1 },
  { kind: "scan", daysAgo: 500, n: 119 },
];

const periodRadio = (pop, name) => statsPanel(pop).getByRole("radiogroup", { name: "Period" }).getByRole("radio", { name, exact: true });

// ─────────────────────────────────────────────────────────────

test.describe("3b popup stats", () => {
  test("nav: four tabs in order with exact names and ids; Stats selected by default; arrow keys move", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const nav = pop.getByRole("tablist", { name: "MetAgent" });
    const tabs = nav.getByRole("tab");
    await expect(tabs).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      await expect(tabs.nth(i)).toHaveAccessibleName(TAB_NAMES[i]);
      await expect(tabs.nth(i)).toHaveAttribute("id", `metagent-popup-tab-${TAB_IDS[i]}`);
    }
    await expect(pop.locator("#metagent-popup-tab-stats")).toHaveAttribute("aria-selected", "true");
    await expect(statsPanel(pop)).toBeVisible();

    await pop.locator("#metagent-popup-tab-stats").focus();
    for (const [key, id] of [["ArrowRight", "alerts"], ["ArrowRight", "settings"], ["ArrowRight", "account"], ["ArrowLeft", "settings"], ["ArrowLeft", "alerts"], ["ArrowLeft", "stats"]]) {
      await pop.keyboard.press(key);
      await expect(pop.locator(`#metagent-popup-tab-${id}`), `${key} → ${id}`).toHaveAttribute("aria-selected", "true");
      await expect(pop.locator(`#metagent-popup-tab-${id}`)).toBeFocused();
    }
    await expect(statsPanel(pop)).toBeVisible();
    expect(errorsOf(pop)).toEqual([]);
  });

  test("size: 420 × 600, no horizontal scroll, nav fully visible on every tab", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    for (const id of TAB_IDS) {
      await pop.locator(`#metagent-popup-tab-${id}`).click();
      await pop.waitForTimeout(250);
      const m = await pop.evaluate(() => {
        const nav = document.getElementById("metagent-popup-tab-stats").closest('[role="tablist"]').getBoundingClientRect();
        const b = document.body.getBoundingClientRect();
        return {
          body: [Math.round(b.width), Math.round(b.height)],
          scrollX: document.documentElement.scrollWidth > window.innerWidth,
          navVisible: nav.top >= -0.5 && nav.left >= -0.5 && nav.bottom <= window.innerHeight + 0.5 && nav.right <= window.innerWidth + 0.5 && nav.height > 0,
        };
      });
      expect.soft(m, `tab ${id} at 420×600`).toEqual({ body: [W, H], scrollX: false, navVisible: true });
    }
    // In a larger viewport the popup's document still measures 420 × 600 (what Chrome sizes the popup by)
    const big = await openPopup(context, extensionId, { viewport: { width: 1000, height: 900 } });
    const sizes = await big.evaluate(() => [document.body, document.documentElement, document.getElementById("metagent-popup")]
      .filter(Boolean).map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
    expect(sizes, "body / root element measures 420x600 in a 1000x900 viewport").toContain(`${W}x${H}`);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("OPEN_POPUP: stats/alerts/settings/account open there; home and unknown open Stats", async ({ context, extensionId, serviceWorker }) => {
    const { MSG } = await imp("src/shared/protocol.js");
    await serviceWorker.evaluate(() => { chrome.action.openPopup = async () => {}; });
    const helper = await openPopup(context, extensionId);
    for (const [tab, want] of [["stats", "stats"], ["alerts", "alerts"], ["settings", "settings"], ["account", "account"], ["home", "stats"], ["bogus", "stats"]]) {
      await helper.evaluate((m) => chrome.runtime.sendMessage(m), { type: MSG.OPEN_POPUP, tab });
      const pop = await openPopup(context, extensionId);
      await expect(pop.locator(`#metagent-popup-tab-${want}`), `OPEN_POPUP tab "${tab}"`).toHaveAttribute("aria-selected", "true");
      for (const other of TAB_IDS.filter((t) => t !== want)) {
        await expect(pop.locator(`#metagent-popup-tab-${other}`)).not.toHaveAttribute("aria-selected", "true");
      }
      await expect(pop.getByRole("tabpanel", { name: TAB_NAMES[TAB_IDS.indexOf(want)] })).toBeVisible();
      expect(errorsOf(pop), `errors after OPEN_POPUP "${tab}"`).toEqual([]);
      await pop.close();
    }
  });

  test("Stats panel: mascot SVG with MetAgent name, Period radiogroup defaulting to 7 days", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    const panel = statsPanel(pop);
    await expect(panel).toBeVisible();
    const mascot = panel.getByRole("img", { name: /MetAgent/ }).first();
    await expect(mascot).toBeVisible();
    const isSvg = await mascot.evaluate((e) => e.tagName.toLowerCase() === "svg" || !!e.querySelector("svg"));
    expect(isSvg, "mascot is inline SVG").toBe(true);

    const group = panel.getByRole("radiogroup", { name: "Period" });
    await expect(group).toBeVisible();
    const radios = group.getByRole("radio");
    await expect(radios).toHaveCount(3);
    for (const [i, name] of ["7 days", "30 days", "All time"].entries()) await expect(radios.nth(i)).toHaveAccessibleName(name);
    await expect(periodRadio(pop, "7 days")).toBeChecked();
    await expect(periodRadio(pop, "30 days")).not.toBeChecked();
    await expect(periodRadio(pop, "All time")).not.toBeChecked();
    expect(errorsOf(pop)).toEqual([]);
  });

  test("tiles show GET_STATS values per period; click and keyboard switch; choice persists", async ({ context, extensionId, serviceWorker }) => {
    const built = await buildStats(MIXED);
    await seed(serviceWorker, built);
    let pop = await openPopup(context, extensionId);
    await expectStats(pop, built.expected["7d"], "7 days (default)");

    await periodRadio(pop, "30 days").click();
    await expect(periodRadio(pop, "30 days")).toBeChecked();
    await expectStats(pop, built.expected["30d"], "after clicking 30 days");
    await periodRadio(pop, "All time").click();
    await expectStats(pop, built.expected.all, "after clicking All time");
    await periodRadio(pop, "7 days").click();
    await expectStats(pop, built.expected["7d"], "after clicking 7 days");

    // Keyboard only
    await periodRadio(pop, "7 days").focus();
    for (const [key, name, p] of [["ArrowRight", "30 days", "30d"], ["ArrowDown", "All time", "all"], ["ArrowLeft", "30 days", "30d"], ["ArrowUp", "7 days", "7d"], ["ArrowRight", "30 days", "30d"], ["ArrowRight", "All time", "all"]]) {
      await pop.keyboard.press(key);
      await expect(periodRadio(pop, name), `${key} → ${name}`).toBeChecked();
      await expect(periodRadio(pop, name), `${key} → ${name} focused`).toBeFocused();
      await expectStats(pop, built.expected[p], `after ${key} → ${name}`);
    }
    expect(errorsOf(pop)).toEqual([]);
    await pop.close();

    // Persisted across openings
    pop = await openPopup(context, extensionId);
    await expect(periodRadio(pop, "All time"), "All time is still chosen after reopening").toBeChecked();
    await expectStats(pop, built.expected.all, "reopened with All time");
    await periodRadio(pop, "30 days").click();
    await pop.waitForTimeout(400);
    await pop.close();
    pop = await openPopup(context, extensionId);
    await expect(periodRadio(pop, "30 days"), "30 days is still chosen after reopening").toBeChecked();
    await expectStats(pop, built.expected["30d"], "reopened with 30 days");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("time saved formats: seconds, minutes, h + min, whole hours; tile says estimate", async ({ context, extensionId, serviceWorker }) => {
    const { STATS_CONFIG } = await imp("src/bg/stats.js");
    // Whole hours: enough scans today for exactly 7200 s when the per-scan seconds divide it
    const per = STATS_CONFIG?.scanSeconds || 30;
    const n = 7200 % per === 0 ? 7200 / per : Math.ceil(7200 / per);
    const built = await buildStats([...MIXED.filter((e) => e.daysAgo !== 0), { kind: "scan", daysAgo: 0, n }]);
    await seed(serviceWorker, built);
    const pop = await openPopup(context, extensionId);
    await expectStats(pop, built.expected["7d"], "7 days (whole hours)");
    await periodRadio(pop, "30 days").click();
    await expectStats(pop, built.expected["30d"], "30 days");

    // Explicit format examples from the brief, independent of the store config
    const sanity = [[20, "20 s"], [130, "2 min"], [3660, "1 h 1 min"], [3599, "59 min"], [59, "59 s"]];
    for (const [sec, txt] of sanity) expect(bounded(timeRe(sec)).test(txt), `format self-check ${sec}`).toBe(true);
    expect(bounded(timeRe(7200)).test("2 h") && bounded(timeRe(7200)).test("2 h 0 min")).toBe(true);

    const v = await readValues(pop);
    expect(v["Time saved"]?.context ?? "", "Time saved tile says it is an estimate").toMatch(/estimat/i);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("seconds and h-min formats with the mixed data set", async ({ context, extensionId, serviceWorker }) => {
    const built = await buildStats(MIXED);
    await seed(serviceWorker, built);
    const pop = await openPopup(context, extensionId);
    // 7 days here is under a minute, All time is over an hour
    expect(built.expected["7d"].timeSavedSec).toBeLessThan(60);
    expect(built.expected.all.timeSavedSec).toBeGreaterThanOrEqual(3600);
    await expectStats(pop, built.expected["7d"], "seconds");
    await periodRadio(pop, "All time").click();
    await expectStats(pop, built.expected.all, "hours and minutes");
    expect(errorsOf(pop)).toEqual([]);
  });

  test("zero data: 0, 0, 0 s and no NaN/undefined in any period", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    for (const name of ["7 days", "30 days", "All time"]) {
      await periodRadio(pop, name).click();
      await expectTiles(pop, { scans: "0", poolOpens: "0", time: "0\\s?s" }, `zero data, ${name}`);
      const v = await readValues(pop);
      expect(v.__panelText, `${name}: panel text`).not.toMatch(/NaN|undefined|null|\[object/);
    }
    expect(errorsOf(pop)).toEqual([]);
  });

  test("very large numbers get thousands separators and fit their tiles", async ({ context, extensionId, serviceWorker }) => {
    // Learn the stored shape from the store, then scale today's counts (2 scans → 1,234,567; 1 open → 89,012)
    const built = await buildStats([{ kind: "scan", daysAgo: 0, n: 2 }, { kind: "open", daysAgo: 0, n: 1 }], (raw) => {
      const scale = (o) => {
        for (const [k, val] of Object.entries(o)) {
          if (val && typeof val === "object") scale(val);
          else if (val === 2) o[k] = 1234567;
          else if (val === 1) o[k] = 89012;
        }
      };
      scale(raw.days ?? raw);
    });
    expect(built.expected["7d"].scans).toBe(1234567);
    expect(built.expected["7d"].poolOpens).toBe(89012);
    await seed(serviceWorker, built);
    const pop = await openPopup(context, extensionId);
    await expectStats(pop, built.expected["7d"], "large numbers");
    const overflow = await pop.evaluate(probe, { mode: "overflow", labels: LABELS });
    expect(overflow, "tile overflow").toEqual({ "Tokens scanned": [], "Pools opened": [], "Time saved": [] });
    const scrollX = await pop.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(scrollX).toBe(false);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("GET_STATS unreachable: tiles show — and no console error", async ({ context, extensionId, serviceWorker }) => {
    const { MSG } = await imp("src/shared/protocol.js");
    await seed(serviceWorker, await buildStats(MIXED));
    const failGetStats = {
      fn: (type) => {
        const fail = (api) => {
          const rt = api?.runtime;
          if (!rt || typeof rt.sendMessage !== "function") return;
          const orig = rt.sendMessage.bind(rt);
          const fake = function (...args) {
            const msg = args.find((a) => a && typeof a === "object" && typeof a.type === "string");
            if (msg && msg.type === type) {
              const cb = args.find((a) => typeof a === "function");
              if (cb) { setTimeout(() => cb(undefined), 0); return undefined; }
              return Promise.reject(new Error("Could not establish connection. Receiving end does not exist."));
            }
            return orig(...args);
          };
          try { rt.sendMessage = fake; } catch {}
          if (rt.sendMessage !== fake) { try { Object.defineProperty(rt, "sendMessage", { value: fake, configurable: true, writable: true }); } catch {} }
          // @ts-ignore
          globalThis.__benchGetStatsFails = rt.sendMessage === fake;
        };
        // @ts-ignore
        fail(globalThis.chrome); fail(globalThis.browser);
      },
      arg: MSG.GET_STATS,
    };
    const pop = await openPopup(context, extensionId, { initScript: failGetStats });
    expect(await pop.evaluate(() => globalThis.__benchGetStatsFails), "benchmark stub installed").toBe(true);
    await expectTiles(pop, { scans: DASH, poolOpens: DASH, time: DASH }, "GET_STATS rejected");
    await periodRadio(pop, "30 days").click();
    await pop.waitForTimeout(500);
    await expectTiles(pop, { scans: DASH, poolOpens: DASH, time: DASH }, "GET_STATS rejected after period change");
    const v = await readValues(pop);
    expect(v.__panelText).not.toMatch(/NaN|undefined/);
    expect(errorsOf(pop)).toEqual([]);
  });

  test("reduced motion: no running animations in Stats; otherwise the mascot animates", async ({ context, extensionId }) => {
    const running = (pop) => pop.evaluate(() => {
      const panel = document.querySelector('[role="tabpanel"][aria-labelledby="metagent-popup-tab-stats"]');
      return document.getAnimations().filter((a) => a.playState === "running" && a.effect && /** @type {any} */ (a.effect).target && panel?.contains(/** @type {any} */ (a.effect).target))
        .map((a) => /** @type {any} */ (a).animationName || a.constructor.name);
    });
    const calm = await openPopup(context, extensionId, { reducedMotion: "reduce" });
    await calm.waitForTimeout(1500);
    expect(await running(calm), "running animations with prefers-reduced-motion: reduce").toEqual([]);
    const lively = await openPopup(context, extensionId, { reducedMotion: "no-preference" });
    await lively.waitForTimeout(1500);
    expect((await running(lively)).length, "a mascot animation runs without reduced motion").toBeGreaterThan(0);
    expect(errorsOf(calm)).toEqual([]);
    expect(errorsOf(lively)).toEqual([]);
  });

  // Since 4b the popup always shows the default colours; the preset colours only the in-page widget.
  // Updated openly in 4c: this used to expect the tiles to recolour.
  test("theme preset leaves the popup's tile / accent colours on Default", async ({ context, extensionId, serviceWorker }) => {
    await seed(serviceWorker, await buildStats(MIXED));
    await serviceWorker.evaluate(() => chrome.storage.local.set({ metagent_theme: "default" }));
    const pop = await openPopup(context, extensionId, { reducedMotion: "reduce" });
    const built = await buildStats(MIXED);
    await expectStats(pop, built.expected["7d"], "before theme switch");
    await pop.waitForTimeout(500);
    const before = await pop.evaluate(probe, { mode: "colors", labels: LABELS });
    expect(before.count).toBe(3);
    for (const theme of ["blaze", "jungle"]) {
      await serviceWorker.evaluate((t) => chrome.storage.local.set({ metagent_theme: t }), theme);
      await pop.waitForTimeout(500);
      expect((await pop.evaluate(probe, { mode: "colors", labels: LABELS })).sig,
        `tile/period colours stay Default with the ${theme} preset`).toBe(before.sig);
    }
    expect(errorsOf(pop)).toEqual([]);
  });

  test("axe (serious + critical) clean on every tab", async ({ context, extensionId, serviceWorker }) => {
    await seed(serviceWorker, await buildStats(MIXED));
    const pop = await openPopup(context, extensionId, { reducedMotion: "reduce" });
    const bad = {};
    for (const id of TAB_IDS) {
      await pop.locator(`#metagent-popup-tab-${id}`).click();
      await pop.waitForTimeout(400);
      const result = await new AxeBuilder({ page: pop }).withTags(["wcag2a", "wcag2aa"]).analyze();
      bad[id] = result.violations.filter((v) => ["serious", "critical"].includes(v.impact))
        .map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
    }
    expect(bad).toEqual({ stats: [], alerts: [], settings: [], account: [] });
    expect(errorsOf(pop)).toEqual([]);
  });

  test("keyboard focus is visible on every Stats panel control", async ({ context, extensionId, serviceWorker }) => {
    await seed(serviceWorker, await buildStats(MIXED));
    const pop = await openPopup(context, extensionId, { reducedMotion: "reduce" });
    await pop.waitForTimeout(500);
    // Tab through the popup. Each Stats control's area is captured while focused and again after
    // the next Tab moved focus away: an unchanged picture means no visible focus indicator.
    await pop.evaluate(() => { /** @type {HTMLElement} */ (document.activeElement)?.blur?.(); });
    const seen = [];
    const invisible = [];
    let inPanelCount = 0;
    let prev = null;
    for (let i = 0; i < 20; i++) {
      await pop.keyboard.press("Tab");
      await pop.waitForTimeout(300);
      if (prev) {
        const after = await pop.screenshot({ clip: prev.clip });
        if (after.equals(prev.shot)) invisible.push(prev.name);
        prev = null;
      }
      const info = await pop.evaluate(() => {
        const el = /** @type {HTMLElement} */ (document.activeElement);
        const panel = document.querySelector('[role="tabpanel"][aria-labelledby="metagent-popup-tab-stats"]');
        if (!el || el === document.body || !panel?.contains(el)) return null;
        let box = el.getBoundingClientRect();
        // A visually hidden native input: use its label's box
        if (box.width < 4 || box.height < 4) {
          const lab = /** @type {any} */ (el).labels?.[0] || el.closest("label") || el.parentElement;
          if (lab) box = lab.getBoundingClientRect();
        }
        const name = el.id || el.getAttribute("aria-label") || (el.innerText || "").trim().slice(0, 30) || el.tagName;
        return { name, x: Math.max(0, box.left - 6), y: Math.max(0, box.top - 6), width: box.width + 12, height: box.height + 12 };
      });
      if (!info) continue;
      if (seen.includes(info.name)) break;
      seen.push(info.name);
      inPanelCount++;
      const clip = { x: info.x, y: info.y, width: Math.min(info.width, W - info.x), height: Math.min(info.height, H - info.y) };
      prev = { name: info.name, clip, shot: await pop.screenshot({ clip }) };
    }
    expect(inPanelCount, "Stats panel has keyboard-focusable controls (at least the period switch)").toBeGreaterThan(0);
    expect(invisible, `controls without a visible focus indicator (checked: ${seen.join(", ")})`).toEqual([]);
  });

  test("This page card: browser page, normal page with Scan button, no tab in ?view=tab", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    // The popup page itself is the active tab: a browser page
    await expect(statsPanel(pop)).toContainText("can't run on browser pages");

    const page = await context.newPage();
    await page.goto(NORMAL_PAGE);
    await page.bringToFront();
    await pop.locator("#metagent-popup-tab-account").click();
    await pop.locator("#metagent-popup-tab-stats").click();
    const scan = pop.locator("#metagent-popup-scan");
    await expect(scan).toBeVisible();
    await expect(scan).toHaveText("Scan this page");
    expect(await scan.evaluate((b) => !!b.closest('[role="tabpanel"][aria-labelledby="metagent-popup-tab-stats"]'))).toBe(true);
    expect(errorsOf(pop)).toEqual([]);

    const inTab = await openPopup(context, extensionId, { query: "?view=tab", viewport: { width: 1280, height: 800 } });
    await expect(inTab.locator("#metagent-popup-tab-stats")).toHaveAttribute("aria-selected", "true");
    await expect(statsPanel(inTab)).toContainText("Open a trading page");
    expect(errorsOf(inTab)).toEqual([]);
  });

  test("?view=tab mode: Stats with tiles, no horizontal scroll", async ({ context, extensionId, serviceWorker }) => {
    const built = await buildStats(MIXED);
    await seed(serviceWorker, built);
    const pop = await openPopup(context, extensionId, { query: "?view=tab", viewport: { width: 1280, height: 800 } });
    await expect(pop.locator("#metagent-popup-tab-stats")).toHaveAttribute("aria-selected", "true");
    await expectStats(pop, built.expected["7d"], "?view=tab");
    await periodRadio(pop, "All time").click();
    await expectStats(pop, built.expected.all, "?view=tab All time");
    expect(await pop.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    await pop.locator("#metagent-popup-tab-alerts").click();
    await expect(pop.getByRole("tabpanel", { name: "Alerts" })).toBeVisible();
    expect(errorsOf(pop)).toEqual([]);
  });

  test("Alerts, Settings and Account still work; Account no longer promises 2 devices", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId);
    await pop.locator("#metagent-popup-tab-alerts").click();
    // Since 3c the tab opens on its list of sections; a row opens the section (updated openly in 4c)
    await pop.locator("#metagent-popup-row-telegram").click();
    await expect(pop.locator("#metagent-notif-pane-telegram")).toBeVisible();
    await expect(pop.locator("#metagent-tg-token")).toBeVisible();
    await pop.locator("#metagent-popup-tab-settings").click();
    await expect(pop.getByRole("tabpanel", { name: "Settings" })).toBeVisible();
    await pop.locator("#metagent-popup-row-general").click(); // since 3c: list first (updated openly in 4c)
    await expect(pop.locator("#metagent-settings-overlay .metagent-settings-card")).toBeVisible();
    await pop.locator("#metagent-popup-tab-account").click();
    const account = pop.getByRole("tabpanel", { name: "Account" });
    await expect(account).toBeVisible();
    await expect(account).toContainText("No email, no password");
    await expect(account).not.toContainText(/\b(2|two)\s+devices\b/i);
    expect(errorsOf(pop)).toEqual([]);
  });
});
