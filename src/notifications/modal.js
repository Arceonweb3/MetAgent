/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: controller
   Wires the controls of the 3-pane window (Telegram setup, watchlist,
   guide; markup in markup.js) and runs its lifecycle.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {
const html = MetAgent.html;

// Telegram connection chip in the setup card
MetAgent.updateTgStatusChip = function(token, chatid, enabled) {
  const chip = MetAgent.$("metagent-tg-status-chip");
  if (!chip) return;
  const [cls, text] = enabled === false ? ["is-disabled", "Disabled"]
    : (token && chatid) ? ["is-active", "Active ✓"]
    : ["is-setup", "Setup Required"];
  chip.className = `metagent-permission-chip ${cls}`;
  MetAgent.setHtml(chip, html`
    <span class="metagent-chip-content">
      <span class="metagent-chip-dot"></span>
      <span>${text}</span>
    </span>
  `);
};

// Shows a short result label on the Test Telegram button, then restores it
MetAgent.flashTestTelegramButton = function(label, ms = 2500) {
  MetAgent.flashLabel(MetAgent.$("metagent-btn-test-telegram"), label, ms);
};

// The footer note of the alerts window: "Saved automatically ✓" at rest, a short confirmation after a
// save, or a Telegram problem (why a test failed, missing credentials) for a few seconds
const SAVED_NOTE = "Saved automatically ✓";
let noteTimer = null;
let errorUntil = 0; // a problem stays readable until then
MetAgent.showTelegramNote = function(text, { error = false, ms = 1500 } = {}) {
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

// Fills the alerts window's overlay (created by MetAgent.overlayWindow) and returns its card
// True once the Telegram fields show what storage holds. A new window starts with empty fields, so
// until then closing must not save them: that would overwrite the stored token and chat id.
let tgFieldsLoaded = false;

function buildNotificationsWindow(overlayEl) {
  overlayEl.replaceChildren(MetAgent.notificationsWindowCard());
  tgFieldsLoaded = false;

  // Close button
  overlayEl.querySelector("#metagent-close-notifications")?.addEventListener("click", () => MetAgent.closeNotificationsModal());

  // Segmented Tabs switching
  const tabChannels = overlayEl.querySelector("#metagent-tab-btn-channels");
  const tabWatchlist = overlayEl.querySelector("#metagent-tab-btn-watchlist");
  const tabGuide = overlayEl.querySelector("#metagent-tab-btn-guide");
  const paneChannels = overlayEl.querySelector("#metagent-notif-pane-channels");
  const paneWatchlist = overlayEl.querySelector("#metagent-notif-pane-watchlist");
  const paneGuide = overlayEl.querySelector("#metagent-notif-pane-guide");

  MetAgent.switchNotifTab = function(tabName) {
    [tabChannels, tabWatchlist, tabGuide].forEach(t => t?.classList.remove("active"));
    [paneChannels, paneWatchlist, paneGuide].forEach(p => p?.classList.add("is-hidden"));

    if (tabName === "watchlist") {
      tabWatchlist?.classList.add("active");
      paneWatchlist?.classList.remove("is-hidden");
      MetAgent.state.notificationsActiveTab = "watchlist";
    } else if (tabName === "guide") {
      tabGuide?.classList.add("active");
      paneGuide?.classList.remove("is-hidden");
      MetAgent.state.notificationsActiveTab = "guide";
    } else {
      tabChannels?.classList.add("active");
      paneChannels?.classList.remove("is-hidden");
      MetAgent.state.notificationsActiveTab = "channels";
    }
  };

  tabChannels?.addEventListener("click", () => MetAgent.switchNotifTab("channels"));
  tabWatchlist?.addEventListener("click", () => MetAgent.switchNotifTab("watchlist"));
  tabGuide?.addEventListener("click", () => MetAgent.switchNotifTab("guide"));

  // In-card tutorial shortcut
  overlayEl.querySelector("#metagent-guide-toggle")?.addEventListener("click", () => MetAgent.switchNotifTab("guide"));

  // Live Auto-Save helper
  let autoSaveTimer = null;
  const updateTgStatusChip = MetAgent.updateTgStatusChip;

  const triggerAutoSave = (showNotice = false) => {
    clearTimeout(autoSaveTimer);
    const tokenInput = MetAgent.$("metagent-tg-token");
    const chatInput = MetAgent.$("metagent-tg-chatid");
    const enabledInput = MetAgent.$("metagent-tg-enabled");

    if (!tokenInput || !chatInput) return;

    const token = tokenInput.value.trim();
    const chatid = chatInput.value.trim();
    const isEnabled = enabledInput ? enabledInput.checked : true;

    updateTgStatusChip(token, chatid, isEnabled);

    MetAgent.saveNotificationSettings({ token, chatId: chatid, enabled: isEnabled }).then((ok) => {
      if (!showNotice) return;
      if (ok) MetAgent.showTelegramNote("Saved ✓");
      else MetAgent.showTelegramNote("Couldn't save. Reload the page and try again.", { error: true, ms: 8000 });
    });
  };

  const debouncedAutoSave = () => {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => triggerAutoSave(true), 350);
  };

  const tokenInputEl = overlayEl.querySelector("#metagent-tg-token");
  const chatInputEl = overlayEl.querySelector("#metagent-tg-chatid");
  const enabledInputEl = overlayEl.querySelector("#metagent-tg-enabled");
  const eyeBtn = overlayEl.querySelector("#metagent-tg-token-eye");

  // The token field is a text field masked with CSS: a password field makes the browser offer to
  // save the token as a password. A browser without -webkit-text-security gets the password field
  // back, so the token is never shown unmasked.
  const canMask = typeof CSS !== "undefined" && !!CSS.supports?.("-webkit-text-security", "disc");
  if (tokenInputEl && !canMask) tokenInputEl.type = "password";
  const tokenHidden = () => (canMask ? tokenInputEl.classList.contains("metagent-is-masked") : tokenInputEl.type === "password");

  // Show/hide Telegram token toggle
  eyeBtn?.addEventListener("click", () => {
    if (!tokenInputEl) return;
    const reveal = tokenHidden();
    if (canMask) tokenInputEl.classList.toggle("metagent-is-masked", !reveal);
    else tokenInputEl.type = reveal ? "text" : "password";
    eyeBtn.classList.toggle("is-revealed", reveal);
  });

  tokenInputEl?.addEventListener("input", debouncedAutoSave);
  tokenInputEl?.addEventListener("change", () => triggerAutoSave(true));
  tokenInputEl?.addEventListener("blur", () => triggerAutoSave(false));
  chatInputEl?.addEventListener("input", debouncedAutoSave);
  chatInputEl?.addEventListener("change", () => triggerAutoSave(true));
  chatInputEl?.addEventListener("blur", () => triggerAutoSave(false));
  enabledInputEl?.addEventListener("change", () => triggerAutoSave(true));

  // Done button (closing saves the settings)
  overlayEl.querySelector("#metagent-btn-save-notifications")?.addEventListener("click", MetAgent.closeNotificationsModal);

  // Test Telegram button
  overlayEl.querySelector("#metagent-btn-test-telegram")?.addEventListener("click", () => {
    const tgToken = MetAgent.$("metagent-tg-token")?.value.trim();
    const tgChat = MetAgent.$("metagent-tg-chatid")?.value.trim();

    if (!tgToken || !tgChat) {
      MetAgent.showTelegramNote(`Enter the ${!tgToken ? "bot token" : "chat ID"} first.`, { error: true, ms: 4000 });
      const targetInput = !tgToken ? MetAgent.$("metagent-tg-token") : MetAgent.$("metagent-tg-chatid");
      if (targetInput) {
        targetInput.focus();
        targetInput.classList.add("is-invalid");
        setTimeout(() => targetInput.classList.remove("is-invalid"), 2000);
      }
      return;
    }

    triggerAutoSave(true);

    MetAgent.tell({ type: MetAgent.MSG.TEST_TELEGRAM, tgToken, tgChat });
    MetAgent.flashTestTelegramButton("Sending…", 10000);
  });

  // Clear Watchlist button
  overlayEl.querySelector("#metagent-btn-clear-watchlist")?.addEventListener("click", () => MetAgent.watchlist.clear());

  return overlayEl.querySelector("#metagent-notifications-card");
}

// Load saved notifications data when opening
MetAgent.loadNotificationsData = function() {
  MetAgent.getNotificationSettings().then((res) => {
    const tokenInput = MetAgent.$("metagent-tg-token");
    const chatInput = MetAgent.$("metagent-tg-chatid");
    const enabledInput = MetAgent.$("metagent-tg-enabled");

    if (tokenInput) tokenInput.value = res.token;
    if (chatInput) chatInput.value = res.chatId;
    if (enabledInput) enabledInput.checked = res.enabled;
    // A failed read showed the defaults, not what is stored: still not safe to save on close
    if (res.fromStorage) tgFieldsLoaded = true;

    MetAgent.updateTgStatusChip(res.token, res.chatId, res.enabled);
  });
  MetAgent.watchlist.load().then(MetAgent.renderWatchlist);
};

const notificationsWindow = MetAgent.overlayWindow({
  id: "metagent-notifications-overlay",
  flag: "isNotificationsOpen",
  label: "Telegram Alerts & Watchlist",
  returnFocus: "#metagent-btn-notifications",
  build: buildNotificationsWindow,
  onOpen(_, tab) {
    MetAgent.loadNotificationsData();
    MetAgent.switchNotifTab((typeof tab === "string" ? tab : null) || MetAgent.state.notificationsActiveTab || "channels");
  },
  // Closing saves what is in the Telegram fields (the autosave may not have run yet), once they hold
  // the stored values
  onClose() {
    if (!tgFieldsLoaded) return;
    const tokenInput = MetAgent.$("metagent-tg-token");
    const chatInput = MetAgent.$("metagent-tg-chatid");
    const enabledInput = MetAgent.$("metagent-tg-enabled");
    if (tokenInput && chatInput) {
      MetAgent.saveNotificationSettings({
        token: tokenInput.value.trim(),
        chatId: chatInput.value.trim(),
        enabled: enabledInput ? enabledInput.checked : true,
      });
    }
  },
});

MetAgent.createNotificationsModal = () => notificationsWindow.create();
MetAgent.closeNotificationsModal = () => notificationsWindow.close();
MetAgent.toggleNotificationsModal = (tab) => notificationsWindow.toggle(tab);
})();
