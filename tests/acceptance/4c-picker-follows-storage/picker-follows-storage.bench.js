// @ts-check
// Hidden black-box benchmark for task 4c-picker-follows-storage: with Settings → General open, the
// colour picker follows `metagent_theme` changes made elsewhere (another popup, storage directly),
// without moving keyboard focus, and its own selections are not undone by their storage echo.
// Interfaces used (from the brief): metagent_theme in storage, #metagent-popup-row-general,
// #metagent-sw-theme-<id> radios (aria-checked, roving tabindex), two popups at once.
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const fx = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);
const { test, expect, token, mockApis, inShadow, waitForWidget, storageGet, storageSet, openPopup } = fx;

const PRESETS = ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"];
const FOLLOW_MS = 750; // "within ~0.5 s", with a little slack for the test harness

const radio = (pop, id) => pop.locator(`#metagent-sw-theme-${id}`);

async function general(context, extensionId) {
  const pop = await openPopup(context, extensionId, { tab: "settings", section: "general" });
  await expect(radio(pop, "default")).toBeVisible();
  return pop;
}

/** State of the picker: which radios are checked, and the tabindex of each. */
function pickerState(pop) {
  return pop.evaluate((ids) => ids.map((id) => {
    const el = document.getElementById(`metagent-sw-theme-${id}`);
    return el ? { id, checked: el.getAttribute("aria-checked"), tabindex: el.getAttribute("tabindex") } : { id, missing: true };
  }), PRESETS);
}

function expectedState(id) {
  return PRESETS.map((p) => ({ id: p, checked: String(p === id), tabindex: p === id ? "0" : "-1" }));
}

/** Checked radio becomes `id` within the follow window, then the whole picker is consistent. */
async function expectShows(pop, id, timeout = FOLLOW_MS, label = "") {
  await expect(radio(pop, id), `${label} ${id} checked`).toHaveAttribute("aria-checked", "true", { timeout });
  await expect.poll(() => pickerState(pop), { timeout: 1500, message: `${label} exactly one checked (${id}), roving tabindex` })
    .toEqual(expectedState(id));
}

const activeId = (pop) => pop.evaluate(() => document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName);

