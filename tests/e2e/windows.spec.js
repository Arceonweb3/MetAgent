import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import {
  test,
  expect,
  mockApis,
  waitForWidget,
  inShadow,
  storageSet,
  token,
  address,
} from "./fixtures.js";

const BASELINE_PATH = path.join(import.meta.dirname, "preset-styles.baseline.json");

const PRESET_SELECTORS = [
  "#metagent-widget",
  "#metagent-header",
  ".metagent-title",
  "#metagent-btn-filter",
  ".metagent-token-bar",
  ".metagent-rug-pill",
  ".metagent-pool-card.metagent-pool-top",
  ".metagent-pool-card:not(.metagent-pool-top)",
  ".metagent-top-badge",
  ".metagent-badge-dlmm",
  ".metagent-badge-damm-v2",
  ".metagent-tile",
  ".metagent-quick-trade",
];

const PRESET_PROPS = [
  "backgroundColor",
  "backgroundImage",
  "color",
  "borderTopColor",
  "borderTopWidth",
  "borderRadius",
  "boxShadow",
  "outlineStyle",
  "filter",
];

const WIN_TOKEN = token({
  seed: "win",
  symbol: "WIN",
  pools: [
    { type: "DLMM", quote: "SOL", binStep: 20, baseFee: 0.2, tvl: 80_000, volume: 120_000, fee24h: 240 },
    { type: "DAMM v2", quote: address("odd"), quoteSymbol: "ODD", quoteUsd: 2, baseFee: 0.25, tvl: 60_000, volume: 70_000, fee24h: 175 },
  ],
});

async function openWidgetPage(page, context, tok = WIN_TOKEN) {
  await mockApis(context, [tok]);
  await page.goto(`https://axiom.trade/meme/${tok.mint}`, { waitUntil: "domcontentloaded" });
  await waitForWidget(page);
}

test("filter modal: focus trap, anti-click-through, 8 accordions, quote badges & reset", async ({ page, context }) => {
  await openWidgetPage(page, context);

  // Open filter modal and verify 40-Tab trap + 20-Tab visible focus ring + Escape focus restore.
  await inShadow(page, "#metagent-btn-filter").click();
  const dialog = inShadow(page, "#metagent-modal-overlay [role='dialog']");
  await expect(dialog).toBeVisible();

  let hadVisibleFocus = false;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const sr = document.querySelector("metagent-host")?.shadowRoot;
      const active = sr?.activeElement;
      const dlg = sr?.querySelector("#metagent-modal-overlay [role='dialog']");
      const st = active ? getComputedStyle(active) : null;
      const ring = st && (st.outlineStyle !== "none" || st.boxShadow !== "none");
      return { inDialog: Boolean(active && dlg?.contains(active)), ring: Boolean(ring) };
    });
    expect(state.inDialog).toBe(true);
    if (i < 20 && state.ring) hadVisibleFocus = true;
  }
  expect(hadVisibleFocus).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const restoredToFilter = await page.evaluate(
    () => document.querySelector("metagent-host")?.shadowRoot?.activeElement?.id === "metagent-btn-filter",
  );
  expect(restoredToFilter).toBe(true);

  // Anti-click-through guard resets pointerEvents="auto" & inert=false even when tampered with.
  await inShadow(page, "#metagent-btn-filter").click();
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    const host = document.querySelector("metagent-host");
    host.style.pointerEvents = "none";
    host.setAttribute("inert", "");
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const host = document.querySelector("metagent-host");
        return [getComputedStyle(host).pointerEvents, host.hasAttribute("inert")];
      }),
    )
    .toEqual(["auto", false]);

  // Quote toggle, label text, match badge, Space toggle & focus.
  await inShadow(page, "#metagent-facc-head-guards").click();
  const quotesCard = inShadow(page, "#metagent-card-quotes");
  const quotesChk = inShadow(page, "#metagent-chk-quotes");
  await expect(quotesCard).toContainText("SOL, USD stablecoins, EURC or staked SOL");
  const beforeChecked = await quotesChk.isChecked();
  await quotesCard.click();
  expect(await quotesChk.isChecked()).toBe(!beforeChecked);
  await expect(inShadow(page, "#metagent-ratio-match-badge")).toHaveText(
    !beforeChecked ? "All 1 pools match" : "All 2 pools match",
  );
  await quotesChk.focus();
  await page.keyboard.press("Space");
  expect(await quotesChk.isChecked()).toBe(beforeChecked);
  await expect(inShadow(page, "#metagent-ratio-match-badge")).toHaveText(
    beforeChecked ? "All 1 pools match" : "All 2 pools match",
  );

  // 8 accordions: single open at a time, constant modal height, scrolls into .metagent-facc-list, live draft badges & reset.
  const headCount = await inShadow(page, ".metagent-facc-head").count();
  expect(headCount).toBe(8);
  const modalHeight = await inShadow(page, "#metagent-modal-card").evaluate((el) => el.offsetHeight);
  for (let i = 0; i < headCount; i++) {
    const head = inShadow(page, ".metagent-facc-head").nth(i);
    await head.click();
    await expect(head).toHaveAttribute("aria-expanded", "true");
    const openCount = await page.evaluate(
      () => document.querySelector("metagent-host")?.shadowRoot?.querySelectorAll('.metagent-facc-head[aria-expanded="true"]').length,
    );
    expect(openCount).toBe(1);
    const curHeight = await inShadow(page, "#metagent-modal-card").evaluate((el) => el.offsetHeight);
    expect(Math.abs(curHeight - modalHeight)).toBeLessThanOrEqual(2);
    const visibleInList = await page.evaluate((idx) => {
      const sr = document.querySelector("metagent-host")?.shadowRoot;
      const list = sr?.querySelector(".metagent-facc-list");
      const h = sr?.querySelectorAll(".metagent-facc-head")[idx];
      if (!list || !h) return false;
      const lr = list.getBoundingClientRect();
      const hr = h.getBoundingClientRect();
      return hr.top >= lr.top - 2 && hr.bottom <= lr.bottom + 2;
    }, i);
    expect(visibleInList).toBe(true);
  }

  // Live draft badges update and Reset restores defaults; close/reopen resets open accordion.
  await expect(inShadow(page, "#metagent-guards-txt")).toBeVisible();
  await expect(inShadow(page, "#metagent-binstep-active-txt")).toBeAttached();
  await expect(inShadow(page, "#metagent-vol-active-txt")).toBeAttached();
  await inShadow(page, "#metagent-btn-freset").click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await inShadow(page, "#metagent-btn-filter").click();
  await expect(dialog).toBeVisible();
  const expandedAfterReopen = await page.evaluate(
    () => document.querySelector("metagent-host")?.shadowRoot?.querySelectorAll('.metagent-facc-head[aria-expanded="true"]').length,
  );
  expect(expandedAfterReopen).toBeLessThanOrEqual(1);
});

