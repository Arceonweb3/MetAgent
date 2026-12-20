import { extApi, KEYS } from "../shared/protocol.js";
import { h } from "../config.js";
import { useDocumentRoot, $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { bindTablistKeys } from "../ui/helpers.js";
import { state } from "../state.js";
import { loadSavedHotkeys, hotkeyStore, loadWidgetCorner } from "../widget/controls.js";
import { renderPortfolio, portfolioBack, leavePortfolio } from "./portfolio-view.js";
import { renderAccount, accountBack, openAccountPage, maybeShowOnboarding, onboardingBack } from "./account-view.js";
import { renderDiscovery, prefetchDiscovery } from "./discovery-view.js";
import { closeSettings, settingsEscape } from "../settings/window.js";
import { enterTab, leaveTab, back, openSectionOf, setListBack, setListLinks } from "./menus.js";
import { NOTIF_SECTIONS } from "../notifications/markup.js";
import "../settings/general.js";
import "../settings/strategies.js";
import "../settings/damm-pane.js";
import { stopHotkeyRecorder, syncMainHotkeys } from "../settings/hotkeys.js";

useDocumentRoot();

const TABS = [
  { id: "portfolio", label: "Portfolio", icon: "wallet", panel: "metagent-popup-panel-portfolio" },
  { id: "discovery", label: "Discovery", icon: "compass", panel: "metagent-popup-panel-discovery" },
  { id: "alerts", parent: "settings", panel: "metagent-notifications-overlay" },
  { id: "settings", label: "Settings", icon: "sliders", panel: "metagent-settings-overlay" },
  { id: "account", label: "Account", icon: "userSquare", panel: "metagent-popup-panel-account" },
];
const NAV = TABS.filter((t) => !t.parent);
const OLD_NAMES = { stats: "account", home: "account" };
const tabOf = (id) => TABS.find((t) => t.id === (OLD_NAMES[id] || id)) || TABS[0];
const navIdOf = (id) => tabOf(id).parent || tabOf(id).id;
const popup = { tab: "portfolio", resume: null, inTab: new URLSearchParams(location.search).get("view") === "tab" };

function buildNav() {
  const nav = $("metagent-popup-nav");
  if (!nav) return;
  nav.replaceChildren(...NAV.map((t) => h("button", {
    type: "button", id: `metagent-popup-tab-${t.id}`, class: "metagent-popup-tab", role: "tab",
    "aria-controls": t.panel, "aria-selected": "false", tabindex: "-1", onclick: () => goTo(t.id),
    ...(t.id === "discovery" ? { onpointerenter: prefetchDiscovery, onfocus: prefetchDiscovery, onpointerdown: prefetchDiscovery } : {}),
  }, h("span", { class: "metagent-popup-tab-icon", "aria-hidden": "true" }, icon(t.icon || "", { size: 18 })),
    h("span", { class: "metagent-popup-tab-label", text: t.label }))));
  bindTablistKeys(nav, () => NAV.map((t) => t.id), () => navIdOf(popup.tab), (id) => goTo(id), (id) => $(`metagent-popup-tab-${id}`)?.focus());
}

/** @param {string} id @param {string | null} [section] */
function goTo(id, section = null) {
  const next = tabOf(id);
  if (popup.tab !== next.id) leave(popup.tab);
  popup.tab = next.id;
  const navId = navIdOf(next.id);
  for (const t of NAV) {
    const on = t.id === navId, btn = $(`metagent-popup-tab-${t.id}`);
    btn?.classList.toggle("active", on);
    btn?.setAttribute("aria-selected", on ? "true" : "false");
    if (btn) btn.tabIndex = on ? 0 : -1;
  }
  for (const t of TABS) { const p = $(t.panel); if (p) p.hidden = t.id !== next.id; }
  enter(next.id, section);
}

function enter(id, section) {
  if (id === "portfolio") renderPortfolio();
  else if (id === "discovery") renderDiscovery();
  else if (id === "account") renderAccount(section);
  else if (id === "alerts" || id === "settings") enterTab(id, section);
}

function leave(id) {
  if (id === "portfolio") leavePortfolio();
  if (id === "alerts" || id === "settings") leaveTab(id);
}

function onHidden() {
  stopHotkeyRecorder();
  popup.resume = popup.tab === "settings" || popup.tab === "alerts" ? openSectionOf(popup.tab) : null;
  if (popup.tab === "settings") closeSettings();
  leave(popup.tab);
}

function onKeyDown(e) {
  if (e.key !== "Escape" || state.isRecordingHotkey) return;
  const handled = onboardingBack()
    || (popup.tab === "account" ? accountBack()
      : popup.tab === "portfolio" ? portfolioBack()
      : (popup.tab === "settings" || popup.tab === "alerts") && openSectionOf(popup.tab)
        && ((popup.tab === "settings" && settingsEscape()) || back(popup.tab)));
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}

async function readRequestedTab() {
  try {
    const req = (await extApi.storage.session.get(KEYS.popupTab))?.[KEYS.popupTab];
    if (!req) return null;
    await extApi.storage.session.remove(KEYS.popupTab);
    return req;
  } catch { return null; }
}

async function start() {
  if (popup.inTab) document.documentElement.classList.add("metagent-popup-in-tab");
  buildNav();
  setListBack("alerts", (from) => goTo("settings", from || "telegram"));
  setListLinks("settings", NOTIF_SECTIONS.map((s) => ({ ...s, group: "Alerts", open: () => goTo("alerts", s.id) })));
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("pagehide", onHidden);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) onHidden();
    else if (popup.tab === "account" && openAccountPage()) return;
    else enter(popup.tab, popup.resume);
  });
  const [req] = await Promise.all([readRequestedTab(), loadSavedHotkeys().catch(() => {}), loadWidgetCorner().catch(() => {})]);
  hotkeyStore.watch((next) => { state.hotkeys = next; syncMainHotkeys(); });
  goTo(req?.tab || "portfolio", req?.section || null);
  maybeShowOnboarding({
    requestedTab: req?.tab || null,
    onDone: (openAccount) => {
      if (openAccount) goTo("account");
      else if (popup.tab === "account") renderAccount();
      else $(`metagent-popup-tab-${popup.tab}`)?.focus({ preventScroll: true });
    },
  });
}
start();
