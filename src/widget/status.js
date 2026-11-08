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
  // The pill shows a short state, never a message: Scanning… / Active / Idle / Error.
  // The detail text is kept for whoever reads the state (and future tooltips).
  const STATUS_LABELS = { active: "Scanning…", success: "Active", idle: "Idle", error: "Error" };
  let statusBase = { text: "", type: "idle" };
  let statusFlashTimer = null;

  function paintStatus(type) {
    const el = document.getElementById("metagent-status");
    if (!el) return;
    const known = STATUS_LABELS[type] ? type : "idle";
    el.textContent = STATUS_LABELS[known];
    el.className = `metagent-status metagent-status-${known}`;
  }

  // type: "active" | "success" | "idle" | "error"
  MetAgent.setStatus = function(text, type = "idle") {
    clearTimeout(statusFlashTimer);
    statusBase = { text, type };
    paintStatus(type);
  };

  // Short-lived error for a failed user action: shows "Error", then returns to the previous state
  MetAgent.flashStatusError = function(detail, ms = 2500) {
    clearTimeout(statusFlashTimer);
    paintStatus("error");
    statusFlashTimer = setTimeout(() => paintStatus(statusBase.type), ms);
  };

  MetAgent.showLoading = function(show) {
    const loading = document.getElementById("metagent-loading");
    const content = document.getElementById("metagent-content");
    if (loading) loading.style.display = show ? "flex" : "none";
    if (content) {
      // cards.css sets display:flex !important on the content, so a plain inline value would lose
      if (!show && content.firstChild) content.style.setProperty("display", "flex", "important");
      else if (show) content.style.setProperty("display", "none", "important");
    }
  };

  // The dot on the filter button: lit while any filter differs from the defaults
  MetAgent.syncFilterDot = function() {
    const dot = document.getElementById("metagent-filter-dot");
    if (dot) dot.style.display = MetAgent.isFilterActive() ? "block" : "none";
  };

  // One shared title blinker, so overlapping alerts can't stack timers or lose the page title
  let blinkTimer = null;
  MetAgent.startTitleBlink = function() {
    if (blinkTimer) return;
    const originalTitle = document.title;
    let blinkCount = 0;
    const stop = () => {
      clearInterval(blinkTimer);
      blinkTimer = null;
      document.title = originalTitle;
      document.removeEventListener("click", stop);
    };
    document.addEventListener("click", stop);
    // Stop after 5 seconds if already in active tab
    if (!document.hidden) setTimeout(() => { if (blinkTimer) stop(); }, 5000);
    blinkTimer = setInterval(() => {
      document.title = (blinkCount % 2 === 0) ? "(1) Pool Found!" : originalTitle;
      blinkCount++;
      if (blinkCount > 50) stop();
    }, 800);
  };
})();
