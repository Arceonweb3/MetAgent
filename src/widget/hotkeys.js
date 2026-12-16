import { matches as matchesHotkey } from "../shared/hotkey.js";
import { activeElement, notePoolOpen } from "../ui/shadow.js";
import { copyText } from "../ui/helpers.js";
import { defaultHotkeys, state, isRugGateBlocking } from "../state.js";
import { flashStatusError, openPopup } from "./controls.js";
import { createWidget } from "./shell.js";
import { getFilteredAndSortedPools } from "../filter/apply.js";
import { toggleFilterModal } from "../filter/events.js";
import { toggleCollapse, scan } from "../scan/controller.js";

const RUG_GATE_BLOCK_MSG = "Blocked: High rug risk — click Show Pools Anyway first";
const NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;

export function handleHotkey(e) {
  const s = state;
  if (s.isRecordingHotkey || e.repeat) return;
  const active = activeElement(), tag = active?.tagName?.toLowerCase();
  if ((tag === "input" && !NON_TEXT_INPUT.test(/** @type {HTMLInputElement} */ (active).type || "")) || tag === "textarea" || /** @type {HTMLElement | null} */ (active)?.isContentEditable) return;

  const hk = s.hotkeys || defaultHotkeys;
  const consume = () => { e.preventDefault(); e.stopPropagation(); };

  if (matchesHotkey(e, hk.toggleWidget)) {
    consume();
    if (!s.widgetEl?.isConnected) { createWidget(); scan(); } else toggleCollapse();
    return;
  }
  if (matchesHotkey(e, hk.openSettings)) { consume(); openPopup("settings"); return; }
  if (!s.widgetEl || s.isCollapsed) return;
  if (matchesHotkey(e, hk.toggleNotifications)) { consume(); openPopup("alerts"); return; }
  if (s.mode === "wallet") return;
  if (matchesHotkey(e, hk.toggleFilter)) { consume(); toggleFilterModal(); return; }
  if (s.isFilterMenuOpen) return;

  if (matchesHotkey(e, hk.copyTopPool)) {
    consume();
    if (isRugGateBlocking()) { flashStatusError(RUG_GATE_BLOCK_MSG); return; }
    const topPool = getFilteredAndSortedPools()[0];
    if (topPool?.address) copyText(topPool.address);
    return;
  }

  for (const [i, def] of [hk.openTop1Pool, hk.openTop2Pool, hk.openTop3Pool].entries()) {
    if (!matchesHotkey(e, def)) continue;
    consume();
    if (isRugGateBlocking()) { flashStatusError(RUG_GATE_BLOCK_MSG); return; }
    const poolUrl = getFilteredAndSortedPools()[i]?.meteoraUrl;
    if (poolUrl) { window.open(poolUrl, "_blank", "noopener,noreferrer"); notePoolOpen(poolUrl); }
    else flashStatusError(`No pool #${i + 1}`);
    return;
  }
}
