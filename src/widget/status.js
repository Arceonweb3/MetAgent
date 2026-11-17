/* ──────────────────────────────────────────────────────────────
   MetAgent — Status indicators
   What the main window shows about itself: the status pill in the
   header, the loading skeleton, the active-filter dot, and the
   blinking tab title when a watched token got a pool. Each one
   looks its element up by id, so it works before the widget
   exists (and does nothing then). Loaded early: any file may
   report a status.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  // The pill shows a short state: a shimmer while loading / Active / Idle / Error. The detail
  // ("Auto-refresh failing: …", "Telegram error: …") is its tooltip and accessible description.
  const STATUS_LABELS = { loading: "", success: "Active", idle: "Idle", error: "Error" };
  let statusBase = { text: "", type: "idle" };
  let statusFlashTimer = null;

  function paintStatus(type, detail) {
    const el = MetAgent.$("metagent-status");
    if (!el) return;
    const known = Object.hasOwn(STATUS_LABELS, type) ? type : "idle";
    el.textContent = STATUS_LABELS[known];
    el.className = `metagent-status metagent-status-${known}`;
    // Only details that say more than the label itself
    const tip = detail && detail !== STATUS_LABELS[known] ? String(detail) : "";
    if (tip) {
      el.title = tip;
      el.setAttribute("aria-description", tip);
    } else {
      el.removeAttribute("title");
      el.removeAttribute("aria-description");
    }
  }

  // type: "loading" | "success" | "idle" | "error"; text: the detail, shown as the pill's tooltip
  MetAgent.setStatus = function(text, type = "idle") {
    clearTimeout(statusFlashTimer);
    statusBase = { text, type };
    paintStatus(type, text);
  };

  // Short-lived error for a failed user action: shows "Error" (detail as tooltip), then the previous state
  MetAgent.flashStatusError = function(detail, ms = 2500) {
    clearTimeout(statusFlashTimer);
    paintStatus("error", detail);
    statusFlashTimer = setTimeout(() => paintStatus(statusBase.type, statusBase.text), ms);
  };

  MetAgent.showLoading = function(show) {
    const loading = MetAgent.$("metagent-loading");
    const content = MetAgent.$("metagent-content");
    if (loading) loading.style.display = show ? "flex" : "none";
    if (content) {
      if (!show && content.firstChild) content.style.display = "flex";
      else if (show) content.style.display = "none";
    }
  };

  // The dot on the filter button: lit while any filter differs from the defaults
  MetAgent.syncFilterDot = function() {
    const dot = MetAgent.$("metagent-filter-dot");
    if (dot) dot.style.display = MetAgent.isFilterActive() ? "block" : "none";
  };

  // One shared title blinker, so overlapping alerts can't stack timers or lose the page title.
  // The page may rename itself meanwhile (an in-page navigation): that newer title is the one to keep.
  const BLINK_TITLE = "(1) Pool Found!";
  let blinkTimer = null;
  MetAgent.startTitleBlink = function() {
    if (blinkTimer) return;
    let pageTitle = document.title;
    let blinkCount = 0;
    const stop = () => {
      clearInterval(blinkTimer);
      blinkTimer = null;
      if (document.title === BLINK_TITLE) document.title = pageTitle;
      document.removeEventListener("click", stop);
    };
    document.addEventListener("click", stop);
    // Stop after 5 seconds if already in active tab
    if (!document.hidden) setTimeout(() => { if (blinkTimer) stop(); }, 5000);
    blinkTimer = setInterval(() => {
      if (document.title !== BLINK_TITLE) pageTitle = document.title;
      document.title = (blinkCount % 2 === 0) ? BLINK_TITLE : pageTitle;
      blinkCount++;
      if (blinkCount > 50) stop();
    }, 800);
  };
})();
