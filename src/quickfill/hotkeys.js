import { matches as matchesHotkey } from "../shared/hotkey.js";
import { eventTarget } from "../ui/shadow.js";
import { isPlainHotkey } from "./validate.js";
import { isOwnUi } from "./selectors.js";
import { widget } from "./widget.js";

const NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;

function isTextField(el) {
  if (!(el instanceof Element)) return false;
  if ((el instanceof HTMLElement && el.isContentEditable) || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUT.test(el.type || "");
}

function onKeyDown(e) {
  const target = eventTarget(e);
  if ((target instanceof Node && isOwnUi(target)) || e.repeat) return;
  const keys = widget.activeHotkeys();
  const slot = keys.findIndex((hk) => matchesHotkey(e, hk));
  if (slot < 0 || (isPlainHotkey(keys[slot]) && isTextField(target))) return;
  e.preventDefault();
  e.stopPropagation();
  widget.triggerSlot(slot);
}

export function setupHotkeys() {
  window.addEventListener("keydown", onKeyDown, true);
  return () => window.removeEventListener("keydown", onKeyDown, true);
}
