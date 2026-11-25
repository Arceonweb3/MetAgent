/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Shared Hotkeys
   Works on both meteora.ag and deltaliquidity.app while the window
   is collapsed and while focus is in a page input, but never while
   typing inside a MetAgent window or while Settings is open.
   A plain hotkey (no Alt/Ctrl) is skipped inside text fields.
   ────────────────────────────────────────────────────────────── */

import { matches as matchesHotkey } from "../shared/hotkey.js";
import { eventTarget } from "../ui/shadow.js";
import { isPlainHotkey, isOwnUi } from "./validate.js";

// Inputs that don't take text (checkbox, button, range…) don't count
const NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;

function isTextField(el) {
  if (!(el instanceof Element)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  return tag === "INPUT" && !NON_TEXT_INPUT.test(el.type || "");
}

export function setupHotkeys(widget) {
  function onKeyDown(e) {
    const target = eventTarget(e);
    if (target instanceof Node && isOwnUi(target)) return;
    if (e.repeat) return;
    // The main window's Settings may be open on this page (toolbar icon): never fill under it
    const mainState = globalThis.__METAGENT_STATE__;
    if (mainState?.isSettingsOpen || mainState?.isRecordingHotkey) return;

    const keys = widget.activeHotkeys();
    const slot = keys.findIndex((hk) => matchesHotkey(e, hk));
    if (slot < 0) return;
    // A plain key (no Alt/Ctrl) is a character while typing: let it reach the field
    if (isPlainHotkey(keys[slot]) && isTextField(target)) return;

    // Runs first (capture on window), so neither the site nor another MetAgent widget also reacts
    e.preventDefault();
    e.stopPropagation();
    widget.triggerSlot(slot);
  }

  window.addEventListener("keydown", onKeyDown, true);
  return () => window.removeEventListener("keydown", onKeyDown, true);
}