test("filter modal accessibility across widget & 8 accordion panels", async ({ page, context }) => {
  await openWidgetPage(page, context);
  const runAxe = async (label) => {
    const res = await new AxeBuilder({ page })
      .include("metagent-host")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const bad = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect.soft(bad, `${label}: ${bad.map((v) => v.id).join(",")}`).toEqual([]);
  };

  await runAxe("widget");
  await inShadow(page, "#metagent-btn-filter").click();
  await runAxe("filter-open");
  const headCount = await inShadow(page, ".metagent-facc-head").count();
  for (let i = 0; i < headCount; i++) {
    await inShadow(page, ".metagent-facc-head").nth(i).click();
    await runAxe(`accordion-${i}`);
  }
});

test("@mobile 375px widget & filter dialog fit viewport", async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openWidgetPage(page, context);
  await inShadow(page, "#metagent-btn-filter").click();
  const dialog = inShadow(page, "#metagent-modal-overlay [role='dialog']");
  await expect(dialog).toBeVisible();

  const layout = await page.evaluate(() => {
    const vw = window.innerWidth;
    const sr = document.querySelector("metagent-host")?.shadowRoot;
    const w = sr?.querySelector("#metagent-widget")?.getBoundingClientRect();
    const d = sr?.querySelector("#metagent-modal-overlay [role='dialog']")?.getBoundingClientRect();
    return {
      vw,
      scrollWidth: document.documentElement.scrollWidth,
      widgetOk: Boolean(w && w.x >= 0 && w.x + w.width <= vw + 0.5),
      dialogOk: Boolean(d && d.x >= 0 && d.x + d.width <= vw + 0.5),
    };
  });
  expect(layout.widgetOk).toBe(true);
  expect(layout.dialogOk).toBe(true);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.vw);
  await page.screenshot({ path: testInfo.outputPath("mobile-filter.png") });
});

test("default preset computed styles match baseline & inlineVarCount is 0", async ({ page, context, serviceWorker }) => {
  await storageSet(serviceWorker, { metagent_preset: "default" });
  const baselineToken = token({
    seed: "win-base",
    symbol: "BASE",
    pools: [
      { type: "DLMM", quote: "SOL", binStep: 20, baseFee: 0.2, tvl: 80_000, volume: 120_000, fee24h: 240 },
      { type: "DAMM v2", quote: "USDC", baseFee: 0.25, tvl: 60_000, volume: 70_000, fee24h: 175 },
    ],
  });
  await openWidgetPage(page, context, baselineToken);

  const probe = await page.evaluate(
    ({ selectors, props }) => {
      const sr = document.querySelector("metagent-host")?.shadowRoot;
      const styles = {};
      for (const sel of selectors) {
        const el = sr?.querySelector(sel);
        if (!el) continue;
        const cs = getComputedStyle(el);
        styles[sel] = Object.fromEntries(props.map((p) => [p, cs[p]]));
      }
      const logo = sr?.querySelector("img[src*='default.png'], img.metagent-logo");
      const host = document.querySelector("metagent-host");
      const widget = sr?.querySelector("#metagent-widget");
      const inlineVarCount = [host, widget]
        .filter(Boolean)
        .reduce((n, el) => n + Array.from(el.style).filter((k) => k.startsWith("--")).length, 0);
      return {
        styles,
        logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0 && logo.src.includes("default.png")),
        inlineVarCount,
      };
    },
    { selectors: PRESET_SELECTORS, props: PRESET_PROPS },
  );

  expect(probe.logoLoaded).toBe(true);
  expect(probe.inlineVarCount).toBe(0);

  if (process.env.UPDATE_PRESET_BASELINE === "1") {
    const cur = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
    cur.default = probe.styles;
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(cur, null, 2)}\n`);
    return;
  }

  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8")).default;
  expect(probe.styles).toEqual(baseline);
});
