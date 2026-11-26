// @ts-check
// The centred windows (filter, Settings, alerts): keyboard, focus, backup, accessibility, layout
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, token, address, mockApis, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet } from "./fixtures.js";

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

// Opens a Settings tab. With the General / Quick Fill switch (#metagent-sw-seg-*), a tab of the
// other group is hidden until its group is picked; without the switch every tab is visible.
async function settingsTab(page, tab) {
  const btn = inShadow(page, `#metagent-sw-tab-${tab}`);
  if (!(await btn.isVisible())) {
    const group = ["general", "hotkeys"].includes(tab) ? "general" : "quickfill";
    const seg = inShadow(page, `#metagent-sw-seg-${group}`);
    if (await seg.count()) await seg.click();
  }
  await btn.click();
}

test.describe("windows", () => {
  for (const [name, button, overlay] of [
    ["filter", "#metagent-btn-filter", "#metagent-modal-overlay"],
    ["settings", "#metagent-btn-settings", "#metagent-settings-overlay"],
    ["alerts", "#metagent-btn-notifications", "#metagent-notifications-overlay"],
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

  test("settings: every tab renders; a hotkey edit is saved and a conflict is flagged", async ({ context, page, serviceWorker }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeVisible();
    for (const tab of ["general", "hotkeys", "dlmm", "damm", "createDlmm", "createDamm"]) {
      await settingsTab(page, tab);
      await expect(inShadow(page, `#metagent-sw-panel-${tab}`)).toBeVisible();
    }

    await settingsTab(page, "hotkeys");
    const recorders = inShadow(page, ".metagent-hotkey-btn");
    // Record Alt+F (already "Open Filters") on the first main hotkey: a conflict
    await recorders.first().click();
    await page.keyboard.press("Alt+F");
    await expect(inShadow(page, ".metagent-hotkey-conflict-msg").first()).toBeVisible();
    // A bare Tab would break the page: refused, the key stays as it was
    await recorders.first().click();
    await page.keyboard.press("Tab");
    await expect(inShadow(page, ".metagent-hotkey-conflict-msg").first()).toHaveText("Without Alt or Ctrl/Cmd, use a letter or digit");
    await expect(recorders.first()).toContainText("F");
    // Record Alt+K instead: valid, then save
    await recorders.first().click();
    await page.keyboard.press("Alt+K");
    await inShadow(page, "#metagent-sw-hk-save").click();
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_hotkeys"])).metagent_hotkeys?.toggleWidget?.code).toBe("KeyK");
  });

  test("settings: the DAMM % saves when the field is left or the window closes, not per keystroke", async ({ context, page, serviceWorker }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await settingsTab(page, "damm");
    const field = inShadow(page, "#metagent-sw-damm-percent");
    const stored = async () => (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill?.dammPercent;
    const before = await stored();
    await field.fill("37");
    await page.waitForTimeout(300);
    expect(await stored(), "typing doesn't save").toBe(before);
    await expect(field).toBeFocused();
    // Escape straight from the field: closing saves it
    await page.keyboard.press("Escape");
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeHidden();
    await expect.poll(stored).toBe("37");
  });

  test("settings: a DAMM % change from another tab isn't overwritten when Settings closes", async ({ context, page, serviceWorker }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await settingsTab(page, "damm");
    const field = inShadow(page, "#metagent-sw-damm-percent");
    const stored = async () => (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill?.dammPercent;
    await field.fill("37");
    await field.blur();
    await expect.poll(stored).toBe("37");
    // Simulate another tab saving a newer DAMM %
    const current = (await storageGet(serviceWorker, ["metagent_quickfill"])).metagent_quickfill;
    await storageSet(serviceWorker, { metagent_quickfill: { ...current, dammPercent: "55" } });
    await expect(field).toHaveValue("55");
    // Closing Settings must not write the old "37" draft back over "55"
    await page.keyboard.press("Escape");
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeHidden();
    await page.waitForTimeout(250);
    expect(await stored()).toBe("55");
  });

  test("settings: an open dropdown closes on a click elsewhere, and Escape closes only the list", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await settingsTab(page, "dlmm");
    const trigger = inShadow(page, ".metagent-sw-select-trigger").first();
    const list = inShadow(page, ".metagent-sw-select-list");
    await trigger.click();
    await expect(list).toBeVisible();
    // A click in another field: the list closes and that field keeps the focus
    const nameField = inShadow(page, "#metagent-sw-panel-dlmm input[type='text']").first();
    await nameField.click();
    await expect(list).toHaveCount(0);
    await expect(nameField).toBeFocused();
    // Escape: the list closes, the Settings window stays
    await trigger.click();
    await expect(list).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeVisible();
    // Clicking a tab while a dropdown is open must switch tabs immediately (not swallow the click)
    await trigger.click();
    await expect(list).toBeVisible();
    await inShadow(page, "#metagent-sw-tab-damm").click();
    await expect(inShadow(page, "#metagent-sw-panel-damm")).toBeVisible();
  });

  test("settings: in-group edits and tab switches reuse header, nav, and footer DOM nodes", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await settingsTab(page, "dlmm");
    await page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      root.querySelector("#metagent-settings-overlay .metagent-modal-header").__keep = "header";
      root.querySelector("#metagent-settings-overlay .metagent-sw-nav").__keep = "nav";
      root.querySelector("#metagent-settings-overlay .metagent-sw-footer").__keep = "footer";
    });
    await inShadow(page, "#metagent-sw-tab-damm").click();
    await expect(inShadow(page, "#metagent-sw-panel-damm")).toBeVisible();
    await expect(inShadow(page, "#metagent-sw-damm-autofill")).toBeChecked();
    await inShadow(page, "label[for='metagent-sw-damm-autofill']").click();
    await expect(inShadow(page, "#metagent-sw-damm-autofill")).not.toBeChecked();
    const kept = await page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      return [
        root.querySelector("#metagent-settings-overlay .metagent-modal-header")?.__keep ?? null,
        root.querySelector("#metagent-settings-overlay .metagent-sw-nav")?.__keep ?? null,
        root.querySelector("#metagent-settings-overlay .metagent-sw-footer")?.__keep ?? null,
      ];
    });
    expect(kept).toEqual(["header", "nav", "footer"]);
    expect(page.metagentErrors).toEqual([]);
  });

  // axiom.trade set pointer-events: none on the host mid-use: clicks fell through to the page for good
  test("the page can't make MetAgent click-through by restyling its host", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeVisible();
    await page.evaluate(() => {
      const host = document.querySelector("metagent-host");
      host.style.pointerEvents = "none";
      host.setAttribute("inert", "");
    });
    await expect.poll(() => page.evaluate(() => {
      const host = document.querySelector("metagent-host");
      return [getComputedStyle(host).pointerEvents, host.hasAttribute("inert")];
    })).toEqual(["auto", false]);
    // Still clickable: the tab switch lands in the window, not on the page behind it
    await settingsTab(page, "createDamm");
    await expect(inShadow(page, "#metagent-sw-panel-createDamm")).toBeVisible();
  });

  test("settings: the trash button deletes a strategy on the second click", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+S");
    await settingsTab(page, "createDlmm");
    const trash = (slot) => inShadow(page, `#metagent-sw-createDlmm-delete-${slot}`);
    // The only strategy can't be deleted
    await expect(trash(0)).toBeDisabled();
    await inShadow(page, "#metagent-sw-createDlmm-add").click();
    await expect(trash(1)).toBeEnabled();

    // First click arms it; Escape disarms it without deleting
    await trash(1).click();
    await expect(trash(1)).toHaveClass(/metagent-sw-delete-armed/);
    await expect(trash(1)).toHaveAttribute("aria-label", "Confirm deleting strategy 2");
    // Before the first click it is the plain icon; after it, the button is red
    await expect(trash(1).locator("span")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(trash(1)).not.toHaveClass(/metagent-sw-delete-armed/);
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeVisible();

    // Two clicks delete it; deleting the first one gives the long "… moved up one hotkey." message
    await trash(0).click();
    await trash(0).click();
    await expect(trash(1)).toHaveCount(0);
    await expect(trash(0)).toBeDisabled();
    // The message wraps; Discard and Save stay side by side
    await expect(inShadow(page, ".metagent-sw-message")).toContainText("moved up one hotkey");
    const [discard, save] = await Promise.all(["discard", "save"].map((b) => inShadow(page, `#metagent-sw-createDlmm-${b}`).boundingBox()));
    expect(Math.abs(discard.y - save.y)).toBeLessThan(2);
  });

  test("settings: backup export and import round-trip", async ({ context, page, serviceWorker }) => {
    await open(page, context);
    await storageSet(serviceWorker, { metagent_tg_chat_id: "777" });
    await page.keyboard.press("Alt+S");
    await inShadow(page, "#metagent-sw-tab-general").click();
    const [download] = await Promise.all([page.waitForEvent("download"), inShadow(page, "#metagent-sw-export").click()]);
    const file = await download.path();
    const backup = JSON.parse(fs.readFileSync(file, "utf8"));
    test.info().annotations.push({ type: "backup keys", description: Object.keys(backup).join(", ") });
    expect(JSON.stringify(backup)).toContain("777");

    // The settings dialog survived the download navigation
    await expect(inShadow(page, "#metagent-settings-overlay [role='dialog']")).toBeVisible();

    // Changed elsewhere (another tab) after the export: the import must still restore the backup
    await storageSet(serviceWorker, { metagent_tg_chat_id: "changed" });
    await inShadow(page, "#metagent-sw-import-file").setInputFiles(file);
    // Import asks first: Keep current / Replace
    const replace = inShadow(page, "#metagent-sw-import-replace");
    await expect(replace).toBeVisible();
    await replace.click();
    await expect.poll(async () => (await storageGet(serviceWorker, ["metagent_tg_chat_id"])).metagent_tg_chat_id).toBe("777");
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

  test("alerts: closing before the saved Telegram settings load keeps them", async ({ context, page, serviceWorker }) => {
    const saved = { metagent_tg_token: "123456789:FAKE_saved_token_not_a_real_bot_00", metagent_tg_chat_id: "777" };
    await storageSet(serviceWorker, saved);
    await open(page, context);
    // Open and close in one task: the window closes while its fields are still empty
    await page.evaluate(() => {
      const btn = document.querySelector("metagent-host").shadowRoot.getElementById("metagent-btn-notifications");
      btn.click();
      btn.click();
    });
    await page.waitForTimeout(500); // a close-save would have landed by now
    expect(await storageGet(serviceWorker, Object.keys(saved))).toEqual(saved);
    await page.keyboard.press("Alt+P");
    await expect(inShadow(page, "#metagent-tg-token")).toHaveValue(saved.metagent_tg_token);
  });

  test("alerts: blurring an input before saved Telegram settings load keeps them", async ({ context, page, serviceWorker }) => {
    const saved = { metagent_tg_token: "123456789:FAKE_saved_token_not_a_real_bot_00", metagent_tg_chat_id: "777" };
    await storageSet(serviceWorker, saved);
    await open(page, context);
    // Open and blur both fields synchronously before async storage.local.get resolves
    await page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      root.getElementById("metagent-btn-notifications").click();
      for (const id of ["metagent-tg-token", "metagent-tg-chatid"]) {
        const el = root.getElementById(id);
        el?.focus();
        el?.dispatchEvent(new FocusEvent("blur"));
      }
    });
    await page.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(saved))).toEqual(saved);
    await expect(inShadow(page, "#metagent-tg-token")).toHaveValue(saved.metagent_tg_token);
  });

  test("alerts: editing chat ID before saved Telegram token loads preserves the stored token", async ({ context, page, serviceWorker }) => {
    const saved = { metagent_tg_token: "123456789:FAKE_saved_token_not_a_real_bot_00", metagent_tg_chat_id: "777" };
    await storageSet(serviceWorker, saved);
    await open(page, context);
    // Open and immediately change chat ID before async storage.local.get populates token
    await page.evaluate(() => {
      const root = document.querySelector("metagent-host").shadowRoot;
      root.getElementById("metagent-btn-notifications").click();
      const chat = root.getElementById("metagent-tg-chatid");
      chat.value = "888";
      chat.dispatchEvent(new Event("input", { bubbles: true }));
      chat.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForTimeout(500);
    expect(await storageGet(serviceWorker, Object.keys(saved))).toEqual({
      metagent_tg_token: saved.metagent_tg_token,
      metagent_tg_chat_id: "888",
    });
    await expect(inShadow(page, "#metagent-tg-token")).toHaveValue(saved.metagent_tg_token);
    await expect(inShadow(page, "#metagent-tg-chatid")).toHaveValue("888");
  });

  test("alerts: Telegram test goes to the mocked API and reports Delivered", async ({ context, page }) => {
    const apis = await mockApis(context, [T]);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+P");
    await inShadow(page, "#metagent-tg-token").fill("123456789:FAKE_test_token_not_a_real_bot_00");
    await inShadow(page, "#metagent-tg-chatid").fill("42");
    await inShadow(page, "#metagent-btn-test-telegram").click();
    await expect(inShadow(page, "#metagent-btn-test-telegram")).toContainText("Delivered");
    expect(apis.calls.filter((c) => c.api === "telegram")).toHaveLength(1);
    // The token field is masked and not a password field (no password-manager prompt)
    await expect(inShadow(page, "#metagent-tg-token")).toHaveAttribute("type", "text");
    await expect(inShadow(page, "#metagent-tg-token")).toHaveClass(/metagent-is-masked/);
  });

  test("alerts: a failed Telegram test and missing credentials say why", async ({ context, page }) => {
    const opts = { telegramError: "Bad Request: chat not found" };
    await mockApis(context, [T], opts);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+P");
    const note = inShadow(page, "#metagent-autosave-indicator");

    // No chat ID: named in the footer, the field gets focus
    // Pressed right after typing, before the token's auto-save (350ms after the last key) has run
    await inShadow(page, "#metagent-tg-token").fill("123456789:FAKE_test_token_not_a_real_bot_00");
    await inShadow(page, "#metagent-btn-test-telegram").evaluate((b) => b.click());
    await expect(note).toHaveText("Enter the chat ID first.");
    await expect(note).toHaveClass(/is-error/);
    // The token typed above is saved by the same click; its "Saved ✓" must not cover the problem
    await page.waitForTimeout(1000);
    await expect(note).toHaveText("Enter the chat ID first.");
    await expect(inShadow(page, "#metagent-tg-chatid")).toBeFocused();
    // ...and turns red while focused (the red border used to lose to the field's !important border)
    await expect(inShadow(page, "#metagent-tg-chatid")).toHaveClass(/is-invalid/);
    await expect.poll(async () => { const [v, want] = await computedVsExpected(inShadow(page, "#metagent-tg-chatid"), "border-top-color", "var(--metagent-ui-field-error, #EF4444)"); return v === want || v; }, { timeout: 1500 }).toBe(true);

    // The eye button shows the token and stays highlighted while it is shown
    const eye = inShadow(page, ".metagent-input-eye-btn").first();
    await eye.click();
    await expect(eye).toHaveClass(/is-revealed/);
    await expect.poll(async () => { const [v, want] = await computedVsExpected(eye, "color", "var(--metagent-secondary-light, #38BDF8)"); return v === want || v; }, { timeout: 1500 }).toBe(true);

    // Telegram refuses: the button says Failed, the footer says why, then returns to the saved note
    await inShadow(page, "#metagent-tg-chatid").fill("42");
    await inShadow(page, "#metagent-btn-test-telegram").click();
    await expect(inShadow(page, "#metagent-btn-test-telegram")).toContainText("Failed");
    await expect(note).toHaveText("Telegram: Bad Request: chat not found");
    await expect(note).toHaveClass(/is-error/);
    // The widget's pill shows "Error" with the same reason as its tooltip
    await expect(inShadow(page, "#metagent-status")).toHaveText("Error");
    await expect(inShadow(page, "#metagent-status")).toHaveAttribute("title", "Telegram error: Bad Request: chat not found");
    await expect(note).toHaveText("Saved automatically ✓", { timeout: 10000 });
    await expect(note).not.toHaveClass(/is-error/);
    expect(page.metagentErrors).toEqual([]);
  });

  // Fake Discord credentials in the valid shapes (not a real bot); the bot id is the token's first part
  const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
  const DC_USER = "123456789012345678";

  test("alerts: Settings-style sections, keyboard nav and the Setup | How to switch", async ({ context, page }) => {
    await open(page, context);
    await page.keyboard.press("Alt+P");
    const title = inShadow(page, "#metagent-notif-title");
    await expect(title).toHaveText("Telegram alerts");
    await expect(inShadow(page, "#metagent-notif-tab-telegram")).toBeFocused();
    await expect(inShadow(page, "#metagent-notif-pane-telegram")).toBeVisible();

    // Arrow keys move through the sections, Home and End jump
    await page.keyboard.press("ArrowDown");
    await expect(title).toHaveText("Discord alerts");
    await expect(inShadow(page, "#metagent-notif-pane-discord")).toBeVisible();
    await expect(inShadow(page, "#metagent-notif-pane-telegram")).toBeHidden();
    await expect(inShadow(page, "#metagent-notif-tab-discord")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(title).toHaveText("Watchlist");
    await expect(inShadow(page, "#metagent-pending-notifs-list")).toBeVisible();
    await page.keyboard.press("Home");
    await expect(title).toHaveText("Telegram alerts");

    // How to, and back; "From @BotFather" opens it too
    await inShadow(page, "#metagent-tg-view-guide").click();
    await expect(inShadow(page, "#metagent-tg-guide")).toBeVisible();
    await expect(inShadow(page, "#metagent-tg-setup")).toBeHidden();
    await expect(inShadow(page, "#metagent-tg-view-guide")).toHaveAttribute("aria-pressed", "true");
    await inShadow(page, "#metagent-tg-view-setup").click();
    await expect(inShadow(page, "#metagent-tg-token")).toBeVisible();
    await inShadow(page, "#metagent-notif-pane-telegram [data-open-guide='tg']").click();
    await expect(inShadow(page, "#metagent-tg-guide")).toBeVisible();

    // Discord has its own switch: its pane still opens on Setup
    await inShadow(page, "#metagent-notif-tab-discord").click();
    await expect(inShadow(page, "#metagent-dc-token")).toBeVisible();
    await inShadow(page, "#metagent-dc-view-guide").click();
    await expect(inShadow(page, "#metagent-dc-guide")).toContainText("Copy User ID");
    expect(page.metagentErrors).toEqual([]);
  });

  // Playwright can't route the service worker's WebSockets: a test marks the bot as logged in, so the
  // Gateway is never contacted (the login itself is covered by tests/discord.test.js)
  const loggedIn = (serviceWorker) => storageSet(serviceWorker, { metagent_dc_identified: [DC_TOKEN.split(".")[0]] });

  test("alerts: Discord test DMs through the mocked API and reports Delivered", async ({ context, page, serviceWorker }) => {
    const apis = await mockApis(context, [T]);
    await loggedIn(serviceWorker);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+P");
    await inShadow(page, "#metagent-notif-tab-discord").click();
    await expect(inShadow(page, "#metagent-dc-status-chip")).toContainText("Setup Required");
    await inShadow(page, "#metagent-dc-token").fill(DC_TOKEN);
    await inShadow(page, "#metagent-dc-userid").fill(DC_USER);
    await expect(inShadow(page, "#metagent-dc-status-chip")).toContainText("Active");
    await inShadow(page, "#metagent-btn-test-discord").click();
    await expect(inShadow(page, "#metagent-btn-test-discord")).toContainText("Delivered", { timeout: 15000 });

    const rest = apis.calls.filter((c) => c.api === "discord");
    expect(rest.map((c) => c.path)).toEqual(["/users/@me/channels", "/channels/111111111111111111/messages"]);
    expect(rest.every((c) => c.auth === `Bot ${DC_TOKEN}`)).toBe(true);
    expect(rest[0].body).toEqual({ recipient_id: DC_USER });
    expect(rest[1].body.allowed_mentions).toEqual({ parse: [] });
    expect(rest[1].body.components[0].components[0].url).toBe("https://app.meteora.ag");
    // Only the bot's public id is stored for the login, never the token
    expect(await storageGet(serviceWorker, ["metagent_dc_identified", "metagent_dc_token", "metagent_dc_user_id"])).toEqual({
      metagent_dc_identified: [DC_TOKEN.split(".")[0]],
      metagent_dc_token: DC_TOKEN,
      metagent_dc_user_id: DC_USER,
    });
    // The token is masked like Telegram's
    await expect(inShadow(page, "#metagent-dc-token")).toHaveClass(/metagent-is-masked/);
    expect(page.metagentErrors).toEqual([]);
  });

  test("alerts: Discord names a malformed ID before sending, and says why Discord refused", async ({ context, page, serviceWorker }) => {
    const apis = await mockApis(context, [T], { discordError: { status: 403, code: 50007, message: "Cannot send messages to this user" } });
    await loggedIn(serviceWorker);
    await page.goto(`https://dexscreener.com/solana/${T.mint}`);
    await waitForWidget(page);
    await page.keyboard.press("Alt+P");
    await inShadow(page, "#metagent-notif-tab-discord").click();
    const note = inShadow(page, "#metagent-autosave-indicator");

    await inShadow(page, "#metagent-dc-token").fill(DC_TOKEN);
    await inShadow(page, "#metagent-dc-userid").fill("@me");
    await inShadow(page, "#metagent-btn-test-discord").click();
    await expect(note).toHaveText("Your user ID is 17–20 digits.");
    await expect(inShadow(page, "#metagent-dc-userid")).toBeFocused();
    await expect(inShadow(page, "#metagent-dc-userid")).toHaveClass(/is-invalid/);
    expect(apis.calls.filter((c) => c.api === "discord")).toHaveLength(0);

    await inShadow(page, "#metagent-dc-userid").fill(DC_USER);
    await inShadow(page, "#metagent-btn-test-discord").click();
    await expect(inShadow(page, "#metagent-btn-test-discord")).toContainText("Failed", { timeout: 15000 });
    await expect(note).toContainText("Discord: Discord won't deliver a DM");
    await expect(inShadow(page, "#metagent-status")).toHaveAttribute("title", /^Discord error: /);
    expect(page.metagentErrors).toEqual([]);
  });

  test("accessibility: axe on the widget and each window (serious + critical)", async ({ context, page }) => {
    await open(page, context);
    const scan = async (label) => {
      const result = await new AxeBuilder({ page }).include("metagent-host").withTags(["wcag2a", "wcag2aa"]).analyze();
      const bad = result.violations.filter((v) => ["serious", "critical"].includes(v.impact));
      const summary = bad.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help}`);
      test.info().annotations.push({ type: `axe ${label}`, description: summary.join(" | ") || "clean" });
      return bad;
    };
    const results = { widget: await scan("widget") };
    for (const [key, sel] of [["Alt+F", "filter"], ["Alt+S", "settings"], ["Alt+P", "alerts"]]) {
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
  test("widget and windows fit a 375px viewport @mobile", async ({ context, page }, testInfo) => {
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
      ["Alt+S", "settings", "#metagent-settings-overlay [role='dialog']"],
      ["Alt+P", "alerts", "#metagent-notifications-overlay [role='dialog']"],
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

// Automates CONTRIBUTING.md's per-preset computed-style parity rule across all 7 colour presets.
// Computed styles are OS-independent (no cross-platform font rasterization flake in CI).
// For an intentional visual change, regenerate the baseline with:
//   UPDATE_PRESET_BASELINE=1 npx playwright test tests/e2e/windows.spec.js -g "colour preset"
test("computed styles and logos match baseline in every colour preset", async ({ context, page, serviceWorker }, testInfo) => {
  await open(page, context);
  const themes = ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"];
  const outlined = new Set(["amethyst", "blaze", "candy", "midnight"]);
  const snapshot = {};

  for (const theme of themes) {
    await storageSet(serviceWorker, { metagent_theme: theme });
    await page.waitForFunction((expectedTheme) => {
      const root = document.querySelector("metagent-host")?.shadowRoot;
      const widget = root?.getElementById("metagent-widget");
      const logo = root?.querySelector(".metagent-logo");
      if (!widget || !logo) return false;
      const srcOk = logo.getAttribute("src")?.endsWith(`/icons/logos/${expectedTheme}.png`);
      const loaded = logo.complete && logo.naturalWidth > 0;
      const hasInlineVars = [...widget.style].some((p) => p.startsWith("--metagent-"));
      const varsReady = expectedTheme === "default" ? !hasInlineVars : hasInlineVars;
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
      const ring = getComputedStyle(widget).getPropertyValue("--metagent-ring").trim();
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
        hasRing: Boolean(ring && ring !== "none"),
        logoLoaded: Boolean(logo?.complete && logo.naturalWidth > 0),
        logoPath: logo?.getAttribute("src")?.match(/icons\/logos\/[^/]+$/)?.[0] || null,
        styles,
      };
    }, { selectors: PRESET_SELECTORS, props: PRESET_PROPS });

    expect(data.logoLoaded, `${theme} logo loaded`).toBe(true);
    expect(data.logoPath, `${theme} logo filename`).toBe(`icons/logos/${theme}.png`);
    expect(data.inlineVarCount === 0, `${theme} inline var count`).toBe(theme === "default");
    expect(data.hasRing, `${theme} emphasis ring`).toBe(outlined.has(theme));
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
