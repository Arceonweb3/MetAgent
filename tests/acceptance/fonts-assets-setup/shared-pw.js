import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { REPO } from "./common.js";
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const fx = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);
export const T = fx.token({ seed: "fonts-bench", symbol: "FNT", pools: [{ type: "DLMM", quote: "SOL", binStep: 80 }, { type: "DAMM v2", quote: "USDC" }] });
export const TABS = ["stats", "portfolio", "alerts", "settings", "account"];

// Computed font-family of every element in a root (document or shadow root), grouped
export function collectFonts(page, inShadow) {
  return page.evaluate((inShadow) => {
    const root = inShadow ? document.querySelector("metagent-host")?.shadowRoot : document;
    const out = { ids: {}, values: [] };
    if (!root) return out;
    const vals = new Set();
    for (const el of root.querySelectorAll("*")) {
      if (["STYLE", "SCRIPT", "LINK", "META", "TITLE", "HEAD"].includes(el.tagName)) continue;
      const ff = getComputedStyle(el).fontFamily;
      vals.add(ff);
      if (el.id) out.ids[el.id] = ff;
    }
    out.values = [...vals].sort();
    return out;
  }, inShadow);
}

export async function captureAll(context, page, extensionId) {
  await fx.mockApis(context, [T]);
  await page.goto(`https://dexscreener.com/solana/${T.mint}`);
  await fx.waitForWidget(page);
  await page.waitForTimeout(2000);
  const widget = await collectFonts(page, true);
  const popup = {};
  const pop = await fx.openPopup(context, extensionId, {});
  for (const tab of TABS) {
    const t = pop.locator(`#metagent-popup-tab-${tab}`);
    if (!(await t.count())) continue;
    await t.click();
    await pop.waitForTimeout(800);
    popup[tab] = await collectFonts(pop, false);
  }
  return { widget, popup, pop };
}
export const BASELINE_FILE = path.join(HERE, "baseline-fonts.json");
export const readBaseline = () => JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8"));
