/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Hotkeys
   Works while the window is collapsed and while focus is in one of
   Meteora's inputs, but not while typing in a MetAgent window.
   Exception: a hotkey without Alt or Ctrl/Cmd (isPlainHotkey)
   doesn't fire while focus is in a text field.
   Hotkeys are changed in the main window's Settings window.
   ────────────────────────────────────────────────────────────── */

import { matches as matchesHotkey } from "../shared/hotkey.js";
import { eventTarget } from "../ui/shadow.js";
import { isPlainHotkey } from "./validate.js";
import { isOwnUi } from "./selectors.js";
import { widget } from "./widget.js";

// Inputs that don't take text (checkbox, button, range…) don't count
const NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;

function isTextField(el) {
  if (!(el instanceof Element)) return false;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUT.test(el.type || "");
}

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

  // Runs first (capture on window), so neither Meteora nor another MetAgent widget also reacts
  e.preventDefault();
  e.stopPropagation();
  widget.triggerSlot(slot);
}

export function setupHotkeys() {
  window.addEventListener("keydown", onKeyDown, true);
  return () => window.removeEventListener("keydown", onKeyDown, true);
}
