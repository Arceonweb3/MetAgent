// @ts-check
// Hidden benchmark assets-folder-move (browser part): theme logos (popup + in-page widget) for every
// preset resolve to assets/icons/logos/<preset>.png and load; portfolio mascot art resolves under
// assets/icons/mascot/ and loads; toolbar icons load; logos still load after an extension reload.
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const fx = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);
const { test, expect, token, mockApis, inShadow, waitForWidget, storageSet, openPopup } = fx;
const PRESETS = ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"];
const T = token({ seed: "afm-bench", symbol: "AFM", pools: [{ type: "DLMM", quote: "SOL", binStep: 80 }] });
const logoRe = (p) => new RegExp(`^chrome-extension://[^/]+/assets/icons/logos/${p}\\.png$`);

/** src + whether the image actually decoded, for every MetAgent logo img in a root */
const logoState = (page, inShadow) => page.evaluate(async (inShadow) => {
  const root = inShadow ? document.querySelector("metagent-host")?.shadowRoot : document;
  const imgs = [...(root?.querySelectorAll("img.metagent-logo") || [])];
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
  return imgs.map((i) => ({ src: i.src, w: i.naturalWidth }));
}, inShadow);

async function expectLogos(page, inShadow, preset, where) {
  await expect.poll(async () => {
    const s = await logoState(page, inShadow);
    return s.length > 0 && s.every((x) => logoRe(preset).test(x.src) && x.w > 0);
  }, { timeout: 5000, message: `${where} ${preset}: logo src/load ${JSON.stringify(await logoState(page, inShadow))}` }).toBe(true);
}

test.describe("assets-folder-move runtime", () => {
  // The popup always shows the default colours (task 4b), so its logo is the default one whatever is stored
  test("popup logo is assets/icons/logos/default.png under every stored preset and loads", async ({ context, extensionId, serviceWorker }) => {
    for (const p of PRESETS) {
      await storageSet(serviceWorker, { metagent_theme: p });
      const pop = await openPopup(context, extensionId, {});
      await expectLogos(pop, false, "default", `popup (stored ${p})`);
      expect(pop.metagentErrors, `popup errors (${p})`).toEqual([]);
      await pop.close();
    }
  });

  test("in-page widget logo follows every preset at the new path and loads", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await storageSet(serviceWorker, { metagent_theme: "default" });
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    for (const p of PRESETS) {
      await storageSet(serviceWorker, { metagent_theme: p });
      await expectLogos(page, true, p, "widget");
    }
    expect(page.metagentErrors).toEqual([]);
  });

  test("portfolio mascot art resolves under assets/icons/mascot/ and loads", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, {});
    for (const [mood, file] of [["up", "metagent-leap-bg-with-grid.webp"], ["down", "metagent-fall-bg-with-grid.webp"]]) {
      const r = await pop.evaluate(async (mood) => {
        let el = document.getElementById("metagent-popup-panel-portfolio");
        if (!el) return { missing: true };
        el.dataset.mood = mood;
        const bg = getComputedStyle(el).backgroundImage;
        const url = (bg.match(/url\("?([^")]+)"?\)/) || [])[1] || "";
        const w = await new Promise((res) => { const i = new Image(); i.onload = () => res(i.naturalWidth); i.onerror = () => res(0); i.src = url; });
        return { url, w };
      }, mood);
      expect(r.missing, "portfolio panel missing").toBeFalsy();
      expect(r.url, `mood ${mood} background`).toMatch(new RegExp(`^chrome-extension://[^/]+/assets/icons/mascot/${file.replace(".", "\\.")}$`));
      expect(r.w, `mood ${mood} art loads`).toBeGreaterThan(0);
    }
    expect(pop.metagentErrors).toEqual([]);
  });

  test("toolbar icons at manifest paths load", async ({ context, extensionId }) => {
    const pop = await openPopup(context, extensionId, {});
    const res = await pop.evaluate(async () => {
      const m = chrome.runtime.getManifest();
      const paths = [...Object.values(m.icons || {}), ...Object.values(m.action?.default_icon || {})];
      return Promise.all(paths.map((p) => new Promise((res) => { const i = new Image(); i.onload = () => res([p, i.naturalWidth]); i.onerror = () => res([p, 0]); i.src = chrome.runtime.getURL(String(p)); })));
    });
    expect(res.length).toBe(6);
    for (const [p, w] of res) { expect(p).toMatch(/^assets\/icons\/icon(16|48|128)\.png$/); expect(w, `${p} loads`).toBeGreaterThan(0); }
  });

  test("after a mid-session extension reload, popup and widget logos still load", async ({ context, page, serviceWorker }) => {
    await mockApis(context, [T]);
    await storageSet(serviceWorker, { metagent_theme: "jungle" });
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await expectLogos(page, true, "jungle", "widget before reload");
    await page.reload();
    await waitForWidget(page);
    await expectLogos(page, true, "jungle", "widget after page reload");
    const id = serviceWorker.url().split("/")[2];
    await serviceWorker.evaluate(() => chrome.runtime.reload()).catch(() => {});
    let pop = null;
    for (let i = 0; i < 30 && !pop; i++) {
      await page.waitForTimeout(500);
      pop = await openPopup(context, id, {}).catch(() => null);
    }
    // Headless Chromium with --load-extension does not bring an unpacked extension back after
    // runtime.reload() (same on the pre-move build): then only the page-reload part above counts.
    if (!pop) {
      test.info().annotations.push({ type: "note", description: "runtime.reload unsupported in harness; page-reload only" });
      return;
    }
    await expectLogos(pop, false, "default", "popup after reload");
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await expectLogos(page, true, "jungle", "widget after reload");
  });
});
