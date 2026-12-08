// @ts-check
// Hidden black-box benchmark for fonts-assets-setup (browser part): the extension registers the six
// "MetAgent …" families lazily in the popup and on content-script pages, --metagent-font-ticker is
// available in both, text using it renders with Mona Sans / the right Noto font (also under a strict
// page CSP), and nothing visible or on the network changes for existing UI.
import { fx, T, TABS, captureAll, collectFonts, readBaseline } from "./shared-pw.js";
import { FACES, TICKER_PREFIX, splitFamilies, unquote, range } from "./common.js";

const { test, expect } = fx;
const FAMILIES = FACES.map((f) => f.family);

const PROBES = [
  { id: "bench-latin", text: "BTC Brötchen $ ¥ € ₿", want: /mona sans/i, label: "Mona Sans" },
  { id: "bench-zh", text: "空气币赵长娥", want: /noto sans sc/i, label: "Noto Sans SC" },
  { id: "bench-kana", text: "モモちゃん", want: /noto sans (sc|jp)/i, label: "Noto Sans SC (or JP)" },
  { id: "bench-ko", text: "부캉이", want: /noto sans kr/i, label: "Noto Sans KR" },
  { id: "bench-th", text: "น้องวัน", want: /noto sans thai/i, label: "Noto Sans Thai" },
];

