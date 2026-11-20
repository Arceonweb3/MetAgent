/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: controller
   Wires the window (markup in markup.js): the section nav (Telegram,
   Discord, Watchlist), each channel's Setup | How to switch, and
   one set of channel controls (autosave, status chip, masked token,
   Test button) used by both channels. Runs the window's lifecycle.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {
const html = MetAgent.html;
const SECTIONS = MetAgent.NOTIF_SECTIONS;

// The two channels. `fields` maps an input (id `metagent-<prefix>-<key>`) to its settings field.
// `check` names the first field a Test can't go without (empty or the wrong shape).
const CHANNELS = {
  tg: {
    id: "telegram",
    fields: { token: "token", chatid: "chatId" },
    get: () => MetAgent.getNotificationSettings(),
    save: (s) => MetAgent.saveNotificationSettings(s),
    configured: (s) => !!(s.token && s.chatId),
    check(s) {
      if (!s.token) return { key: "token", error: "Enter the bot token first." };
      if (!s.chatId) return { key: "chatid", error: "Enter the chat ID first." };
      return null;
    },
    test: (s) => MetAgent.tell({ type: MetAgent.MSG.TEST_TELEGRAM, tgToken: s.token, tgChat: s.chatId }),
    sendingMs: 10000,
  },
  dc: {
    id: "discord",
    fields: { token: "token", userid: "userId" },
    get: () => MetAgent.getDiscordSettings(),
    save: (s) => MetAgent.saveDiscordSettings(s),
    configured: (s) => MetAgent.isDiscordBotToken(s.token) && MetAgent.isDiscordSnowflake(s.userId),
    check(s) {
      if (!s.token) return { key: "token", error: "Enter the bot token first." };
      if (!MetAgent.isDiscordBotToken(s.token)) return { key: "token", error: "That isn't a Discord bot token. Copy it again from the Bot page." };
      if (!s.userId) return { key: "userid", error: "Enter your user ID first." };
      if (!MetAgent.isDiscordSnowflake(s.userId)) return { key: "userid", error: "Your user ID is 17–20 digits." };
      return null;
    },
    test: (s) => MetAgent.tell({ type: MetAgent.MSG.TEST_DISCORD, dcToken: s.token, dcUserId: s.userId }),
    sendingMs: 25000, // the first test of a bot also logs it in to Discord's Gateway
  },
};

// A channel's connection chip
function updateChip(prefix, settings) {
  const chip = MetAgent.$(`metagent-${prefix}-status-chip`);
  if (!chip) return;
  const [cls, text] = settings.enabled === false ? ["is-disabled", "Disabled"]
    : CHANNELS[prefix].configured(settings) ? ["is-active", "Active ✓"]
    : ["is-setup", "Setup Required"];
  chip.className = `metagent-permission-chip ${cls}`;
  MetAgent.setHtml(chip, html`
    <span class="metagent-chip-content">
      <span class="metagent-chip-dot"></span>
      <span>${text}</span>
    </span>
  `);
}

// Shows a short result label on a channel's Test button ("telegram" | "discord"), then restores it
MetAgent.flashTestButton = function(channel, label, ms = 2500) {
  MetAgent.flashLabel(MetAgent.$(`metagent-btn-test-${channel}`), label, ms);
};

// The footer note of the alerts window: "Saved automatically ✓" at rest, a short confirmation after a
// save, or a channel problem (why a test failed, missing credentials) for a few seconds
const SAVED_NOTE = "Saved automatically ✓";
let noteTimer = null;
let errorUntil = 0; // a problem stays readable until then
MetAgent.showAlertsNote = function(text, { error = false, ms = 1500 } = {}) {
  const note = MetAgent.$("metagent-autosave-indicator");
  if (!note) return;
  // A save confirmation never covers a problem still on screen (pressing Test saves the typed
  // token too, and that save finishes after the "Enter the chat ID first." note is shown)
  if (!error && Date.now() < errorUntil) return;
  errorUntil = error ? Date.now() + ms : 0;
  const paint = (t, isError) => {
    note.classList.toggle("is-error", isError);
    MetAgent.setHtml(note, html`<span class="metagent-autosave-dot"></span><span>${t}</span>`);
  };
  clearTimeout(noteTimer);
  paint(text, error);
  noteTimer = setTimeout(() => paint(SAVED_NOTE, false), ms);
};

// True once a channel's fields show what storage holds. A new window starts with empty fields, so
// until then closing must not save them: that would overwrite the stored token and id.
let fieldsLoaded = { tg: false, dc: false };
// Setup or How to, per channel (kept while the page is open)
const views = { tg: "setup", dc: "setup" };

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