test.describe("4c: picker follows outside changes", () => {
  test("a change made in another popup shows at once in the open picker", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const a = await general(context, extensionId);
    const b = await general(context, extensionId);
    await expectShows(b, "default", 2000);
    for (const id of ["candy", "midnight", "amethyst", "default", "jungle"]) {
      await radio(a, id).click();
      await expectShows(a, id, FOLLOW_MS, "A (clicked)");
      await expectShows(b, id, FOLLOW_MS, "B (watching)");
    }
    expect((await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("jungle");
    expect(a.metagentErrors).toEqual([]);
    expect(b.metagentErrors).toEqual([]);
  });

  test("a direct storage write shows at once, for every preset; unknown id shows Default", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const pop = await general(context, extensionId);
    for (const id of [...PRESETS.slice(1), "default", "crimson"]) {
      await storageSet(serviceWorker, { metagent_theme: id });
      await expectShows(pop, id, FOLLOW_MS, "storage write");
    }
    await storageSet(serviceWorker, { metagent_theme: "no-such-preset" });
    await expectShows(pop, "default", FOLLOW_MS, "unknown id");
    await storageSet(serviceWorker, { metagent_theme: "blaze" });
    await expectShows(pop, "blaze", FOLLOW_MS, "after unknown id");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("an outside change does not move keyboard focus", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const pop = await general(context, extensionId);

    // Focus on the checked radio (Tab-style), then the preset changes elsewhere
    await radio(pop, "default").focus();
    expect(await activeId(pop)).toBe("metagent-sw-theme-default");
    await storageSet(serviceWorker, { metagent_theme: "candy" });
    await expectShows(pop, "candy", FOLLOW_MS, "focus on old checked");
    await pop.waitForTimeout(300);
    expect(await activeId(pop), "focus stays on the radio the user was on").toBe("metagent-sw-theme-default");

    // Focus on a different (unchecked) radio
    await radio(pop, "jungle").focus();
    await storageSet(serviceWorker, { metagent_theme: "midnight" });
    await expectShows(pop, "midnight", FOLLOW_MS, "focus on other radio");
    await pop.waitForTimeout(300);
    expect(await activeId(pop), "focus stays on jungle").toBe("metagent-sw-theme-jungle");

    // Focus on the radio that becomes checked: stays there too
    await radio(pop, "blaze").focus();
    await storageSet(serviceWorker, { metagent_theme: "blaze" });
    await expectShows(pop, "blaze", FOLLOW_MS, "focus on new checked");
    await pop.waitForTimeout(300);
    expect(await activeId(pop)).toBe("metagent-sw-theme-blaze");

    // Focus on another control outside the picker (the first focusable that is not a theme radio)
    const otherId = await pop.evaluate(() => {
      const panel = document.getElementById("metagent-sw-panel-general") || document.body;
      const el = [...panel.querySelectorAll("button, input, select, [tabindex]")]
        .find((e) => !e.closest(".metagent-sw-theme-grid") && /** @type {HTMLElement} */ (e).offsetParent !== null);
      if (!el) return null;
      if (!el.id) el.id = "bench-4c-other-control";
      /** @type {HTMLElement} */ (el).focus();
      return el.id;
    });
    expect(otherId, "a non-picker control exists in General").not.toBeNull();
    expect(await activeId(pop)).toBe(otherId);
    await storageSet(serviceWorker, { metagent_theme: "amethyst" });
    await expectShows(pop, "amethyst", FOLLOW_MS, "focus outside picker");
    await pop.waitForTimeout(300);
    expect(await activeId(pop), "focus stays on the other control").toBe(otherId);

    // Same preset written again: no change, no focus move
    await radio(pop, "crimson").focus();
    await storageSet(serviceWorker, { metagent_theme: "amethyst" });
    await pop.waitForTimeout(500);
    expect(await pickerState(pop)).toEqual(expectedState("amethyst"));
    expect(await activeId(pop)).toBe("metagent-sw-theme-crimson");

    // Arrow keys after an outside change continue from the focused radio and select as today
    await pop.keyboard.press("ArrowRight"); // crimson → midnight
    await expectShows(pop, "midnight", FOLLOW_MS, "arrow after outside change");
    expect(await activeId(pop)).toBe("metagent-sw-theme-midnight");
    await expect.poll(async () => (await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("midnight");
    expect(pop.metagentErrors).toEqual([]);
  });

  test("the picker's own selections survive their storage echo, also when made quickly", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const pop = await general(context, extensionId);
    const watcher = await general(context, extensionId);

    // Rapid clicks: last one wins and stays
    for (const id of ["blaze", "candy", "jungle", "amethyst", "crimson"]) await radio(pop, id).click({ delay: 0 });
    await expectShows(pop, "crimson", FOLLOW_MS, "rapid clicks");
    await pop.waitForTimeout(1000);
    expect(await pickerState(pop), "still crimson after echoes settle").toEqual(expectedState("crimson"));
    expect((await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("crimson");
    await expectShows(watcher, "crimson", FOLLOW_MS, "watcher after rapid clicks");

    // Rapid arrow keys from the checked radio: crimson → midnight → default → amethyst → blaze
    await radio(pop, "crimson").focus();
    for (let i = 0; i < 4; i++) await pop.keyboard.press("ArrowRight");
    await expectShows(pop, "blaze", FOLLOW_MS, "rapid arrows");
    await pop.waitForTimeout(1000);
    expect(await pickerState(pop), "still blaze after echoes settle").toEqual(expectedState("blaze"));
    expect(await activeId(pop), "focus follows arrows").toBe("metagent-sw-theme-blaze");
    expect((await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("blaze");

    // Arrow left / Home / End still work
    await pop.keyboard.press("ArrowLeft");
    await expectShows(pop, "amethyst", FOLLOW_MS, "ArrowLeft");
    await pop.keyboard.press("End");
    await expectShows(pop, "midnight", FOLLOW_MS, "End");
    await pop.keyboard.press("Home");
    await expectShows(pop, "default", FOLLOW_MS, "Home");
    await pop.waitForTimeout(800);
    expect(await pickerState(pop)).toEqual(expectedState("default"));
    expect((await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("default");
    await expectShows(watcher, "default", FOLLOW_MS, "watcher after keys");
    expect(pop.metagentErrors).toEqual([]);
    expect(watcher.metagentErrors).toEqual([]);
  });

  test("rapid alternating changes from two popups settle on the last one in both", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const a = await general(context, extensionId);
    const b = await general(context, extensionId);
    const seq = [[a, "blaze"], [b, "candy"], [a, "jungle"], [b, "midnight"], [a, "amethyst"], [b, "crimson"], [a, "candy"], [b, "jungle"]];
    for (const [p, id] of seq) await radio(p, id).click({ delay: 0 });
    await expectShows(a, "jungle", 1500, "A final");
    await expectShows(b, "jungle", 1500, "B final");
    await a.waitForTimeout(1000);
    expect(await pickerState(a)).toEqual(expectedState("jungle"));
    expect(await pickerState(b)).toEqual(expectedState("jungle"));
    expect((await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("jungle");

    // Same done with storage writes interleaved with clicks
    await radio(a, "blaze").click();
    await storageSet(serviceWorker, { metagent_theme: "midnight" });
    await radio(b, "amethyst").click();
    await expectShows(a, "amethyst", 1500, "A after mix");
    await expectShows(b, "amethyst", 1500, "B after mix");
    expect((await storageGet(serviceWorker, "metagent_theme")).metagent_theme).toBe("amethyst");
    expect(a.metagentErrors).toEqual([]);
    expect(b.metagentErrors).toEqual([]);
  });

  test("changes while the section is closed show on the next open; reopen shows stored", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const pop = await general(context, extensionId);
    await expectShows(pop, "default", 2000);

    // Back to the Settings list, change, open General again
    await pop.locator(".metagent-popup-back").first().click();
    await expect(pop.locator("#metagent-popup-row-general")).toBeVisible();
    await storageSet(serviceWorker, { metagent_theme: "jungle" });
    await pop.waitForTimeout(300);
    await pop.locator("#metagent-popup-row-general").click();
    await expectShows(pop, "jungle", 2000, "reopened section");

    // Another tab, change, back to Settings → General
    await pop.locator("#metagent-popup-tab-stats").click();
    await expect(pop.locator("#metagent-popup-tab-stats")).toHaveAttribute("aria-selected", "true");
    await storageSet(serviceWorker, { metagent_theme: "candy" });
    await pop.waitForTimeout(300);
    await pop.locator("#metagent-popup-tab-settings").click();
    if (!(await pop.locator("#metagent-sw-theme-default").isVisible())) await pop.locator("#metagent-popup-row-general").click();
    await expectShows(pop, "candy", 2000, "back from another tab");

    // A selection made in the picker is still there after leaving and coming back
    await radio(pop, "crimson").click();
    await expectShows(pop, "crimson", FOLLOW_MS);
    await pop.locator(".metagent-popup-back").first().click();
    await expect(pop.locator("#metagent-popup-row-general")).toBeVisible();
    await pop.locator("#metagent-popup-row-general").click();
    await expectShows(pop, "crimson", 2000, "own selection after reopen");
    await pop.close();

    // Fresh popup shows the stored preset; unknown id shows Default
    const p2 = await general(context, extensionId);
    await expectShows(p2, "crimson", 2000, "new popup");
    await p2.close();
    await storageSet(serviceWorker, { metagent_theme: "garbage" });
    const p3 = await general(context, extensionId);
    await expectShows(p3, "default", 2000, "new popup, unknown id");
    expect(p3.metagentErrors).toEqual([]);
  });
});

test.describe("4c: nothing else changes", () => {
  const T = token({
    seed: "bench-4c",
    symbol: "BFS",
    pools: [{ type: "DLMM", quote: "SOL", binStep: 80, baseFee: 0.25 }, { type: "DAMM v2", quote: "USDC", baseFee: 2 }],
  });

  test("popup stays in default colours and the widget follows the preset", async ({ context, page, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    const widgetLogo = async () => {
      const src = await inShadow(page, ".metagent-logo").first().getAttribute("src");
      return src?.match(/assets\/icons\/logos\/[^/?#]+$/)?.[0] || null;
    };
    await expect.poll(widgetLogo, { timeout: 5000 }).toBe("assets/icons/logos/default.png");

    const a = await general(context, extensionId);
    const b = await general(context, extensionId);
    const colours = (pop) => pop.evaluate(() => {
      const css = (sel, prop) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
      return [css("#metagent-popup", "backgroundColor"), css("#metagent-popup", "color"), css(".metagent-popup-tab.active", "color"),
        document.querySelector(".metagent-popup-logo")?.getAttribute("src")?.match(/assets\/icons\/logos\/[^/?#]+$/)?.[0]];
    });
    const brand = await colours(b);
    expect(brand[3]).toBe("assets/icons/logos/default.png");

    for (const id of ["candy", "midnight", "blaze"]) {
      await radio(a, id).click();
      await expectShows(b, id, FOLLOW_MS, "B");
      await expect.poll(widgetLogo, { timeout: 5000, message: `widget logo for ${id}` }).toBe(`assets/icons/logos/${id}.png`);
      await b.waitForTimeout(200);
      expect(await colours(b), `popup B colours with ${id}`).toEqual(brand);
      expect(await colours(a), `popup A colours with ${id}`).toEqual(brand);
    }
    await storageSet(serviceWorker, { metagent_theme: "jungle" });
    await expectShows(a, "jungle", FOLLOW_MS, "A");
    await expect.poll(widgetLogo, { timeout: 5000 }).toBe("assets/icons/logos/jungle.png");
    expect(a.metagentErrors).toEqual([]);
    expect(b.metagentErrors).toEqual([]);
  });

  test("axe (serious + critical) clean on Settings → General after outside changes", async ({ context, extensionId, serviceWorker }) => {
    await storageSet(serviceWorker, { metagent_theme: "default" });
    const pop = await general(context, extensionId);
    const bad = [];
    for (const id of ["amethyst", "midnight", "bogus"]) {
      await storageSet(serviceWorker, { metagent_theme: id });
      await expectShows(pop, id === "bogus" ? "default" : id, FOLLOW_MS);
      await pop.waitForTimeout(200);
      const result = await new AxeBuilder({ page: pop }).withTags(["wcag2a", "wcag2aa"]).analyze();
      for (const v of result.violations.filter((v) => ["serious", "critical"].includes(v.impact))) {
        bad.push(`${id}: ${v.id} (${v.impact}, ${v.nodes.length}x) ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`);
      }
    }
    expect(bad).toEqual([]);
    // Radiogroup structure intact: one group, seven radios
    await expect(pop.locator("[role=radiogroup] [role=radio][id^=metagent-sw-theme-]")).toHaveCount(7);
    expect(pop.metagentErrors).toEqual([]);
  });
});
