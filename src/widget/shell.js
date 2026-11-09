/* ──────────────────────────────────────────────────────────────
   MetAgent — The main window's frame
   Builds the widget (header, status pill, filter / alerts /
   Settings buttons, body with the loading skeleton and the content
   area that src/cards.js fills), keeps the header tooltips in step
   with the hotkeys, and paints the collapsed or expanded look.
   What collapsing *does* (saving it, pausing the scan) is
   MetAgent.setCollapsed in src/scan/controller.js.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  MetAgent.createWidget = function() {
    const root = MetAgent.shadowHost(MetAgent.UI_STYLES.scanner);
    root.querySelectorAll("#metagent-widget").forEach((el) => el.remove());

    const el = document.createElement("div");
    el.id = "metagent-widget";
    el.className = "metagent-root";
    el.innerHTML = `
      <div class="metagent-header" id="metagent-header">
        <div class="metagent-brand">
          <img class="metagent-logo" src="${MetAgent.themeLogo()}" width="15" height="15" alt="MetAgent" />
          <span class="metagent-title">MetAgent</span>
        </div>
        <div class="metagent-header-actions">
          <span class="metagent-status" id="metagent-status"></span>
          <!-- Separate Filter Menu Button with active dot -->
          <button class="metagent-btn-icon" id="metagent-btn-filter" aria-label="Filter &amp; Sort Pools">
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none">
              <path d="M2 3.5h10M3.5 7h7M5.5 10.5h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <span class="metagent-filter-dot" id="metagent-filter-dot" style="display:none;"></span>
          </button>
          <!-- Notifications Button -->
          <button class="metagent-btn-icon" id="metagent-btn-notifications" aria-label="Telegram Alerts &amp; Watchlist">
            ${MetAgent.iconHtml("bell", { size: 12, strokeWidth: 1.3 })}
          </button>
          <!-- Settings: strategies, wallet, backup, hotkeys. Collapsing is by hotkey only. -->
          <button class="metagent-btn-icon" id="metagent-btn-settings" aria-label="Settings">
            ${MetAgent.iconHtml("gear", { size: 12 })}
          </button>
        </div>
      </div>

      <!-- Main Widget Body -->
      <div class="metagent-body" id="metagent-body">
        <div class="metagent-loading" id="metagent-loading" role="status" aria-label="Scanning for Meteora pools" style="display:none;">
          <div class="metagent-skel-bar"><span class="metagent-skel metagent-skel-symbol"></span><span class="metagent-skel metagent-skel-chips"></span></div>
          <div class="metagent-skel-card">
            <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
            <div class="metagent-skel-grid">${"<span class=\"metagent-skel metagent-skel-tile\"></span>".repeat(8)}</div>
          </div>
          <div class="metagent-skel-card">
            <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
            <div class="metagent-skel-grid">${"<span class=\"metagent-skel metagent-skel-tile\"></span>".repeat(8)}</div>
          </div>
          <div class="metagent-skel-footer"><span class="metagent-skel metagent-skel-action"></span><span class="metagent-skel metagent-skel-action"></span></div>
        </div>
        <div class="metagent-content" id="metagent-content"></div>
      </div>
    `;

    MetAgent.paintTheme(el);
    root.appendChild(el);
    MetAgent.state.widgetEl = el;

    // Position and collapsed look measure the widget, so they wait for its stylesheets.
    // Re-created widgets keep the shared collapsed state.
    MetAgent.shadowReady().then(() => {
      if (MetAgent.state.widgetEl !== el) return;
      MetAgent.restoreWidgetPosition(el);
      if (MetAgent.state.isCollapsed) MetAgent.paintCollapsed(true);
    });

    // The modals are built when the browser is idle, so they don't delay the first scan.
    // Opening one before that builds it on demand (see the open*Modal functions).
    const buildModals = () => {
      if (!MetAgent.$("metagent-modal-overlay")) MetAgent.createFilterModal();
      if (!MetAgent.$("metagent-settings-overlay")) MetAgent.createSettingsModal();
      if (!MetAgent.$("metagent-notifications-overlay")) MetAgent.createNotificationsModal();
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(buildModals, { timeout: 2000 });
    else setTimeout(buildModals, 300);

    // Attach header action listeners
    MetAgent.$("metagent-btn-notifications")?.addEventListener("click", MetAgent.toggleNotificationsModal);
    MetAgent.$("metagent-btn-filter")?.addEventListener("click", MetAgent.toggleFilterModal);
    MetAgent.$("metagent-btn-settings")?.addEventListener("click", MetAgent.toggleSettingsModal);

    // Refresh tooltips with active shortcut keys
    MetAgent.updateHeaderTooltips();

    return el;
  };

  // The header buttons' accessible names include their current hotkeys
  MetAgent.updateHeaderTooltips = function() {
    const hk = MetAgent.state.hotkeys || MetAgent.defaultHotkeys;
    const name = (buttonId, text, hotkeyId, fallback) =>
      MetAgent.$(buttonId)?.setAttribute("aria-label", `${text} (${hk[hotkeyId]?.label || fallback})`);
    name("metagent-btn-filter", "Filter & Sort Pools", "toggleFilter", "Alt + F");
    name("metagent-btn-settings", "Settings", "openSettings", "Alt + S");
    name("metagent-btn-notifications", "Telegram Alerts & Watchlist", "toggleNotifications", "Alt + P");
  };

  // The collapsed (header only) or expanded look. The widget keeps its bottom edge, so it folds downward.
  // Waits for the stylesheets: the first scan can collapse the widget right after it is created, and
  // an unstyled widget would report a wrong bottom edge that then stays pinned.
  MetAgent.paintCollapsed = function(collapsed) {
    MetAgent.shadowReady().then(() => applyCollapsed(collapsed));
  };

  function applyCollapsed(collapsed) {
    const widget = MetAgent.state.widgetEl || MetAgent.$("metagent-widget");
    const body = MetAgent.$("metagent-body");
    if (widget) MetAgent.pinWidgetBottom(widget);
    if (body) body.style.display = collapsed ? "none" : "";
    if (!widget) return;
    widget.classList.toggle("metagent-is-collapsed", collapsed);
    // Expanded, it is taller: keep its top edge on screen
    if (!collapsed) MetAgent.clampWidgetBottom(widget);
  }
})();
