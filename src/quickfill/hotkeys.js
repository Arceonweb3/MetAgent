/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Hotkeys
   Works while the window is collapsed and while focus is in one of
   Meteora's inputs, but not while typing in a MetAgent window.
   Hotkeys are changed in the main window's Settings window.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  function onKeyDown(e) {
    const target = MetAgent.eventTarget(e);
    if (target instanceof Node && qf.isOwnUi(target)) return;
    if (e.repeat) return;
    // The main window's Settings may be open on this page (toolbar icon): never fill under it
    if (MetAgent.state?.isSettingsOpen || MetAgent.state?.isRecordingHotkey) return;

    const slot = qf.widget.activeHotkeys().findIndex((hk) => MetAgent.hotkey.matches(e, hk));
    if (slot < 0) return;

    // Runs first (capture on window), so neither Meteora nor another MetAgent widget also reacts
    e.preventDefault();
    e.stopPropagation();
    qf.widget.triggerSlot(slot);
  }

  qf.setupHotkeys = function() {
    window.addEventListener("keydown", onKeyDown, true);
  };
})(MetAgent.qf);
