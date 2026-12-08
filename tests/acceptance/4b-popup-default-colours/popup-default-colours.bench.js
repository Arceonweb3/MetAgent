// @ts-check
// Hidden black-box benchmark for task 4b-popup-default-colours: the popup always shows MetAgent's
// default colours, whatever colour preset is stored; the preset keeps colouring the in-page widget.
// Interfaces used (from the brief): metagent_theme in storage, popup ids/roles, the Settings → General
// colour radiogroup (#metagent-sw-theme-<id>, role radio, aria-checked), computed styles, the widget
// on a mocked trading page. Widget reference: ./widget-baseline.json, a copy of the repo's
// tests/e2e/preset-styles.baseline.json taken before the change ("exactly as today").
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const fx = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);
const { test, expect, token, mockApis, inShadow, waitForWidget, storageGet, storageSet, openPopup } = fx;

const PRESETS = ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"];
const NON_DEFAULT = PRESETS.filter((p) => p !== "default");
const WIDGET_BASELINE = JSON.parse(fs.readFileSync(path.join(HERE, "widget-baseline.json"), "utf8"));

const T = token({
  seed: "bench-4b",
  symbol: "BNC",
  pools: [
    { type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 },
    { type: "DLMM", quote: "SOL", binStep: 100, baseFee: 1 },
    { type: "DAMM v2", quote: "USDC", baseFee: 2 },
  ],
});

// ── Popup states compared against the popup under Default ──
const STATES = ["stats", "alerts", "alerts/telegram", "settings", "settings/general", "settings/dlmm", "account"];

async function go(pop, state) {
  const [tab, row] = state.split("/");
  await pop.locator(`#metagent-popup-tab-${tab}`).click();
  await expect(pop.locator(`#metagent-popup-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
  if (row) {
    await pop.locator(`#metagent-popup-row-${row}`).click();
    if (tab === "settings") await expect(pop.locator(`#metagent-sw-panel-${row}`)).toBeVisible();
    else await pop.waitForTimeout(200);
  }
  if (tab === "stats") {
    // The mascot greets on arrival; compare once it idles so both sides show the same pose
    await expect(pop.locator("#metagent-popup-panel-stats").getByRole("img", { name: /^MetAgent mascot/ }))
      .toHaveAccessibleName("MetAgent mascot, idle", { timeout: 8000 });
  }
}

// Computed colour fingerprint of everything rendered in the popup (no focus, no hover).
// The preset picker's swatch stripes carry fixed preset colours and are left out; its radios are
// compared by state (checked / unchecked), since which one is checked follows the stored preset.
function fingerprint() {
  const PROPS = ["color", "backgroundColor", "backgroundImage", "borderTopColor", "borderRightColor", "borderBottomColor",
    "borderLeftColor", "boxShadow", "outlineColor", "textShadow", "fill", "stroke", "accentColor", "filter", "opacity", "stopColor"];
  const PSEUDO = ["color", "backgroundColor", "backgroundImage", "borderTopColor", "borderBottomColor", "boxShadow"];
  // @ts-ignore
  document.activeElement?.blur?.();
  const out = {};
  const key = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const i = e.parentElement ? [...e.parentElement.children].indexOf(e) : 0;
      parts.unshift(`${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}:${i}`);
    }
    return parts.join(">") || "html";
  };
  const read = (cs, props) => Object.fromEntries(props.map((p) => [p, cs[p]]));
  const radios = { checked: null, unchecked: null };
  for (const el of [document.documentElement, ...document.querySelectorAll("body, body *")]) {
    if (el.closest(".metagent-sw-theme-stripe")) continue;
    const vis = el.getClientRects().length > 0 || el.tagName === "stop" || el.tagName === "BODY";
    if (!vis) continue;
    if (el.matches("[role=radio][data-theme]")) {
      const st = el.getAttribute("aria-checked") === "true" ? "checked" : "unchecked";
      if (!radios[st]) radios[st] = read(getComputedStyle(el), PROPS);
      continue;
    }
    if (el.closest("[role=radio][data-theme]")) continue; // name text: compared via the radio's own colours
    const entry = { self: read(getComputedStyle(el), PROPS) };
    for (const ps of ["::before", "::after"]) {
      const cs = getComputedStyle(el, ps);
      if (cs.content && cs.content !== "none" && cs.content !== "normal") entry[ps] = read(cs, PSEUDO);
    }
    out[key(el)] = entry;
  }
  // @ts-ignore
  const logo = document.querySelector(".metagent-popup-logo");
  return {
    logo: logo?.getAttribute("src")?.match(/assets\/icons\/logos\/[^/?#]+$/)?.[0] || null,
    logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0),
    radios,
    elements: out,
  };
}

