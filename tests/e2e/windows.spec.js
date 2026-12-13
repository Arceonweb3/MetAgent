// @ts-check
// The centred window on the page (filter): keyboard, focus, accessibility, layout. Settings and Alerts
// live in the toolbar popup: tests/e2e/popup.spec.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, address, mockApis, inShadow, waitForWidget } from "./fixtures.js";

const T = token({
  seed: "windows",
  symbol: "WIN",
  pools: [
    { type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 },
    { type: "DLMM", quote: "SOL", binStep: 100, baseFee: 1 },
    { type: "DAMM v2", quote: "USDC", baseFee: 2 },
  ],
});

async function open(page, context) {
  await mockApis(context, [T]);
  await page.goto(`https://dexscreener.com/solana/${T.mint}`);
  await waitForWidget(page);
  await expect(inShadow(page, ".metagent-pool-card")).toHaveCount(3);
}

// Element in focus, followed into the shadow root
const focusedId = (page) => page.evaluate(() => {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el?.id || el?.className || el?.tagName;
});

test.describe("windows", () => {
  for (const [name, button, overlay] of [
    ["filter", "#metagent-btn-filter", "#metagent-modal-overlay"],
  ]) {
    test(`${name}: opens as a dialog, keeps Tab inside, Escape closes and focus returns`, async ({ context, page }) => {
      await open(page, context);
      await inShadow(page, button).focus();
      await page.keyboard.press("Enter");
      const dialog = inShadow(page, `${overlay} [role='dialog']`);
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute("aria-modal", "true");

      // 40 Tabs never leave the window
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate((sel) => {
          const root = document.querySelector("metagent-host").shadowRoot;
          return root.querySelector(sel).contains(root.activeElement);
        }, overlay);
        expect(inside, `Tab #${i + 1} left the ${name} window`).toBe(true);
      }
      // Every control reached by Tab shows a focus indicator (outline or box-shadow)
      const unfocusable = [];
      for (let i = 0; i < 20; i++) {
        await page.keyboard.press("Tab");
        const r = await page.evaluate(() => {
          const el = document.querySelector("metagent-host").shadowRoot.activeElement;
          const cs = getComputedStyle(el);
          return { id: el.id || el.className, visible: cs.outlineStyle !== "none" || cs.boxShadow !== "none" };
        });
        if (!r.visible && !unfocusable.includes(r.id)) unfocusable.push(r.id);
      }
      test.info().annotations.push({ type: `${name} controls without focus ring`, description: unfocusable.join(", ") || "none" });
      expect(unfocusable, "controls without a visible focus indicator").toEqual([]);

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      expect(await focusedId(page)).toBe(button.slice(1));
      expect(page.metagentErrors).toEqual([]);
    });
  }

  // axiom.trade set pointer-events: none on the host mid-use: clicks fell through to the page for good
  test("the page can't make MetAgent click-through by restyling its host", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+F");
    await expect(inShadow(page, "#metagent-modal-overlay [role='dialog']")).toBeVisible();
    await page.evaluate(() => {
      const host = document.querySelector("metagent-host");
      host.style.pointerEvents = "none";
      host.setAttribute("inert", "");
    });
    await expect.poll(() => page.evaluate(() => {
      const host = document.querySelector("metagent-host");
      return [getComputedStyle(host).pointerEvents, host.hasAttribute("inert")];
    })).toEqual(["auto", false]);
    // Still clickable: the click lands in the window, not on the page behind it
    await inShadow(page, "#metagent-facc-head-guards").click();
    const quotes = inShadow(page, "#metagent-chk-quotes");
    const before = await quotes.isChecked();
    await inShadow(page, "#metagent-card-quotes").click();
    await expect(quotes).toBeChecked({ checked: !before });
  });

  test("filter: an accordion of 8 sections, one open at a time, headers show the draft values", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+F");
    const heads = inShadow(page, "#metagent-modal-overlay .metagent-facc-head");
    await expect(heads).toHaveCount(8);
    // All closed on open; panels hidden
    for (let i = 0; i < 8; i++) await expect(heads.nth(i)).toHaveAttribute("aria-expanded", "false");
    await expect(inShadow(page, "#metagent-chips-binstep")).toBeHidden();
    // The window keeps one size whatever section is open (FL2)
    const cardHeight = () => inShadow(page, "#metagent-modal-card").evaluate((e) => e.offsetHeight) // layout size: the open animation scales the card;
    const closedHeight = await cardHeight();
    // One open at a time; the open header closes again
    const bin = inShadow(page, "#metagent-facc-head-binStep");
    const fee = inShadow(page, "#metagent-facc-head-baseFee");
    await bin.click();
    await expect(bin).toHaveAttribute("aria-expanded", "true");
    await inShadow(page, '[data-binstep="100"]').click();
    await inShadow(page, '[data-binstep="80"]').click();
    await expect(inShadow(page, "#metagent-binstep-active-txt")).toHaveText("80, 100");
    await fee.click();
    await expect(bin).toHaveAttribute("aria-expanded", "false");
    expect(await cardHeight()).toBe(closedHeight);
    // The list keeps the closed list's height: the open section scrolls into view inside it (FL3)
    const list = inShadow(page, ".metagent-facc-list");
    await expect.poll(() => list.evaluate((e) => {
      const l = e.getBoundingClientRect();
      const p = e.querySelector("#metagent-facc-panel-baseFee").getBoundingClientRect();
      return p.bottom <= l.bottom + 1 && e.scrollHeight > e.clientHeight;
    })).toBe(true);
    await expect(fee).toHaveAttribute("aria-expanded", "true");
    await fee.press("Enter");
    await expect(fee).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => list.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    // Live values for volume and guards
    await inShadow(page, "#metagent-facc-head-minVol").click();
    await inShadow(page, "#metagent-input-minvol").fill("25000");
    await expect(inShadow(page, "#metagent-vol-active-txt")).toHaveText("$25,000+");
    await expect(inShadow(page, "#metagent-guards-txt")).toHaveText(/of 3 on$/);
    // Reset puts the headers back; closing and reopening starts closed again
    await inShadow(page, "#metagent-btn-freset").click();
    await expect(inShadow(page, "#metagent-binstep-active-txt")).toHaveText("All");
    await expect(inShadow(page, "#metagent-vol-active-txt")).toHaveText("Any");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Alt+F");
    await expect(inShadow(page, "#metagent-facc-head-minVol")).toHaveAttribute("aria-expanded", "false");
  });

  test("filter: the quote checkbox updates the match badge, and its label names the kinds", async ({ context, page }) => {
    const MIXED = token({ seed: "mixed-quotes", symbol: "MIX", pools: [
      { type: "DLMM", quote: "SOL" },
      { type: "DLMM", quote: address("odd-quote"), quoteSymbol: "ODD" },
    ] });
    await mockApis(context, [MIXED]);
    await page.goto(`https://dexscreener.com/solana/${MIXED.mint}`);
    await waitForWidget(page);
    await inShadow(page, "#metagent-btn-filter").click();
    await inShadow(page, "#metagent-facc-head-guards").click();
    await expect(inShadow(page, "#metagent-card-quotes")).toContainText("SOL, USD stablecoins, EURC or staked SOL");
    const badge = inShadow(page, "#metagent-ratio-match-badge");
    await expect(badge).toHaveText("All 1 pools match"); // the ODD-quoted pool is hidden by default
    // Keyboard accessibility: the checkbox is focusable and toggles via Space
    const quotesChk = inShadow(page, "#metagent-chk-quotes");
    await quotesChk.focus();
    await expect(quotesChk).toBeFocused();
    await page.keyboard.press("Space");
    await expect(badge).toHaveText("All 2 pools match");
    await page.keyboard.press("Space");
    await expect(badge).toHaveText("All 1 pools match");
    await inShadow(page, "#metagent-card-quotes").click();
    await expect(badge).toHaveText("All 2 pools match");
  });

  test("accessibility: axe on the widget and the filter window (serious + critical)", async ({ context, page }) => {
    await open(page, context);
    const scan = async (label) => {
      const result = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
      const bad = result.violations.filter((v) => ["serious", "critical"].includes(v.impact));
      const summary = bad.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help}`);
      test.info().annotations.push({ type: `axe ${label}`, description: summary.join(" | ") || "clean" });
      return bad;
    };
    const results = { widget: await scan("widget") };
    for (const [key, sel] of [["Alt+F", "filter"]]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(400);
      results[sel] = await scan(sel);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    }
    const total = Object.values(results).reduce((n, r) => n + r.length, 0);
    expect.soft(total, "serious/critical axe violations (see annotations)").toBe(0);
  });
});

// Layout at phone width: widget and windows fit, no horizontal page scroll. Screenshots for review.
test.describe("layout @mobile", () => {
  test("widget and the filter window fit a 375px viewport @mobile", async ({ context, page }, testInfo) => {
    await open(page, context);
    const fits = async (label, sel) => {
      const box = await inShadow(page, sel).first().boundingBox();
      const vw = page.viewportSize().width;
      const scrollX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      testInfo.annotations.push({ type: `${label} box`, description: JSON.stringify(box) });
      expect.soft(box.x, `${label} starts off-screen`).toBeGreaterThanOrEqual(0);
      expect.soft(box.x + box.width, `${label} overflows the viewport`).toBeLessThanOrEqual(vw + 0.5);
      expect.soft(scrollX, "horizontal page scroll").toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`${label}-375.png`) });
    };
    await fits("widget", "#metagent-widget");
    for (const [key, label, sel] of [
      ["Alt+F", "filter", "#metagent-modal-overlay [role='dialog']"],
    ]) {
      await page.keyboard.press(key);
      await expect(inShadow(page, sel)).toBeVisible();
      await page.waitForTimeout(400);
      await fits(label, sel);
      await page.keyboard.press("Escape");
    }
  });
});

const PRESET_BASELINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "preset-styles.baseline.json");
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

// Computed-style parity of the main window (CONTRIBUTING.md). Computed styles are OS-independent
// (no cross-platform font rasterization flake in CI). For an intentional visual change, regenerate with:
//   UPDATE_PRESET_BASELINE=1 npx playwright test tests/e2e/windows.spec.js -g "computed styles"
test("computed styles and logo match the baseline", async ({ context, page }, testInfo) => {
  await open(page, context);
  const themes = ["default"];
  const snapshot = {};

  for (const theme of themes) {
    await page.waitForFunction((expectedTheme) => {
      const root = document.querySelector("metagent-host")?.shadowRoot;
      const widget = root?.getElementById("metagent-widget");
      const logo = root?.querySelector(".metagent-logo");
      if (!widget || !logo) return false;
      const srcOk = logo.getAttribute("src")?.endsWith(`/assets/icons/logos/${expectedTheme}.png`);
      const loaded = logo.complete && logo.naturalWidth > 0;
      const hasInlineVars = [...widget.style].some((p) => p.startsWith("--metagent-"));
      const varsReady = !hasInlineVars;
      const settled = widget.getAnimations({ subtree: true }).every((a) => a.playState !== "running");
      return Boolean(srcOk && loaded && varsReady && settled);
    }, theme, { timeout: 10000 });
    // Let any chained transitions settle for one extra paint before reading computed values
    await page.waitForTimeout(200);
    await page.waitForFunction(() => {
      const widget = document.querySelector("metagent-host")?.shadowRoot?.getElementById("metagent-widget");
      return Boolean(widget && widget.getAnimations({ subtree: true }).every((a) => a.playState !== "running"));
    }, null, { timeout: 5000 });

    const data = await page.evaluate(({ selectors, props }) => {
      const root = document.querySelector("metagent-host").shadowRoot;
      const widget = root.getElementById("metagent-widget");
      const logo = root.querySelector(".metagent-logo");
      const inlineVars = [...widget.style].filter((p) => p.startsWith("--metagent-"));
      const styles = {};
      for (const sel of selectors) {
        const el = root.querySelector(sel);
        if (!el) { styles[sel] = null; continue; }
        const cs = getComputedStyle(el);
        const entry = {};
        for (const p of props) entry[p] = cs[p];
        styles[sel] = entry;
      }
      return {
        inlineVarCount: inlineVars.length,
        logoLoaded: Boolean(logo?.complete && logo.naturalWidth > 0),
        logoPath: logo?.getAttribute("src")?.match(/assets\/icons\/logos\/[^/]+$/)?.[0] || null,
        styles,
      };
    }, { selectors: PRESET_SELECTORS, props: PRESET_PROPS });

    expect(data.logoLoaded, `${theme} logo loaded`).toBe(true);
    expect(data.logoPath, `${theme} logo filename`).toBe(`assets/icons/logos/${theme}.png`);
    expect(data.inlineVarCount, `${theme} inline var count`).toBe(0);
    for (const sel of PRESET_SELECTORS) {
      expect(data.styles[sel], `${theme}: missing element ${sel}`).not.toBeNull();
    }
    snapshot[theme] = data.styles;
    await page.screenshot({ path: testInfo.outputPath(`widget-${theme}-1280.png`) });
  }

  if (process.env.UPDATE_PRESET_BASELINE === "1") {
    fs.writeFileSync(PRESET_BASELINE, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  } else {
    const expected = JSON.parse(fs.readFileSync(PRESET_BASELINE, "utf8"));
    expect(snapshot).toEqual(expected);
  }
  expect(page.metagentErrors).toEqual([]);
});
