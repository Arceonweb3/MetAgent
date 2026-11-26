/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: controller
   Wires the window (markup in markup.js): the section nav (Telegram,
   Discord, Watchlist), each channel's Setup | How to switch, and
   one set of channel controls (autosave, status chip, masked token,
   Test button) used by both channels. Runs the window's lifecycle.
   ────────────────────────────────────────────────────────────── */

import {
  MSG, ask, isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { html, setHtml } from "../config.js";
import { $ } from "../ui/shadow.js";
import { flashLabel, bindTablistKeys } from "../ui/helpers.js";
import { overlayWindow } from "../ui/window.js";
import { state } from "../state.js";
import { flashStatusError } from "../widget/status.js";
import {
  getNotificationSettings, saveNotificationSettings,
  getDiscordSettings, saveDiscordSettings, watchlist,
} from "./storage.js";
import { renderWatchlist } from "./watchlist.js";
import { NOTIF_SECTIONS, notificationsWindowCard } from "./markup.js";

// The two channels. `fields` maps an input (id `metagent-<prefix>-<key>`) to its settings field.
// `check` names the first field a Test can't go without (empty or the wrong shape).
const CHANNELS = {
  tg: {
    id: "telegram",
    label: "Telegram",
    fields: { token: "token", chatid: "chatId" },
    get: () => getNotificationSettings(),
    save: (s) => saveNotificationSettings(s),
    configured: (s) => isTelegramBotToken(s.token) && isTelegramChatId(s.chatId),
    check(s) {
      if (!s.token) return { key: "token", error: "Enter the bot token first." };
      if (!isTelegramBotToken(s.token)) return { key: "token", error: "That isn't a Telegram bot token. Copy it again from @BotFather." };
      if (!s.chatId) return { key: "chatid", error: "Enter the chat ID first." };
      if (!isTelegramChatId(s.chatId)) return { key: "chatid", error: "Enter a numeric chat ID or @channel username." };
      return null;
    },
    test: (s) => ask({ type: MSG.TEST_TELEGRAM, tgToken: s.token, tgChat: s.chatId }, { timeoutMs: 15000 }),
    sendingMs: 10000,
  },
  dc: {
    id: "discord",
    label: "Discord",
    fields: { token: "token", userid: "userId" },
    get: () => getDiscordSettings(),
    save: (s) => saveDiscordSettings(s),
    configured: (s) => isDiscordBotToken(s.token) && isDiscordSnowflake(s.userId),
    check(s) {
      if (!s.token) return { key: "token", error: "Enter the bot token first." };
      if (!isDiscordBotToken(s.token)) return { key: "token", error: "That isn't a Discord bot token. Copy it again from the Bot page." };
      if (!s.userId) return { key: "userid", error: "Enter your user ID first." };
      if (!isDiscordSnowflake(s.userId)) return { key: "userid", error: "Your user ID is 17–20 digits." };
      return null;
    },
    test: (s) => ask({ type: MSG.TEST_DISCORD, dcToken: s.token, dcUserId: s.userId }, { timeoutMs: 30000 }),
    sendingMs: 25000, // the first test of a bot also logs it in to Discord's Gateway
  },
};

// A channel's connection chip
function updateChip(prefix, settings) {
  const chip = $(`metagent-${prefix}-status-chip`);
  if (!chip) return;
  const [cls, text] = settings.enabled === false ? ["is-disabled", "Disabled"]
    : CHANNELS[prefix].configured(settings) ? ["is-active", "Active ✓"]
    : ["is-setup", "Setup Required"];
  chip.className = `metagent-permission-chip ${cls}`;
  setHtml(chip, html`
    <span class="metagent-chip-content">
      <span class="metagent-chip-dot"></span>
      <span>${text}</span>
    </span>
  `);
}

// Shows a short result label on a channel's Test button ("telegram" | "discord"), then restores it
function flashTestButton(channel, label, ms = 2500) {
  flashLabel($(`metagent-btn-test-${channel}`), label, ms);
}

// The footer note of the alerts window: "Saved automatically ✓" at rest, a short confirmation after a
// save, or a channel problem (why a test failed, missing credentials) for a few seconds
const SAVED_NOTE = "Saved automatically ✓";
/** @type {ReturnType<typeof setTimeout> | null} */
let noteTimer = null;
let errorUntil = 0; // a problem stays readable until then

export function showAlertsNote(text, { error = false, ms = 1500 } = {}) {
  const note = $("metagent-autosave-indicator");
  if (!note) return;
  // A save confirmation never covers a problem still on screen (pressing Test saves the typed
  // token too, and that save finishes after the "Enter the chat ID first." note is shown)
  if (!error && Date.now() < errorUntil) return;
  errorUntil = error ? Date.now() + ms : 0;
  const paint = (t, isError) => {
    note.classList.toggle("is-error", isError);
    setHtml(note, html`<span class="metagent-autosave-dot"></span><span>${t}</span>`);
  };
  if (noteTimer != null) clearTimeout(noteTimer);
  paint(text, error);
  noteTimer = setTimeout(() => paint(SAVED_NOTE, false), ms);
}

// True once a channel's fields show what storage holds. A new window starts with empty fields, so
// until then untouched fields must not be saved: that would overwrite stored credentials.
let fieldsLoaded = { tg: false, dc: false };
// Per-field dirty tracking since modal opened so slow storage loads populate untouched fields
// without clobbering user edits, and early saves write only the fields the user actually edited.
let dirtyFields = { tg: new Set(), dc: new Set() };
// Setup or How to, per channel (kept while the page is open)
const views = { tg: "setup", dc: "setup" };
/** @type {((name: string) => void) | null} */
let activeSwitchTab = null;

// The token field is a text field masked with CSS: a password field makes the browser offer to
// save the token as a password. A browser without -webkit-text-security gets the password field
// back, so the token is never shown unmasked.
const canMask = typeof CSS !== "undefined" && !!CSS.supports?.("-webkit-text-security", "disc");

function setView(overlayEl, prefix, view) {
  views[prefix] = view;
  const pane = overlayEl.querySelector(`#metagent-notif-pane-${CHANNELS[prefix].id}`);
  if (!pane) return;
  pane.querySelectorAll(".metagent-notif-seg [data-view]").forEach((btn) => {
    const on = btn.dataset.view === view;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
  pane.querySelectorAll(".metagent-notif-view").forEach((el) => el.classList.toggle("is-hidden", el.dataset.view !== view));
}

// Wires one channel's controls; sets CHANNELS[prefix].read and CHANNELS[prefix].cancelAutoSave
function wireChannel(overlayEl, prefix) {
  const ch = CHANNELS[prefix];
  const q = (key) => overlayEl.querySelector(`#metagent-${prefix}-${key}`);
  const inputs = Object.fromEntries(Object.keys(ch.fields).map((key) => [key, q(key)]));
  const enabledEl = q("enabled");

  ch.read = () => {
    const out = { enabled: enabledEl ? enabledEl.checked : true };
    for (const [key, field] of Object.entries(ch.fields)) out[field] = inputs[key]?.value.trim() || "";
    return out;
  };

  /** @type {ReturnType<typeof setTimeout> | null} */
  let autoSaveTimer = null;
  ch.cancelAutoSave = () => {
    if (autoSaveTimer != null) clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  };

  const save = (showNotice = false) => {
    ch.cancelAutoSave();
    const values = ch.read();
    // Before storage has loaded, only persist fields the user explicitly edited so unloaded inputs can't wipe credentials
    let toSave = values;
    if (!fieldsLoaded[prefix]) {
      const edited = dirtyFields[prefix];
      if (!edited.size) return;
      toSave = {};
      for (const field of edited) toSave[field] = values[field];
    } else {
      updateChip(prefix, values);
    }
    ch.save(toSave).then((ok) => {
      if (!showNotice) return;
      if (ok) showAlertsNote("Saved ✓");
      else showAlertsNote("Couldn't save. Reload the page and try again.", { error: true, ms: 8000 });
    });
  };
  const debouncedSave = (field) => {
    dirtyFields[prefix].add(field);
    ch.cancelAutoSave();
    autoSaveTimer = setTimeout(() => save(true), 350);
  };

  for (const [key, field] of Object.entries(ch.fields)) {
    const input = inputs[key];
    input?.addEventListener("input", () => debouncedSave(field));
    input?.addEventListener("change", () => { dirtyFields[prefix].add(field); save(true); });
    input?.addEventListener("blur", () => { if (fieldsLoaded[prefix] || dirtyFields[prefix].size) save(false); });
  }
  enabledEl?.addEventListener("change", () => { dirtyFields[prefix].add("enabled"); save(true); });

  // Show/hide the token
  const tokenEl = inputs.token;
  const eyeBtn = q("token-eye");
  if (tokenEl && !canMask) tokenEl.type = "password";
  eyeBtn?.addEventListener("click", () => {
    const reveal = canMask ? tokenEl.classList.contains("metagent-is-masked") : tokenEl.type === "password";
    if (canMask) tokenEl.classList.toggle("metagent-is-masked", !reveal);
    else tokenEl.type = reveal ? "text" : "password";
    eyeBtn.classList.toggle("is-revealed", reveal);
    eyeBtn.setAttribute("aria-pressed", reveal ? "true" : "false");
  });

  // Setup | How to, and the field links that open How to
  overlayEl.querySelectorAll(`#metagent-notif-pane-${ch.id} .metagent-notif-seg [data-view]`).forEach((btn) =>
    btn.addEventListener("click", () => setView(overlayEl, prefix, btn.dataset.view)));
  overlayEl.querySelectorAll(`[data-open-guide="${prefix}"]`).forEach((btn) =>
    btn.addEventListener("click", () => setView(overlayEl, prefix, "guide")));
  setView(overlayEl, prefix, views[prefix]);

  // Test: says what is missing, or saves and asks the background to send
  overlayEl.querySelector(`#metagent-btn-test-${ch.id}`)?.addEventListener("click", () => {
    const values = ch.read();
    const problem = ch.check(values);
    if (problem) {
      showAlertsNote(problem.error, { error: true, ms: 4000 });
      const target = inputs[problem.key];
      if (target) {
        target.focus();
        target.classList.add("is-invalid");
        setTimeout(() => target.classList.remove("is-invalid"), 2000);
      }
      return;
    }
    save(true);
    flashTestButton(ch.id, "Sending…", ch.sendingMs);
    ch.test(values).then(
      (res) => {
        if (res?.ok) {
          flashTestButton(ch.id, "Delivered ✓");
          return;
        }
        const err = res?.error || `Unknown ${ch.label} Error`;
        flashStatusError(`${ch.label} error: ${err}`, 5000);
        showAlertsNote(`${ch.label}: ${err}`, { error: true, ms: 8000 });
        flashTestButton(ch.id, "Failed ✕");
      },
      (err) => {
        const msg = err?.message || "No answer from MetAgent's background";
        flashStatusError(`${ch.label} error: ${msg}`, 5000);
        showAlertsNote(`${ch.label}: ${msg}`, { error: true, ms: 8000 });
        flashTestButton(ch.id, "Failed ✕");
      }
    );
  });
}

// Fills the alerts window's overlay (created by overlayWindow) and returns its card
function buildNotificationsWindow(overlayEl) {
  overlayEl.replaceChildren(notificationsWindowCard());
  fieldsLoaded = { tg: false, dc: false };
  dirtyFields = { tg: new Set(), dc: new Set() };

  overlayEl.querySelector("#metagent-close-notifications")?.addEventListener("click", () => closeNotificationsModal());
  // Done (closing saves the settings)
  overlayEl.querySelector("#metagent-btn-save-notifications")?.addEventListener("click", closeNotificationsModal);

  const title = overlayEl.querySelector("#metagent-notif-title");
  activeSwitchTab = function(name) {
    const id = NOTIF_SECTIONS.some((s) => s.id === name) ? name : "telegram";
    for (const s of NOTIF_SECTIONS) {
      const on = s.id === id;
      const tab = overlayEl.querySelector(`#metagent-notif-tab-${s.id}`);
      tab?.classList.toggle("active", on);
      tab?.setAttribute("aria-selected", on ? "true" : "false");
      tab?.setAttribute("tabindex", on ? "0" : "-1");
      const pane = overlayEl.querySelector(`#metagent-notif-pane-${s.id}`);
      pane?.classList.toggle("is-hidden", !on);
      if (on && pane) pane.scrollTop = 0;
      if (on && title) title.textContent = s.title;
    }
    state.notificationsActiveTab = id;
  };

  const tablist = overlayEl.querySelector(".metagent-sw-tabs");
  tablist?.querySelectorAll("[data-section]").forEach((tab) =>
    tab.addEventListener("click", () => switchNotifTab(tab.dataset.section)));
  if (tablist) {
    bindTablistKeys(
      tablist,
      () => NOTIF_SECTIONS.map((s) => s.id),
      () => state.notificationsActiveTab || NOTIF_SECTIONS[0].id,
      switchNotifTab,
      (id) => overlayEl.querySelector(`#metagent-notif-tab-${id}`)?.focus(),
    );
  }

  wireChannel(overlayEl, "tg");
  wireChannel(overlayEl, "dc");

  overlayEl.querySelector("#metagent-btn-clear-watchlist")?.addEventListener("click", () => watchlist.clear());

  return overlayEl.querySelector("#metagent-notifications-card");
}

function switchNotifTab(name) {
  activeSwitchTab?.(name);
}

// Loads both channels' saved settings and the watchlist into an open window
function loadNotificationsData() {
  dirtyFields = { tg: new Set(), dc: new Set() };
  for (const [prefix, ch] of Object.entries(CHANNELS)) {
    ch.get().then((res) => {
      const edited = dirtyFields[prefix];
      // Populate every field the user hasn't already edited while storage was loading
      for (const [key, field] of Object.entries(ch.fields)) {
        if (edited.has(field)) continue;
        const input = $(`metagent-${prefix}-${key}`);
        if (input) input.value = res[field];
      }
      if (!edited.has("enabled")) {
        const enabledInput = $(`metagent-${prefix}-enabled`);
        if (enabledInput) enabledInput.checked = res.enabled;
      }
      // A failed read showed the defaults, not what is stored: still not safe to save on close
      if (res.fromStorage) fieldsLoaded[prefix] = true;
      updateChip(prefix, ch.read ? ch.read() : res);
    });
  }
  watchlist.load().then(renderWatchlist);
}

const notificationsWindow = overlayWindow({
  id: "metagent-notifications-overlay",
  flag: "isNotificationsOpen",
  label: "Alerts & Watchlist",
  returnFocus: "#metagent-btn-notifications",
  build: buildNotificationsWindow,
  onOpen(_, tab) {
    loadNotificationsData();
    switchNotifTab((typeof tab === "string" ? tab : null) || state.notificationsActiveTab || "telegram");
  },
  initialFocus: (card) => card.querySelector(".metagent-sw-tab.active"),
  // Closing cancels pending autosave timers and saves loaded fields (or any dirty edits if storage hasn't finished loading)
  onClose() {
    for (const [prefix, ch] of Object.entries(CHANNELS)) {
      ch.cancelAutoSave?.();
      if (!ch.read) continue;
      if (fieldsLoaded[prefix]) {
        ch.save(ch.read());
      } else if (dirtyFields[prefix].size) {
        const values = ch.read();
        const partial = {};
        for (const field of dirtyFields[prefix]) partial[field] = values[field];
        ch.save(partial);
      }
    }
  },
});

export const createNotificationsModal = () => notificationsWindow.create();
export const closeNotificationsModal = () => notificationsWindow.close();
export const toggleNotificationsModal = (tab) => notificationsWindow.toggle(tab);
export function stopNotificationsModal() {
  if (noteTimer != null) clearTimeout(noteTimer);
  noteTimer = null;
  errorUntil = 0;
  for (const ch of Object.values(CHANNELS)) ch.cancelAutoSave?.();
  if (notificationsWindow.isOpen()) notificationsWindow.close({ restoreFocus: false, instant: true });
}