async function capture(pop) {
  await pop.mouse.move(0, 0);
  return pop.evaluate(fingerprint);
}

// Reduced motion keeps the mascot still; the popup otherwise behaves the same
async function popupAt(context, extensionId, query = "") {
  const pop = await openPopup(context, extensionId, { query });
  await pop.emulateMedia({ reducedMotion: "reduce" });
  return pop;
}

// Reference: the popup under Default, every state
async function defaultReference(context, extensionId, serviceWorker, query = "") {
  await storageSet(serviceWorker, { metagent_theme: "default" });
  const pop = await popupAt(context, extensionId, query);
  const ref = {};
  for (const s of STATES) {
    await go(pop, s);
    await pop.waitForTimeout(300);
    ref[s] = await capture(pop);
  }
  expect(ref.stats.logo, "popup logo under Default").toBe("assets/icons/logos/default.png");
  expect(pop.metagentErrors, "console errors (Default reference)").toEqual([]);
  await pop.close();
  return ref;
}

// Brief diff for a readable failure: which elements / properties differ from Default
function diff(got, ref) {
  const lines = [];
  if (got.logo !== ref.logo) lines.push(`logo: ${got.logo} (expected ${ref.logo})`);
  if (!got.logoLoaded) lines.push("logo not loaded");
  for (const st of ["checked", "unchecked"]) {
    const a = got.radios[st]; const b = ref.radios[st];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      for (const p of Object.keys(b || a || {})) if (a?.[p] !== b?.[p]) lines.push(`preset radio (${st}).${p}: ${a?.[p]} vs default ${b?.[p]}`);
    }
  }
  for (const k of new Set([...Object.keys(ref.elements), ...Object.keys(got.elements)])) {
    const a = got.elements[k]; const b = ref.elements[k];
    if (!a || !b) { lines.push(`${k}: ${a ? "extra" : "missing"}`); continue; }
    for (const part of new Set([...Object.keys(a), ...Object.keys(b)])) {
      for (const p of Object.keys(b[part] || a[part] || {})) {
        if (a[part]?.[p] !== b[part]?.[p]) lines.push(`${k}${part === "self" ? "" : part}.${p}: ${a[part]?.[p]} vs default ${b[part]?.[p]}`);
      }
    }
  }
  return lines.slice(0, 12);
}

// The state on screen equals Default (polled: colour transitions may still be running)
async function expectDefaultLook(pop, ref, label) {
  await expect.poll(async () => diff(await capture(pop), ref), { message: `${label}: popup differs from Default`, timeout: 6000 }).toEqual([]);
}

const radio = (pop, id) => pop.locator(`#metagent-sw-theme-${id}`);
async function expectPicked(pop, id) {
  for (const p of PRESETS) await expect(radio(pop, p), `picker: ${p}`).toHaveAttribute("aria-checked", String(p === id));
}

async function widgetMatches(page, theme) {
  await page.waitForFunction((expectedTheme) => {
    const root = document.querySelector("metagent-host")?.shadowRoot;
    const widget = root?.getElementById("metagent-widget");
    const logo = root?.querySelector(".metagent-logo");
    if (!widget || !logo) return false;
    const srcOk = logo.getAttribute("src")?.endsWith(`/assets/icons/logos/${expectedTheme}.png`);
    const loaded = logo.complete && logo.naturalWidth > 0;
    const settled = widget.getAnimations({ subtree: true }).every((a) => a.playState !== "running");
    return Boolean(srcOk && loaded && settled);
  }, theme, { timeout: 10000 }).catch(() => {});
  const props = ["backgroundColor", "backgroundImage", "color", "borderTopColor", "borderTopWidth", "borderRadius", "boxShadow", "outlineStyle", "filter"];
  await expect.poll(() => page.evaluate(({ sels, props }) => {
    const root = document.querySelector("metagent-host")?.shadowRoot;
    const logo = root?.querySelector(".metagent-logo");
    const styles = {};
    for (const sel of sels) {
      const el = root?.querySelector(sel);
      if (!el) { styles[sel] = null; continue; }
      const cs = getComputedStyle(el);
      styles[sel] = Object.fromEntries(props.map((p) => [p, cs[p]]));
    }
    return { logo: logo?.getAttribute("src")?.match(/assets\/icons\/logos\/[^/]+$/)?.[0] || null, styles };
  }, { sels: Object.keys(WIDGET_BASELINE[theme]), props }), { message: `widget in ${theme}`, timeout: 8000 })
    .toEqual({ logo: `assets/icons/logos/${theme}.png`, styles: WIDGET_BASELINE[theme] });
}