// Wires one channel's controls; sets CHANNELS[prefix].read (the fields' current values)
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

  let autoSaveTimer = null;
  const save = (showNotice = false) => {
    clearTimeout(autoSaveTimer);
    const values = ch.read();
    updateChip(prefix, values);
    ch.save(values).then((ok) => {
      if (!showNotice) return;
      if (ok) MetAgent.showAlertsNote("Saved ✓");
      else MetAgent.showAlertsNote("Couldn't save. Reload the page and try again.", { error: true, ms: 8000 });
    });
  };
  const debouncedSave = () => {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => save(true), 350);
  };

  for (const input of Object.values(inputs)) {
    input?.addEventListener("input", debouncedSave);
    input?.addEventListener("change", () => save(true));
    input?.addEventListener("blur", () => save(false));
  }
  enabledEl?.addEventListener("change", () => save(true));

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
      MetAgent.showAlertsNote(problem.error, { error: true, ms: 4000 });
      const target = inputs[problem.key];
      if (target) {
        target.focus();
        target.classList.add("is-invalid");
        setTimeout(() => target.classList.remove("is-invalid"), 2000);
      }
      return;
    }
    save(true);
    ch.test(values);
    MetAgent.flashTestButton(ch.id, "Sending…", ch.sendingMs);
  });
}

// Fills the alerts window's overlay (created by MetAgent.overlayWindow) and returns its card
function buildNotificationsWindow(overlayEl) {
  overlayEl.replaceChildren(MetAgent.notificationsWindowCard());
  fieldsLoaded = { tg: false, dc: false };

  overlayEl.querySelector("#metagent-close-notifications")?.addEventListener("click", () => MetAgent.closeNotificationsModal());
  // Done (closing saves the settings)
  overlayEl.querySelector("#metagent-btn-save-notifications")?.addEventListener("click", MetAgent.closeNotificationsModal);

  // Sections. Older names still open the right place: "channels" (Telegram), "guide" (Telegram's How to).
  const title = overlayEl.querySelector("#metagent-notif-title");
  MetAgent.switchNotifTab = function(name) {
    let id = name === "channels" || name === "guide" ? "telegram" : name;
    if (!SECTIONS.some((s) => s.id === id)) id = "telegram";
    for (const s of SECTIONS) {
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
    if (name === "guide") setView(overlayEl, "tg", "guide");
    MetAgent.state.notificationsActiveTab = id;
  };

  const tablist = overlayEl.querySelector(".metagent-sw-tabs");
  tablist?.querySelectorAll("[data-section]").forEach((tab) =>
    tab.addEventListener("click", () => MetAgent.switchNotifTab(tab.dataset.section)));
  // Arrow keys, Home and End move between sections (like Settings)
  tablist?.addEventListener("keydown", (e) => {
    const moves = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    if (!moves[e.key] && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const index = SECTIONS.findIndex((s) => s.id === MetAgent.state.notificationsActiveTab);
    let next = index + (moves[e.key] || 0);
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = SECTIONS.length - 1;
    next = (next + SECTIONS.length) % SECTIONS.length;
    MetAgent.switchNotifTab(SECTIONS[next].id);
    overlayEl.querySelector(`#metagent-notif-tab-${SECTIONS[next].id}`)?.focus();
  });

  wireChannel(overlayEl, "tg");
  wireChannel(overlayEl, "dc");

  overlayEl.querySelector("#metagent-btn-clear-watchlist")?.addEventListener("click", () => MetAgent.watchlist.clear());

  return overlayEl.querySelector("#metagent-notifications-card");
}

// Loads both channels' saved settings and the watchlist into an open window
MetAgent.loadNotificationsData = function() {
  for (const [prefix, ch] of Object.entries(CHANNELS)) {
    ch.get().then((res) => {
      for (const [key, field] of Object.entries(ch.fields)) {
        const input = MetAgent.$(`metagent-${prefix}-${key}`);
        if (input) input.value = res[field];
      }
      const enabledInput = MetAgent.$(`metagent-${prefix}-enabled`);
      if (enabledInput) enabledInput.checked = res.enabled;
      // A failed read showed the defaults, not what is stored: still not safe to save on close
      if (res.fromStorage) fieldsLoaded[prefix] = true;
      updateChip(prefix, res);
    });
  }
  MetAgent.watchlist.load().then(MetAgent.renderWatchlist);
};

const notificationsWindow = MetAgent.overlayWindow({
  id: "metagent-notifications-overlay",
  flag: "isNotificationsOpen",
  label: "Alerts & Watchlist",
  returnFocus: "#metagent-btn-notifications",
  build: buildNotificationsWindow,
  onOpen(_, tab) {
    MetAgent.loadNotificationsData();
    MetAgent.switchNotifTab((typeof tab === "string" ? tab : null) || MetAgent.state.notificationsActiveTab || "telegram");
  },
  initialFocus: (card) => card.querySelector(".metagent-sw-tab.active"),
  // Closing saves what is in each channel's fields (the autosave may not have run yet), once they
  // hold the stored values
  onClose() {
    for (const [prefix, ch] of Object.entries(CHANNELS)) {
      if (fieldsLoaded[prefix] && ch.read) ch.save(ch.read());
    }
  },
});

MetAgent.createNotificationsModal = () => notificationsWindow.create();
MetAgent.closeNotificationsModal = () => notificationsWindow.close();
MetAgent.toggleNotificationsModal = (tab) => notificationsWindow.toggle(tab);
})();
