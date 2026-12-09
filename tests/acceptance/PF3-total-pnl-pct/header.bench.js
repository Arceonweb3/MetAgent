// @ts-check
// Hidden black-box benchmark PF3: Portfolio header total PnL % (#metagent-portfolio-pnl) in one-wallet,
// "All wallets" and single-wallet views. METAGENT_FETCH_WALLET_LP is answered by wrapping
// runtime.sendMessage in the popup page (same stub style as PF1/PF2).
// Updated for PF5-unified-wallets: "All wallets" sums every saved wallet, old "tracker" ones included.
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
const { test, expect, address } = await imp("tests/e2e/fixtures.js");
const { meteoraPoolUrl } = await imp("src/shared/pools.js");

const TYPE = "METAGENT_FETCH_WALLET_LP";
const KEY_WALLETS = "metagent_portfolio_wallets";
const KEY_SELECTED = "metagent_portfolio_selected";
const NOW = Math.floor(Date.now() / 1000);
const W = (seed) => address(`pf3-wallet:${seed}`);

let posN = 0;
function pos({ name = "POP / SOL", valueUsd = 100, pnlUsd = 5, pnlPct = 5, depositUsd = 100, withdrawUsd = 0 } = {}) {
  const id = ++posN;
  const pool = address(`pf3-pool:${name}:${id}`);
  const createdAt = NOW - 3 * 3600;
  return {
    address: address(`pf3-pos:${name}:${id}`), pool, type: "DLMM", name, status: "open",
    base: { mint: address(`pf3-mint:${name}`), symbol: name.split(" / ")[0] },
    inRange: true, createdAt, closedAt: null, holdSec: NOW - createdAt,
    depositUsd, depositSol: depositUsd == null ? null : depositUsd / 150, withdrawUsd, withdrawSol: withdrawUsd == null ? null : withdrawUsd / 150,
    feesUsd: 1, feesSol: 1 / 150, valueUsd, valueSol: valueUsd == null ? null : valueUsd / 150,
    pnlUsd, pnlPct, pnlSol: pnlUsd == null ? null : pnlUsd / 150, pnlSolPct: pnlPct,
    minPrice: 1, maxPrice: 1.2, lowerBinId: -10, upperBinId: 10, activePrice: 1.1, binStep: 80, baseFeePct: 0.8,
    meteoraUrl: meteoraPoolUrl("DLMM", pool),
  };
}