test.describe("4b popup default colours", () => {
  test("popup opened with any stored preset (or an unknown id) looks exactly like Default", async ({ context, extensionId, serviceWorker }) => {
    test.setTimeout(400_000);
    const ref = await defaultReference(context, extensionId, serviceWorker);
    for (const theme of [...NON_DEFAULT, "neon-unknown-preset"]) {
      await storageSet(serviceWorker, { metagent_theme: theme });
      const pop = await popupAt(context, extensionId);
      for (const s of STATES) {
        await go(pop, s);
        if (s === "settings/general") await expectPicked(pop, PRESETS.includes(theme) ? theme : "default");
        await expectDefaultLook(pop, ref[s], `stored ${theme}, ${s}`);
      }
      expect(pop.metagentErrors, `console errors with ${theme}`).toEqual([]);
      await pop.close();
    }
  });

  test("preset changed in storage while the popup is open: popup stays Default", async ({ context, extensionId, serviceWorker }) => {
    test.setTimeout(300_000);
    const ref = await defaultReference(context, extensionId, serviceWorker);
    const pop = await popupAt(context, extensionId);
    const cycle = ["stats", "settings/general", "alerts", "account", "settings/dlmm", "alerts/telegram", "settings"];
    let i = 0;
    for (const theme of [...NON_DEFAULT, "default", "crimson"]) {
      const s = cycle[i++ % cycle.length];
      await go(pop, s);
      await storageSet(serviceWorker, { metagent_theme: theme });
      await pop.waitForTimeout(400);
      await expectDefaultLook(pop, ref[s], `changed to ${theme} while on ${s}`);
      // General opened after the change shows the stored preset
      if (s === "settings/general") { await go(pop, "settings"); await go(pop, "settings/general"); await expectPicked(pop, theme); }
    }
    // After the changes, every state still Default
    for (const s of STATES) {
      await go(pop, s);
      await expectDefaultLook(pop, ref[s], `after changes (crimson stored), ${s}`);
    }
    expect(pop.metagentErrors).toEqual([]);
  });

  test("picker in Settings → General: shows, saves and selects the preset; the popup stays Default", async ({ context, extensionId, serviceWorker }) => {
    test.setTimeout(300_000);
    const ref = await defaultReference(context, extensionId, serviceWorker);
    await storageSet(serviceWorker, { metagent_theme: "jungle" });
    const pop = await popupAt(context, extensionId);
    await go(pop, "settings/general");
    await expectPicked(pop, "jungle");
    await expectDefaultLook(pop, ref["settings/general"], "stored jungle, General");
    for (const theme of ["amethyst", "blaze", "candy", "midnight", "crimson", "default", "jungle"]) {
      await radio(pop, theme).click();
      await expectPicked(pop, theme);
      await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_theme"])).metagent_theme, { message: `saved ${theme}` }).toBe(theme);
      await pop.waitForTimeout(300);
      await expectDefaultLook(pop, ref["settings/general"], `picked ${theme}, General`);
    }
    // Keyboard: arrow keys move and select (radio pattern), still saving
    await radio(pop, "jungle").focus();
    await pop.keyboard.press("ArrowRight");
    await expectPicked(pop, "crimson");
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_theme"])).metagent_theme).toBe("crimson");
    for (const s of ["stats", "settings", "alerts/telegram", "account", "settings/dlmm"]) {
      await go(pop, s);
      await expectDefaultLook(pop, ref[s], `picked crimson, then ${s}`);
    }
    // Reopened: the picker shows the saved choice
    await pop.close();
    const again = await popupAt(context, extensionId, "");
    await go(again, "settings/general");
    await expectPicked(again, "crimson");
    await expectDefaultLook(again, ref["settings/general"], "reopened with crimson, General");
    expect(pop.metagentErrors).toEqual([]);
    expect(again.metagentErrors).toEqual([]);
  });

  test("the widget on a trading page follows the preset picked in the popup, exactly as before", async ({ context, page, extensionId, serviceWorker }) => {
    test.setTimeout(300_000);
    const ref = await defaultReference(context, extensionId, serviceWorker);
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
    await widgetMatches(page, "default");

    const pop = await popupAt(context, extensionId);
    await go(pop, "settings/general");
    for (const theme of [...NON_DEFAULT, "default"]) {
      await radio(pop, theme).click();
      await expectPicked(pop, theme);
      await widgetMatches(page, theme);
      await expectDefaultLook(pop, ref["settings/general"], `picked ${theme} with a widget open`);
    }
    // A change from another tab (storage directly) also reaches the widget; popup still Default
    await storageSet(serviceWorker, { metagent_theme: "candy" });
    await widgetMatches(page, "candy");
    await expectDefaultLook(pop, ref["settings/general"], "candy set from elsewhere, widget open");
    await go(pop, "settings");
    await go(pop, "settings/general");
    await expectPicked(pop, "candy");
    await expectDefaultLook(pop, ref["settings/general"], "candy set from elsewhere, General reopened");
    // A page loaded with a preset stored paints it from the start
    await storageSet(serviceWorker, { metagent_theme: "midnight" });
    const page2 = await context.newPage();
    const errs = [];
    page2.on("pageerror", (e) => errs.push(e.message));
    await page2.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page2);
    await expect(inShadow(page2, ".metagent-pool-card")).toHaveCount(3);
    await widgetMatches(page2, "midnight");
    expect(errs).toEqual([]);
    expect(page.metagentErrors).toEqual([]);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("popup opened as a tab (?view=tab) with a preset stored looks like Default as a tab", async ({ context, extensionId, serviceWorker }) => {
    test.setTimeout(300_000);
    const ref = await defaultReference(context, extensionId, serviceWorker, "?view=tab");
    for (const theme of ["candy", "midnight"]) {
      await storageSet(serviceWorker, { metagent_theme: theme });
      const pop = await popupAt(context, extensionId, "?view=tab");
      for (const s of STATES) {
        await go(pop, s);
        await expectDefaultLook(pop, ref[s], `tab view, ${theme}, ${s}`);
      }
      await storageSet(serviceWorker, { metagent_theme: "blaze" });
      await go(pop, "stats");
      await expectDefaultLook(pop, ref.stats, `tab view, changed to blaze`);
      const scrollX = await pop.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(scrollX, "tab view horizontal scroll").toBe(false);
      expect(pop.metagentErrors).toEqual([]);
      await pop.close();
    }
  });

  for (const theme of ["midnight", "candy", "neon-unknown-preset"]) {
    test(`with ${theme} stored: axe clean, fits 420 × 600, no horizontal scroll, no console errors`, async ({ context, extensionId, serviceWorker }) => {
      await storageSet(serviceWorker, { metagent_theme: theme });
      const pop = await popupAt(context, extensionId);
      await expect(pop.locator(".metagent-popup-logo")).toHaveAttribute("src", /\/assets\/icons\/logos\/default\.png$/);
      const bad = [];
      for (const s of STATES) {
        await go(pop, s);
        await pop.waitForTimeout(300);
        const overflow = await pop.evaluate(() => {
          const root = document.getElementById("metagent-popup");
          return { x: document.documentElement.scrollWidth > window.innerWidth, w: root?.offsetWidth, h: root?.offsetHeight };
        });
        expect.soft(overflow, `${theme} ${s} size`).toEqual({ x: false, w: 420, h: 600 });
        const result = await new AxeBuilder({ page: pop }).withTags(["wcag2a", "wcag2aa"]).analyze();
        for (const v of result.violations.filter((v) => ["serious", "critical"].includes(v.impact))) {
          bad.push(`${s}: ${v.id} (${v.impact}, ${v.nodes.length}x) ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);
        }
      }
      expect.soft(bad, "axe serious/critical").toEqual([]);
      expect(pop.metagentErrors).toEqual([]);
    });
  }
});
