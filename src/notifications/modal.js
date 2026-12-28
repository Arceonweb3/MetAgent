import {
  extApi, MSG, TELEGRAM_KEYS, DISCORD_KEYS, ask, isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { DATA, dataAllowed, requestData } from "../shared/consent.js";
import { html, setHtml } from "../config.js";
import { $ } from "../ui/shadow.js";
import { flashLabel } from "../ui/helpers.js";
import { state } from "../state.js";
import {
  getNotificationSettings, saveNotificationSettings,
  getDiscordSettings, saveDiscordSettings, watchlist,
} from "./storage.js";
import { renderWatchlist } from "./watchlist.js";
import { NOTIF_SECTIONS, notificationsWindowCard } from "./markup.js";

/** @type {Record<string, any>} */
const CHANNELS = {
  tg: {
    id: "telegram", label: "Telegram", fields: { token: "token", chatid: "chatId" },
    get: () => getNotificationSettings(), save: (s) => saveNotificationSettings(s),
    configured: (s) => isTelegramBotToken(s.token) && isTelegramChatId(s.chatId),
    check(s) {
      if (!s.token) return { key: "token", error: "Enter the bot token first." };
      if (!isTelegramBotToken(s.token)) return { key: "token", error: "That isn't a Telegram bot token. Copy it again from @BotFather." };
      if (!s.chatId) return { key: "chatid", error: "Enter the chat ID first." };
      if (!isTelegramChatId(s.chatId)) return { key: "chatid", error: "Enter a numeric chat ID or @channel username." };
      return null;
    },
    test: (s) => ask({ type: MSG.TEST_TELEGRAM, tgToken: s.token, tgChat: s.chatId }, { timeoutMs: 15000 }),
    sendingMs: 15000,
  },
  dc: {
    id: "discord", label: "Discord", fields: { token: "token", userid: "userId" },
    get: () => getDiscordSettings(), save: (s) => saveDiscordSettings(s),
    configured: (s) => isDiscordBotToken(s.token) && isDiscordSnowflake(s.userId),
    check(s) {
      if (!s.token) return { key: "token", error: "Enter the bot token first." };
      if (!isDiscordBotToken(s.token)) return { key: "token", error: "That isn't a Discord bot token. Copy it again from the Bot page." };
      if (!s.userId) return { key: "userid", error: "Enter your user ID first." };
      if (!isDiscordSnowflake(s.userId)) return { key: "userid", error: "Your user ID is 17–20 digits." };
      return null;
    },
    test: (s) => ask({ type: MSG.TEST_DISCORD, dcToken: s.token, dcUserId: s.userId }, { timeoutMs: 30000 }),
    sendingMs: 30000,
  },
};

const chipSeq = { tg: 0, dc: 0 };
function updateChip(prefix, settings) {
  const chip = $(`metagent-${prefix}-status-chip`);
  if (!chip) return;
  const [cls, text] = settings.enabled === false ? ["is-disabled", "Disabled"]
    : CHANNELS[prefix].configured(settings) ? ["is-active", "Active ✓"] : ["is-setup", "Setup Required"];
  const paint = (c, t) => {
    chip.className = `metagent-permission-chip ${c}`;
    setHtml(chip, html`<span class="metagent-chip-content"><span class="metagent-chip-dot"></span><span>${t}</span></span>`);
  };
  paint(cls, text);
  const seq = ++chipSeq[prefix];
  if (cls === "is-active") dataAllowed(DATA.auth).then((ok) => { if (!ok && seq === chipSeq[prefix]) paint("is-setup", "Press Test to allow"); });
}

const flashTestButton = (channel, label, ms = 2500) => flashLabel($(`metagent-btn-test-${channel}`), label, ms);

const SAVED_NOTE = "Saved automatically ✓";
/** @type {ReturnType<typeof setTimeout> | null} */ let noteTimer = null;
let errorUntil = 0;

function showAlertsNote(text, { error = false, ms = 1500 } = {}) {
  const note = $("metagent-autosave-indicator");
  if (!note || (!error && Date.now() < errorUntil)) return;
  errorUntil = error ? Date.now() + ms : 0;
  const paint = (t, isErr) => { note.classList.toggle("is-error", isErr); setHtml(note, html`<span class="metagent-autosave-dot"></span><span>${t}</span>`); };
  if (noteTimer != null) clearTimeout(noteTimer);
  paint(text, error);
  noteTimer = setTimeout(() => paint(SAVED_NOTE, false), ms);
}

let fieldsLoaded = { tg: false, dc: false };
let dirtyFields = { tg: new Set(), dc: new Set() };
const views = { tg: "setup", dc: "setup" };
/** @type {((name: string) => void) | null} */ let activeSwitchTab = null;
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

function saveDirtyChannel(prefix, ch, read) {
  const edited = dirtyFields[prefix];
  if (!edited.size) return null;
  const values = read();
  /** @type {Record<string, any>} */ const toSave = {};
  for (const field of edited) toSave[field] = values[field];
  return ch.save(toSave).then((ok) => {
    if (ok) {
      const current = read();
      for (const [f, val] of Object.entries(toSave)) if (current[f] === val) dirtyFields[prefix].delete(f);
    }
    return ok;
  });
}

function wireChannel(overlayEl, prefix) {
  const ch = CHANNELS[prefix], q = (k) => overlayEl.querySelector(`#metagent-${prefix}-${k}`);
  const inputs = Object.fromEntries(Object.keys(ch.fields).map((k) => [k, q(k)])), enabledEl = q("enabled");
  ch.read = () => {
    const out = { enabled: enabledEl ? enabledEl.checked : true };
    for (const [k, f] of Object.entries(ch.fields)) out[f] = inputs[k]?.value.trim() || "";
    return out;
  };
  /** @type {ReturnType<typeof setTimeout> | null} */ let autoSaveTimer = null;
  ch.cancelAutoSave = () => { if (autoSaveTimer != null) clearTimeout(autoSaveTimer); autoSaveTimer = null; };
  const save = (showNotice = false) => {
    ch.cancelAutoSave();
    if (!dirtyFields[prefix].size) return;
    if (fieldsLoaded[prefix]) updateChip(prefix, ch.read());
    saveDirtyChannel(prefix, ch, ch.read)?.then((ok) => {
      if (!showNotice) return;
      if (ok) showAlertsNote("Saved ✓");
      else showAlertsNote("Couldn't save. Reload the page and try again.", { error: true, ms: 8000 });
    });
  };
  const debouncedSave = (field) => { dirtyFields[prefix].add(field); ch.cancelAutoSave(); autoSaveTimer = setTimeout(() => save(true), 350); };

  /** @type {Map<HTMLElement, ReturnType<typeof setTimeout>>} */ const invalidTimers = new Map();
  const clearInvalid = (el) => {
    if (!el) return;
    const t = invalidTimers.get(el);
    if (t != null) { clearTimeout(t); invalidTimers.delete(el); }
    el.classList.remove("is-invalid");
  };
  ch.clearInvalid = () => { for (const el of Object.values(inputs)) clearInvalid(el); };

  for (const [key, field] of Object.entries(ch.fields)) {
    const input = inputs[key];
    input?.addEventListener("input", () => { clearInvalid(input); debouncedSave(field); });
    input?.addEventListener("change", () => { dirtyFields[prefix].add(field); save(true); });
    input?.addEventListener("blur", () => { if (dirtyFields[prefix].size) save(false); });
  }
  enabledEl?.addEventListener("change", () => { dirtyFields[prefix].add("enabled"); save(true); });

  const tokenEl = inputs.token, eyeBtn = q("token-eye");
  if (tokenEl && !canMask) tokenEl.type = "password";
  ch.maskToken = () => {
    if (!tokenEl) return;
    if (canMask) tokenEl.classList.add("metagent-is-masked"); else tokenEl.type = "password";
    eyeBtn?.classList.remove("is-revealed");
    eyeBtn?.setAttribute("aria-pressed", "false");
  };
  eyeBtn?.addEventListener("click", () => {
    const reveal = canMask ? tokenEl.classList.contains("metagent-is-masked") : tokenEl.type === "password";
    if (canMask) tokenEl.classList.toggle("metagent-is-masked", !reveal); else tokenEl.type = reveal ? "text" : "password";
    eyeBtn.classList.toggle("is-revealed", reveal);
    eyeBtn.setAttribute("aria-pressed", reveal ? "true" : "false");
  });

  overlayEl.querySelectorAll(`#metagent-notif-pane-${ch.id} .metagent-notif-seg [data-view]`).forEach((btn) =>
    btn.addEventListener("click", () => setView(overlayEl, prefix, btn.dataset.view)));
  overlayEl.querySelectorAll(`[data-open-guide="${prefix}"]`).forEach((btn) =>
    btn.addEventListener("click", () => setView(overlayEl, prefix, "guide")));
  setView(overlayEl, prefix, views[prefix]);

  const testBtn = /** @type {HTMLButtonElement | null} */ (overlayEl.querySelector(`#metagent-btn-test-${ch.id}`));
  let testing = false;
  testBtn?.addEventListener("click", () => {
    if (testing) return;
    const values = ch.read(), problem = ch.check(values);
    if (problem) {
      showAlertsNote(problem.error, { error: true, ms: 4000 });
      const target = inputs[problem.key];
      if (target) {
        target.focus();
        clearInvalid(target);
        target.classList.add("is-invalid");
        invalidTimers.set(target, setTimeout(() => { target.classList.remove("is-invalid"); invalidTimers.delete(target); }, 2000));
      }
      return;
    }
    testing = true;
    const allowedP = requestData(DATA.auth);
    if (testBtn) testBtn.disabled = true;
    save(true);
    flashTestButton(ch.id, "Sending…", ch.sendingMs);
    allowedP.then((ok) => {
      if (!ok) return { ok: false, error: "Firefox needs your OK to send the bot token" };
      updateChip(prefix, ch.read());
      return ch.test(values);
    }).then(
      (res) => {
        if (res?.ok) { flashTestButton(ch.id, "Delivered ✓"); return; }
        showAlertsNote(`${ch.label}: ${res?.error || `Unknown ${ch.label} Error`}`, { error: true, ms: 8000 });
        flashTestButton(ch.id, "Failed ✕");
      },
      (err) => {
        showAlertsNote(`${ch.label}: ${err?.message || "No answer from MetAgent's background"}`, { error: true, ms: 8000 });
        flashTestButton(ch.id, "Failed ✕");
      }
    ).finally(() => { testing = false; if (testBtn) testBtn.disabled = false; });
  });
}

function buildNotificationsWindow(overlayEl) {
  overlayEl.append(notificationsWindowCard());
  fieldsLoaded = { tg: false, dc: false };
  dirtyFields = { tg: new Set(), dc: new Set() };
  const title = overlayEl.querySelector("#metagent-notif-title");
  activeSwitchTab = (name) => {
    const id = NOTIF_SECTIONS.some((s) => s.id === name) ? name : "telegram";
    for (const ch of Object.values(CHANNELS)) { ch.maskToken?.(); ch.clearInvalid?.(); }
    for (const s of NOTIF_SECTIONS) {
      const on = s.id === id, pane = overlayEl.querySelector(`#metagent-notif-pane-${s.id}`);
      pane?.classList.toggle("is-hidden", !on);
      if (on && pane) pane.scrollTop = 0;
      if (on && title) title.textContent = s.title;
    }
    state.notificationsActiveTab = id;
    if (state.isNotificationsOpen) loadSection(id);
  };
  wireChannel(overlayEl, "tg");
  wireChannel(overlayEl, "dc");
  overlayEl.querySelector("#metagent-btn-clear-watchlist")?.addEventListener("click", () => watchlist.clear());
  return overlayEl.querySelector("#metagent-notifications-card");
}

function loadChannel(prefix) {
  const ch = CHANNELS[prefix];
  return ch.get().then((res) => {
    const edited = dirtyFields[prefix];
    for (const [key, field] of Object.entries(ch.fields)) {
      if (edited.has(field)) continue;
      const input = /** @type {HTMLInputElement | null} */ ($(`metagent-${prefix}-${key}`));
      if (input && input.value !== res[field]) input.value = res[field];
    }
    if (!edited.has("enabled")) {
      const enabledInput = /** @type {HTMLInputElement | null} */ ($(`metagent-${prefix}-enabled`));
      if (enabledInput && enabledInput.checked !== res.enabled) enabledInput.checked = res.enabled;
    }
    if (res.fromStorage) fieldsLoaded[prefix] = true;
    updateChip(prefix, ch.read ? ch.read() : res);
  });
}

const prefixOfTab = (id) => (id === "telegram" ? "tg" : id === "discord" ? "dc" : null);
function loadSection(id) {
  if (id === "watchlist") { watchlist.load().then(renderWatchlist); return; }
  const prefix = prefixOfTab(id);
  if (prefix) loadChannel(prefix);
}

/** @type {(() => void) | null} */ let unwatchList = null;
/** @type {(() => void) | null} */ let unwatchChannels = null;

export function mountNotifications(container, tab) {
  buildNotificationsWindow(container);
  state.isNotificationsOpen = true;
  activeSwitchTab?.((typeof tab === "string" ? tab : null) || state.notificationsActiveTab || "telegram");
  unwatchList?.();
  unwatchList = watchlist.watch((list) => { if (state.isNotificationsOpen) renderWatchlist(list); });
  unwatchChannels?.();
  if (extApi?.storage?.onChanged?.addListener) {
    /** @param {Record<string, any>} changes @param {string} area */
    const onStorageChange = (changes, area) => {
      if (area !== "local" || !state.isNotificationsOpen) return;
      if (state.notificationsActiveTab === "telegram" && TELEGRAM_KEYS.some((k) => k in changes)) loadChannel("tg");
      if (state.notificationsActiveTab === "discord" && DISCORD_KEYS.some((k) => k in changes)) loadChannel("dc");
    };
    extApi.storage.onChanged.addListener(onStorageChange);
    unwatchChannels = () => extApi?.storage?.onChanged?.removeListener?.(onStorageChange);
  }
}

export function showNotifications(tab) {
  state.isNotificationsOpen = true;
  if (typeof tab === "string") activeSwitchTab?.(tab);
  else loadSection(state.notificationsActiveTab || "telegram");
}

export function hideNotifications() {
  if (!state.isNotificationsOpen) return;
  state.isNotificationsOpen = false;
  for (const [prefix, ch] of Object.entries(CHANNELS)) {
    ch.cancelAutoSave?.();
    if (ch.read) saveDirtyChannel(prefix, ch, ch.read);
    ch.maskToken?.();
    ch.clearInvalid?.();
  }
}
