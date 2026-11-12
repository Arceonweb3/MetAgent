/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Hotkeys
   Works while the window is collapsed and while focus is in one of
   Meteora's inputs, but not while typing in a MetAgent window.
   Exception: a hotkey without Alt or Ctrl/Cmd (qf.isPlainHotkey)
   doesn't fire while focus is in a text field.
   Hotkeys are changed in the main window's Settings window.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  // Inputs that don't take text (checkbox, button, range…) don't count
  const NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;

  function isTextField(el) {
    if (!(el instanceof Element)) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    return tag === "INPUT" && !NON_TEXT_INPUT.test(el.type || "");
  }

  function onKeyDown(e) {
    const target = MetAgent.eventTarget(e);
    if (target instanceof Node && qf.isOwnUi(target)) return;
    if (e.repeat) return;
    // The main window's Settings may be open on this page (toolbar icon): never fill under it
    if (MetAgent.state?.isSettingsOpen || MetAgent.state?.isRecordingHotkey) return;

    const keys = qf.widget.activeHotkeys();
    const slot = keys.findIndex((hk) => MetAgent.hotkey.matches(e, hk));
    if (slot < 0) return;
    // A plain key (no Alt/Ctrl) is a character while typing: let it reach the field
    if (qf.isPlainHotkey(keys[slot]) && isTextField(target)) return;

    // Runs first (capture on window), so neither Meteora nor another MetAgent widget also reacts
    e.preventDefault();
    e.stopPropagation();
    qf.widget.triggerSlot(slot);
  }

  qf.setupHotkeys = function() {
    window.addEventListener("keydown", onKeyDown, true);
  };
})(MetAgent.qf);