function benchInit({ type, data }) {
  const B = { data, installed: false };
  // @ts-ignore
  globalThis.__bench = B;
  const answer = (msg) => {
    const list = B.data[msg.wallet] || [];
    const page = Number(msg.page) || 1;
    const positions = page === 1 ? list : [];
    return { success: true, page, positions, settled: true, hasMore: false, lastPage: page, pagesKnown: page, failed: [], scanCapped: false, waitMs: 0 };
  };
  const wrap = (api) => {
    const rt = api?.runtime;
    if (!rt || typeof rt.sendMessage !== "function" || rt.sendMessage.__benchFake) return;
    const orig = rt.sendMessage.bind(rt);
    const fake = function (...args) {
      const msg = args.find((a) => a && typeof a === "object" && typeof a.type === "string");
      if (msg && msg.type === type) {
        const reply = answer(msg);
        const p = new Promise((res) => setTimeout(() => res(JSON.parse(JSON.stringify(reply))), 20));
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

const localSet = (sw, v) => sw.evaluate((x) => chrome.storage.local.set(x), v);
async function seed(sw, wallets, selected) {
  await localSet(sw, {
    [KEY_WALLETS]: wallets.map(([a, name, group]) => ({ address: a, name, group })),
    [KEY_SELECTED]: selected,
  });
}
async function open(context, extensionId, data) {
  const pop = await context.newPage();
  const errors = [];
  pop.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await pop.setViewportSize({ width: 420, height: 600 });
  await pop.addInitScript(benchInit, { type: TYPE, data });
  await pop.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(pop.locator("#metagent-popup-tab-stats")).toBeVisible({ timeout: 15000 });
  expect(await pop.evaluate(() => /** @type {any} */ (globalThis).__bench?.installed), "bench stub installed").toBe(true);
  // @ts-ignore
  pop.benchErrors = errors;
  return pop;
}
const panel = (pop) => pop.locator("#metagent-popup-panel-portfolio");
const cards = (pop) => panel(pop).locator("article.metagent-portfolio-card:visible");
const pnl = (pop) => pop.locator("#metagent-portfolio-pnl");
const pctEl = (pop) => pop.locator("#metagent-portfolio-pnl");
/** the header text must contain exactly this percentage (signedPct format); minus may be - or − */
const pctRe = (s) => new RegExp(`${s.replace(/[.+]/g, "\\$&").replace(/^-/, "[-−–]")}`); // sign directly before the digits, so no longer number can hide in it

test.describe("PF3 header total PnL %", () => {
  test("one own wallet: brief example 1 → +4.67%", async ({ context, extensionId, serviceWorker }) => {
    const a = W("one");
    await seed(serviceWorker, [[a, "Main", "mine"]], a);
    const pop = await open(context, extensionId, {
      [a]: [
        pos({ name: "AAA / SOL", pnlPct: 8.25, depositUsd: 400, valueUsd: 420, pnlUsd: 33 }),
        pos({ name: "BBB / SOL", pnlPct: -1.5, depositUsd: 200, valueUsd: 197, pnlUsd: -3 }),
        pos({ name: "CCC / SOL", pnlPct: 3, depositUsd: null, valueUsd: 120, pnlUsd: 3.6 }),
      ],
    });
    await expect(cards(pop)).toHaveCount(3, { timeout: 15000 });
    await expect(pctEl(pop)).toHaveText(pctRe("+4.67%"));
    await expect(pnl(pop)).toHaveText(/\$\s*33\.60/);
    expect(/** @type {any} */ (pop).benchErrors).toEqual([]);
  });

  test("mostly withdrawn wallet: pct is Meteora's −20, not deposit-minus-withdraw based", async ({ context, extensionId, serviceWorker }) => {
    const a = W("withdrawn");
    await seed(serviceWorker, [[a, "Main", "mine"]], a);
    const pop = await open(context, extensionId, {
      [a]: [pos({ name: "WDR / SOL", pnlPct: -20, depositUsd: 100, withdrawUsd: 150, valueUsd: 30, pnlUsd: -20 })],
    });
    await expect(cards(pop)).toHaveCount(1, { timeout: 15000 });
    await expect(pctEl(pop)).toHaveText(pctRe("-20.0%"));
    await expect(pctEl(pop)).not.toHaveText(/253|200/);
  });

  test("All wallets: weighted over every wallet, an old tracker entry included; ≥100 uses 0 decimals", async ({ context, extensionId, serviceWorker }) => {
    const a = W("all-a"), b = W("all-b"), t = W("all-t");
    await seed(serviceWorker, [[a, "Alice", "mine"], [b, "Bob", "mine"], [t, "Whale", "tracker"]], "all");
    const data = {
      // (250×1000 + 50×1000 + 150×2000) / 4000 = 150
      [a]: [pos({ name: "ALI / SOL", pnlPct: 250, depositUsd: 1000, valueUsd: 3500, pnlUsd: 2500 })],
      [b]: [pos({ name: "BOB / SOL", pnlPct: 50, depositUsd: null, valueUsd: 1000, pnlUsd: 300 })],
      [t]: [pos({ name: "WHL / SOL", pnlPct: 150, depositUsd: 2000, valueUsd: 5000, pnlUsd: 3000 })],
    };
    const pop = await open(context, extensionId, data);
    await expect(cards(pop)).toHaveCount(3, { timeout: 15000 });
    await expect(pctEl(pop)).toHaveText(pctRe("+150%"));
  });

  test("one wallet (saved as an old tracker entry): weighted pct, 1 decimal between 10 and 100", async ({ context, extensionId, serviceWorker }) => {
    const a = W("trk-own"), t = W("trk-t");
    await seed(serviceWorker, [[a, "Mine", "mine"], [t, "Whale", "tracker"]], t);
    const data = {
      [a]: [pos({ name: "OWN / SOL", pnlPct: 1, depositUsd: 10, valueUsd: 10, pnlUsd: 0.1 })],
      // (−30×600 + 0×200 [value fallback]) / 800 = −22.5; third has no pct → skipped
      [t]: [
        pos({ name: "WH1 / SOL", pnlPct: -30, depositUsd: 600, withdrawUsd: 590, valueUsd: 20, pnlUsd: -180 }),
        pos({ name: "WH2 / SOL", pnlPct: 0, depositUsd: 0, valueUsd: 200, pnlUsd: 0 }),
        pos({ name: "WH4 / SOL", pnlPct: null, depositUsd: 5000, valueUsd: 5000, pnlUsd: 0 }),
      ],
    };
    const pop = await open(context, extensionId, data);
    await expect(cards(pop)).toHaveCount(3, { timeout: 15000 });
    await expect(pctEl(pop)).toHaveText(pctRe("-22.5%"));
  });

  test("no qualifying position → header shows — instead of a percentage", async ({ context, extensionId, serviceWorker }) => {
    const a = W("none");
    await seed(serviceWorker, [[a, "Main", "mine"]], a);
    const pop = await open(context, extensionId, {
      [a]: [
        pos({ name: "NUL / SOL", pnlPct: null, depositUsd: 100, valueUsd: 100, pnlUsd: 4 }),
        pos({ name: "NAN / SOL", pnlPct: null, depositUsd: 0, valueUsd: 50, pnlUsd: 1 }),
      ],
    });
    await expect(cards(pop)).toHaveCount(2, { timeout: 15000 });
    await expect(pctEl(pop)).toContainText("—");
    await expect(pctEl(pop)).not.toHaveText(/\d\s*%/);
  });
});
