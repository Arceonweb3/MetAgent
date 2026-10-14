/* ──────────────────────────────────────────────────────────────
   MetAgent — Telegram Notifications Modal View & Controller
   Renders the 3-pane modal (Telegram Setup, Watchlist, Setup Guide),
   wires interactive controls, and coordinates modal lifecycle.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.createNotificationsModal = function() {
  const existing = document.getElementById("metagent-notifications-overlay");
  if (existing) existing.remove();

  const overlayEl = document.createElement("div");
  overlayEl.id = "metagent-notifications-overlay";
  overlayEl.className = "metagent-modal-overlay";
  overlayEl.style.display = "none";

  overlayEl.innerHTML = `
    <div class="metagent-modal-card metagent-notifications-card" id="metagent-notifications-card">
      <!-- Modal Header -->
      <div class="metagent-modal-header">
        <div class="metagent-modal-title-wrap">
          <div class="metagent-modal-icon-badge">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
            </svg>
          </div>
          <div>
            <div class="metagent-modal-title">Telegram Alerts &amp; Watchlist</div>
            <div class="metagent-modal-subtitle">Instant Meteora pool alerts sent to your phone</div>
          </div>
        </div>
        <button class="metagent-btn-icon metagent-modal-close-btn" id="metagent-close-notifications" title="Close Notifications">
          <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
            <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      </div>

      <!-- Segmented Navigation Pills -->
      <div class="metagent-notif-nav">
        <button class="metagent-notif-tab active" id="metagent-tab-btn-channels" type="button">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
          </svg>
          Telegram Setup
        </button>
        <button class="metagent-notif-tab" id="metagent-tab-btn-watchlist" type="button">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
          Watchlist
          <span class="metagent-notif-count-badge" id="metagent-notif-tab-badge">0</span>
        </button>
        <button class="metagent-notif-tab" id="metagent-tab-btn-guide" type="button">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
          </svg>
          How to setup
        </button>
      </div>

      <!-- Modal Body -->
      <div class="metagent-notif-body">
        
        <!-- PANE 1: Telegram Settings -->
        <div class="metagent-notif-pane" id="metagent-notif-pane-channels">
          <div class="metagent-channel-card">
            <!-- Channel Header -->
            <div class="metagent-channel-header">
              <div class="metagent-channel-info">
                <div class="metagent-channel-icon is-telegram">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
                  </svg>
                </div>
                <div>
                  <div class="metagent-channel-title">Telegram Mobile Alerts</div>
                  <div class="metagent-channel-subtitle">Push notifications sent straight to your Telegram app</div>
                </div>
              </div>
              <div class="metagent-channel-header-right">
                <div id="metagent-tg-status-chip" class="metagent-permission-chip is-setup">
                  <span class="metagent-chip-dot"></span>
                  <span class="metagent-chip-text">Setup Required</span>
                </div>
                <label class="metagent-switch" title="Toggle Telegram alerts">
                  <input type="checkbox" id="metagent-tg-enabled" class="metagent-switch-input" checked />
                  <span class="metagent-switch-track"><span class="metagent-switch-thumb"></span></span>
                </label>
              </div>
            </div>

            <!-- Double-Bezel Credential Inputs -->
            <div class="metagent-inputs-container">
              <!-- Bot Token Input -->
              <div class="metagent-input-group">
                <div class="metagent-input-label-row">
                  <span class="metagent-input-label">Bot Token</span>
                  <button class="metagent-guide-link-btn" id="metagent-guide-toggle" type="button" title="View BotFather instructions">
                    <span>From @BotFather</span>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M7 17l9.2-9.2M17 17V8H8"/>
                    </svg>
                  </button>
                </div>
                <div class="metagent-input-wrap">
                  <div class="metagent-input-icon">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>
                    </svg>
                  </div>
                  <input type="password" id="metagent-tg-token" class="metagent-input-field" placeholder="e.g. 7123456789:AAH_…" autocomplete="off" spellcheck="false" />
                  <button class="metagent-input-eye-btn" id="metagent-tg-token-eye" type="button" title="Toggle token visibility">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                      <circle cx="12" cy="12" r="3"></circle>
                    </svg>
                  </button>
                </div>
              </div>

              <!-- Chat ID Input -->
              <div class="metagent-input-group">
                <div class="metagent-input-label-row">
                  <span class="metagent-input-label">Your Chat ID</span>
                  <a href="https://t.me/userinfobot" target="_blank" class="metagent-guide-link-btn" title="Open @userinfobot in Telegram">
                    <span>From @userinfobot</span>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M7 17l9.2-9.2M17 17V8H8"/>
                    </svg>
                  </a>
                </div>
                <div class="metagent-input-wrap">
                  <div class="metagent-input-icon">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                    </svg>
                  </div>
                  <input type="text" id="metagent-tg-chatid" class="metagent-input-field" placeholder="e.g. 5113531167" autocomplete="off" spellcheck="false" />
                </div>
              </div>
            </div>

            <!-- Action Strip: Auto-save status + Test Button -->
            <div class="metagent-channel-actions">
              <span class="metagent-sync-badge">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                </svg>
                <span>Auto-saves locally</span>
              </span>
              <button class="metagent-channel-test-btn is-telegram" id="metagent-btn-test-telegram" type="button" title="Send a test ping to verify your bot">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
                </svg>
                <span>Test Telegram</span>
              </button>
            </div>
          </div>
        </div>

        <!-- PANE 2: Active Watchlist -->
        <div class="metagent-notif-pane is-hidden" id="metagent-notif-pane-watchlist">
          <div class="metagent-watchlist-header">
            <span class="metagent-watchlist-title" id="metagent-watchlist-header-text">Active Watchlist</span>
            <button class="metagent-watchlist-clear-btn" id="metagent-btn-clear-watchlist" type="button" title="Clear all watchlist items">Clear All</button>
          </div>
          <div id="metagent-pending-notifs-list" style="display: flex; flex-direction: column; gap: 7px;">
            <!-- Pending items rendered here -->
          </div>
        </div>

        <!-- PANE 3: How to setup -->
        <div class="metagent-notif-pane is-hidden" id="metagent-notif-pane-guide">
          <div class="metagent-guide-card">
            <div class="metagent-guide-card-header">
              <div class="metagent-channel-icon is-telegram">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z"/>
                </svg>
              </div>
              <div>
                <div class="metagent-guide-card-title">Setup Telegram Bot in 60 Seconds</div>
                <div class="metagent-guide-card-subtitle">Get instant Meteora notifications on your phone</div>
              </div>
            </div>

            <div class="metagent-guide-steps">
              <div class="metagent-guide-step-row">
                <span class="metagent-guide-num">1</span>
                <div>Open <a href="https://t.me/BotFather" target="_blank" class="metagent-input-helper-link"><b>@BotFather</b> ↗</a> on Telegram, send <code>/newbot</code>, choose a display name &amp; username, then copy your <b>API Token</b>.</div>
              </div>
              <div class="metagent-guide-step-row">
                <span class="metagent-guide-num">2</span>
                <div>Open <a href="https://t.me/userinfobot" target="_blank" class="metagent-input-helper-link"><b>@userinfobot</b> ↗</a> on Telegram and send any message to get your numerical <b>Chat ID</b>.</div>
              </div>
              <div class="metagent-guide-step-row">
                <span class="metagent-guide-num">3</span>
                <div><b>Start your bot:</b> Search your new bot in Telegram and tap <b>/start</b> so Telegram allows it to message you.</div>
              </div>
              <div class="metagent-guide-step-row">
                <span class="metagent-guide-num">4</span>
                <div>Paste your Token &amp; Chat ID into the <b>Telegram Setup</b> tab and tap <b>Test Telegram</b> to verify!</div>
              </div>
            </div>
          </div>
        </div>

      </div>

      <!-- Modal Footer -->
      <div class="metagent-modal-footer">
        <div class="metagent-autosave-tag" id="metagent-autosave-indicator">
          <span class="metagent-autosave-dot"></span>
          <span>Saved automatically ✓</span>
        </div>
        <button class="metagent-btn-done" id="metagent-btn-save-notifications" type="button">
          Done
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlayEl);
  MetAgent.state.notificationsOverlayEl = overlayEl;

  // Backdrop click to close
  overlayEl.addEventListener("click", (e) => {
    if (e.target === overlayEl) MetAgent.closeNotificationsModal();
  });

  // Return / close button
  overlayEl.querySelector("#metagent-close-notifications")?.addEventListener("click", MetAgent.closeNotificationsModal);

  // Close on Escape key
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && MetAgent.state.isNotificationsOpen) {
      MetAgent.closeNotificationsModal();
    }
  });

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
  const updateTgStatusChip = (token, chatid, enabled) => {
    const chip = document.getElementById("metagent-tg-status-chip");
    if (!chip) return;
    if (enabled === false) {
      chip.className = "metagent-permission-chip is-disabled";
      chip.innerHTML = `
        <span class="metagent-chip-dot"></span>
        <span class="metagent-chip-text">Disabled</span>
      `;
    } else if (token && chatid) {
      chip.className = "metagent-permission-chip is-active";
      chip.innerHTML = `
        <span class="metagent-chip-dot"></span>
        <span class="metagent-chip-text">Active ✓</span>
      `;
    } else {
      chip.className = "metagent-permission-chip is-setup";
      chip.innerHTML = `
        <span class="metagent-chip-dot"></span>
        <span class="metagent-chip-text">Setup Required</span>
      `;
    }
  };

  const triggerAutoSave = (showNotice = false) => {
    clearTimeout(autoSaveTimer);
    const tokenInput = document.getElementById("metagent-tg-token");
    const chatInput = document.getElementById("metagent-tg-chatid");
    const enabledInput = document.getElementById("metagent-tg-enabled");

    if (!tokenInput || !chatInput) return;

    const token = tokenInput.value.trim();
    const chatid = chatInput.value.trim();
    const isEnabled = enabledInput ? enabledInput.checked : true;

    updateTgStatusChip(token, chatid, isEnabled);

    MetAgent.saveNotificationSettings({
      tgToken: token,
      tgChatId: chatid,
      tgEnabled: isEnabled
    }, () => {
      if (showNotice) {
        const ind = document.getElementById("metagent-autosave-indicator");
        if (ind) {
          ind.innerHTML = `<span class="metagent-autosave-dot"></span><span>Saved ✓</span>`;
          setTimeout(() => {
            ind.innerHTML = `<span class="metagent-autosave-dot"></span><span>Saved automatically ✓</span>`;
          }, 1500);
        }
      }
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

  // Show/hide Telegram token toggle
  eyeBtn?.addEventListener("click", () => {
    if (!tokenInputEl) return;
    const isPass = tokenInputEl.type === "password";
    tokenInputEl.type = isPass ? "text" : "password";
    eyeBtn.style.color = isPass ? "#38BDF8" : "#71717A";
  });

  tokenInputEl?.addEventListener("input", debouncedAutoSave);
  tokenInputEl?.addEventListener("change", () => triggerAutoSave(true));
  tokenInputEl?.addEventListener("blur", () => triggerAutoSave(false));
  chatInputEl?.addEventListener("input", debouncedAutoSave);
  chatInputEl?.addEventListener("change", () => triggerAutoSave(true));
  chatInputEl?.addEventListener("blur", () => triggerAutoSave(false));
  enabledInputEl?.addEventListener("change", () => triggerAutoSave(true));

  // Done button
  overlayEl.querySelector("#metagent-btn-save-notifications")?.addEventListener("click", () => {
    triggerAutoSave(false);
    MetAgent.setStatus("Telegram settings saved ✓", "success");
    MetAgent.closeNotificationsModal();
  });

  // Test Telegram button
  overlayEl.querySelector("#metagent-btn-test-telegram")?.addEventListener("click", () => {
    const api = MetAgent.extApi;
    const tgToken = document.getElementById("metagent-tg-token")?.value.trim();
    const tgChat = document.getElementById("metagent-tg-chatid")?.value.trim();
    const btn = document.getElementById("metagent-btn-test-telegram");

    if (!tgToken || !tgChat) {
      MetAgent.setStatus("Enter Telegram token & chat ID", "error");
      const targetInput = !tgToken ? document.getElementById("metagent-tg-token") : document.getElementById("metagent-tg-chatid");
      if (targetInput) {
        targetInput.focus();
        targetInput.style.borderColor = "#EF4444";
        setTimeout(() => { targetInput.style.borderColor = ""; }, 2000);
      }
      return;
    }

    triggerAutoSave(true);

    if (api && api.runtime) {
      api.runtime.sendMessage({ 
        action: "test_telegram_notification",
        tgToken,
        tgChat
      });
      MetAgent.setStatus("Sending Telegram test alert…", "active");
      if (btn) {
        const origHtml = btn.innerHTML;
        btn.textContent = "Sending…";
        setTimeout(() => { btn.innerHTML = origHtml; }, 2000);
      }
    }
  });

  // Clear Watchlist button
  overlayEl.querySelector("#metagent-btn-clear-watchlist")?.addEventListener("click", () => {
    if (MetAgent.clearWatchlist) {
      MetAgent.clearWatchlist();
    }
  });

  return overlayEl;
};

// Load saved notifications data when opening
MetAgent.loadNotificationsData = function() {
  MetAgent.getNotificationSettings((res) => {
    const tokenInput = document.getElementById("metagent-tg-token");
    const chatInput = document.getElementById("metagent-tg-chatid");
    const enabledInput = document.getElementById("metagent-tg-enabled");

    if (tokenInput) tokenInput.value = res.metagent_tg_token || "";
    if (chatInput) chatInput.value = res.metagent_tg_chat_id || "";
    if (enabledInput) enabledInput.checked = res.metagent_tg_enabled !== false;

    // Telegram status chip
    const chip = document.getElementById("metagent-tg-status-chip");
    if (chip) {
      const isEnabled = res.metagent_tg_enabled !== false;
      if (!isEnabled) {
        chip.className = "metagent-permission-chip is-disabled";
        chip.innerHTML = `
          <span class="metagent-chip-dot"></span>
          <span class="metagent-chip-text">Disabled</span>
        `;
      } else if (res.metagent_tg_token && res.metagent_tg_chat_id) {
        chip.className = "metagent-permission-chip is-active";
        chip.innerHTML = `
          <span class="metagent-chip-dot"></span>
          <span class="metagent-chip-text">Active ✓</span>
        `;
      } else {
        chip.className = "metagent-permission-chip is-setup";
        chip.innerHTML = `
          <span class="metagent-chip-dot"></span>
          <span class="metagent-chip-text">Setup Required</span>
        `;
      }
    }

    // Delegate watchlist rendering
    if (MetAgent.renderWatchlist) {
      MetAgent.renderWatchlist(res.metagent_pending_notifs || []);
    }
  });
};

MetAgent.openNotificationsModal = function(tab) {
  const s = MetAgent.state;
  if (s.isFilterMenuOpen && MetAgent.closeFilterModal) MetAgent.closeFilterModal();
  if (s.isSettingsOpen && MetAgent.closeSettingsModal) MetAgent.closeSettingsModal();
  s.isNotificationsOpen = true;

  const overlay = document.getElementById("metagent-notifications-overlay") || MetAgent.createNotificationsModal();
  MetAgent.loadNotificationsData();
  overlay.classList.add("metagent-modal-open");
  overlay.style.display = "flex";

  const targetTab = (typeof tab === "string" ? tab : null) || s.notificationsActiveTab || "channels";
  if (MetAgent.switchNotifTab) MetAgent.switchNotifTab(targetTab);
};

MetAgent.closeNotificationsModal = function() {
  const tokenInput = document.getElementById("metagent-tg-token");
  const chatInput = document.getElementById("metagent-tg-chatid");
  const enabledInput = document.getElementById("metagent-tg-enabled");
  if (tokenInput && chatInput && MetAgent.saveNotificationSettings) {
    MetAgent.saveNotificationSettings({
      tgToken: tokenInput.value.trim(),
      tgChatId: chatInput.value.trim(),
      tgEnabled: enabledInput ? enabledInput.checked : true
    });
  }
  MetAgent.state.isNotificationsOpen = false;
  const overlay = document.getElementById("metagent-notifications-overlay");
  if (overlay) {
    overlay.classList.remove("metagent-modal-open");
    overlay.style.display = "none";
  }
};

MetAgent.toggleNotificationsModal = function(tab) {
  if (MetAgent.state.isNotificationsOpen) {
    MetAgent.closeNotificationsModal();
  } else {
    MetAgent.openNotificationsModal(typeof tab === "string" ? tab : undefined);
  }
};