/** MetAgent faces in a document's FontFaceSet, as seen from the page's main world. */
function ourFaces(page) {
  return page.evaluate(() => [...document.fonts]
    .filter((f) => /MetAgent/.test(f.family))
    .map((f) => ({ family: f.family.replace(/^["']|["']$/g, ""), status: f.status, weight: f.weight, stretch: f.stretch })));
}

function checkFaces(faces, where) {
  const fams = faces.map((f) => f.family).sort();
  expect(fams, `${where}: exactly the six families, once each`).toEqual([...FAMILIES].sort());
  for (const want of FACES) {
    const f = faces.find((x) => x.family === want.family);
    expect(range(f.weight), `${where}: ${want.family} weight (got ${f.weight})`).toEqual(want.weight);
    if (want.stretch) expect(range(f.stretch), `${where}: ${want.family} stretch (got ${f.stretch})`).toEqual(want.stretch);
  }
}

/** Adds the probes using var(--metagent-font-ticker) inside the shadow UI (#metagent-widget) or the popup body. */
function addProbes(page, inShadow) {
  return page.evaluate(([probes, inShadow]) => {
    const parent = inShadow
      ? document.querySelector("metagent-host").shadowRoot.getElementById("metagent-widget")
      : (document.querySelector(".metagent-root") || document.body);
    for (const p of probes) {
      const el = document.createElement("div");
      el.id = p.id;
      el.textContent = p.text;
      el.style.cssText = "font-family: var(--metagent-font-ticker); font-size: 24px; font-weight: 400; position: relative; white-space: nowrap;";
      parent.append(el);
    }
  }, [PROBES.map(({ id, text }) => ({ id, text })), inShadow]);
}

function findNode(node, id) {
  if (!node) return null;
  const a = node.attributes || [];
  for (let i = 0; i < a.length; i += 2) if (a[i] === "id" && a[i + 1] === id) return node;
  for (const c of [...(node.children || []), ...(node.shadowRoots || []), node.contentDocument].filter(Boolean)) {
    const r = findNode(c, id);
    if (r) return r;
  }
  return null;
}

/** Fonts Chrome actually used to draw each probe (CDP CSS.getPlatformFontsForNode), polled until settled. */
async function renderedFonts(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const read = async () => {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const out = {};
    for (const p of PROBES) {
      const node = findNode(root, p.id);
      if (!node) { out[p.id] = null; continue; }
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: node.nodeId });
      out[p.id] = fonts.filter((f) => f.glyphCount > 0);
    }
    return out;
  };
  const ok = (r) => PROBES.every((p) => r[p.id] && r[p.id].length && r[p.id].every((f) => f.isCustomFont && p.want.test(`${f.familyName} ${f.postScriptName || ""}`)));
  let last = await read();
  const end = Date.now() + 15000;
  while (!ok(last) && Date.now() < end) {
    await page.waitForTimeout(300);
    last = await read();
  }
  await cdp.detach();
  return last;
}

function expectRendered(result, where) {
  for (const p of PROBES) {
    const fonts = result[p.id];
    const desc = fonts ? fonts.map((f) => `${f.familyName}${f.isCustomFont ? " (web font)" : " (system)"} ×${f.glyphCount}`).join(", ") : "probe not found";
    expect(fonts && fonts.length > 0 && fonts.every((f) => f.isCustomFont && p.want.test(`${f.familyName} ${f.postScriptName || ""}`)),
      `${where}: "${p.text}" with var(--metagent-font-ticker) should render with bundled ${p.label}; rendered with: ${desc}`).toBe(true);
  }
}

function tickerValue(page, inShadow) {
  return page.evaluate((inShadow) => {
    const parent = inShadow
      ? document.querySelector("metagent-host").shadowRoot.getElementById("metagent-widget")
      : (document.querySelector(".metagent-root") || document.body);
    const probe = document.createElement("span");
    parent.append(probe);
    const v = getComputedStyle(probe).getPropertyValue("--metagent-font-ticker");
    probe.remove();
    return v;
  }, inShadow);
}

function expectTicker(value, where) {
  const fams = splitFamilies(value);
  expect(fams.slice(0, TICKER_PREFIX.length), `${where}: --metagent-font-ticker (got "${value}")`).toEqual(TICKER_PREFIX);
  expect(fams.slice(TICKER_PREFIX.length).some((x) => /emoji/i.test(x)), `${where}: emoji fonts after sans-serif (got "${value}")`).toBe(true);
}

function watchFontRequests(context) {
  const seen = [];
  context.on("request", (r) => { if (r.url().includes("assets/fonts/")) seen.push(r.url()); });
  return seen;
}

const resourceFontEntries = (page) => page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.includes("assets/fonts/")));

test.describe("fonts-assets-setup", () => {
  test("content-script UI: six lazy faces, ticker variable in the shadow UI, no font requests on load", async ({ context, page }) => {
    const requests = watchFontRequests(context);
    await fx.mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await fx.waitForWidget(page);
    await page.waitForTimeout(2000);
    const faces = await ourFaces(page);
    checkFaces(faces, "host page");
    expect(faces.filter((f) => f.status !== "unloaded").map((f) => `${f.family}: ${f.status}`), "faces stay unloaded on normal UI load").toEqual([]);
    expectTicker(await tickerValue(page, true), "shadow UI");
    // SPA navigation inside the page does not add duplicates
    await page.evaluate(() => window.go(`/solana/other`));
    await page.waitForTimeout(1000);
    checkFaces(await ourFaces(page), "host page after SPA navigation");
    expect(requests, "no request to assets/fonts/ on normal UI load").toEqual([]);
    expect(await resourceFontEntries(page), "no font resource entries on normal UI load").toEqual([]);
    expect(page.metagentErrors).toEqual([]);
  });

  test("content-script UI: ticker text renders with bundled Mona Sans and the matching Noto font", async ({ context, page }) => {
    await fx.mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await fx.waitForWidget(page);
    await addProbes(page, true);
    expectRendered(await renderedFonts(page), "shadow UI");
    expect(page.metagentErrors).toEqual([]);
  });

  test("content-script UI on a page with CSP font-src 'self': fonts still render", async ({ context, page }) => {
    await fx.mockApis(context, [T]);
    await context.route(/^https:\/\/dexscreener\.com\/csp\//, (route) => route.fulfill({
      status: 200,
      headers: { "content-type": "text/html", "content-security-policy": "font-src 'self'" },
      body: `<!doctype html><html><head><meta charset="utf-8"><title>csp</title></head><body><h1>strict</h1></body></html>`,
    }));
    await page.goto(`https://dexscreener.com/csp/solana/${T.mint}`);
    // Sanity: the page's CSP really blocks foreign fonts for the page itself
    const blocked = await page.evaluate(async () => {
      try { const f = new FontFace("BenchForeign", "url(https://example.org/x.woff2)"); await f.load(); return false; } catch { return true; }
    });
    expect(blocked, "page CSP blocks a foreign font for the page").toBe(true);
    await fx.waitForWidget(page);
    await addProbes(page, true);
    expectRendered(await renderedFonts(page), "shadow UI under CSP font-src 'self'");
  });

  test("popup: six lazy faces, ticker variable, no font requests while browsing its tabs", async ({ context, extensionId }) => {
    const requests = watchFontRequests(context);
    const pop = await fx.openPopup(context, extensionId, {});
    await pop.waitForTimeout(500);
    for (const tab of TABS) {
      const t = pop.locator(`#metagent-popup-tab-${tab}`);
      if (await t.count()) { await t.click(); await pop.waitForTimeout(400); }
    }
    const faces = await ourFaces(pop);
    checkFaces(faces, "popup");
    expect(faces.filter((f) => f.status !== "unloaded").map((f) => `${f.family}: ${f.status}`), "faces stay unloaded").toEqual([]);
    expectTicker(await tickerValue(pop, false), "popup");
    expect(requests, "no request to assets/fonts/").toEqual([]);
    expect(await resourceFontEntries(pop), "no font resource entries").toEqual([]);
    expect(pop.metagentErrors).toEqual([]);
  });

  test("popup: ticker text renders with bundled Mona Sans and the matching Noto font", async ({ context, extensionId }) => {
    const pop = await fx.openPopup(context, extensionId, {});
    await addProbes(pop, false);
    expectRendered(await renderedFonts(pop), "popup");
  });

  test("existing UI keeps its computed fonts (widget and every popup tab)", async ({ context, page, extensionId }) => {
    const base = readBaseline();
    const now = await captureAll(context, page, extensionId);
    const cmp = (b, n, where) => {
      const changed = Object.keys(b.ids).filter((id) => id in n.ids && n.ids[id] !== b.ids[id])
        .map((id) => `#${id}: "${b.ids[id]}" → "${n.ids[id]}"`);
      expect(changed, `${where}: elements whose font-family changed`).toEqual([]);
      const added = n.values.filter((v) => !b.values.includes(v));
      expect(added, `${where}: font-family values not used before the change`).toEqual([]);
    };
    cmp(base.widget, now.widget, "widget");
    for (const tab of Object.keys(base.popup)) if (now.popup[tab]) cmp(base.popup[tab], now.popup[tab], `popup ${tab}`);
    // Nothing used the new families, so nothing was fetched
    expect((await ourFaces(now.pop)).filter((f) => f.status !== "unloaded").map((f) => f.family)).toEqual([]);
  });
});

void unquote; void collectFonts;
