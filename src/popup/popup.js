/* ──────────────────────────────────────────────────────────────
   MetAgent — Toolbar popup
   Opens when the toolbar icon is clicked (manifest "default_popup").
   Four tabs in a bottom nav, like a wallet extension:
     Portfolio the open LP positions of the wallets the user watches
               (src/popup/portfolio-view.js); the tab it opens on
     Discovery the busiest Meteora pools right now, sortable
               (src/popup/discovery-view.js)
     Settings  General, Hotkeys, Quick Fill (src/settings/), and a
               row that opens
       Alerts  Telegram, Discord, Watchlist (src/notifications/),
               with a Back button to Settings
     Account   the stats (src/popup/stats-view.js) and the
               invisible account: key, devices, restore
               (src/popup/account-view.js)
   Settings and Alerts show a list first; a row opens a sub-page
   (menus.js).
   The gear and bell buttons in the page's window open it on a tab
   through the background (MSG.OPEN_POPUP → KEYS.popupTab).
   popup.html?view=tab is the same page in a browser tab, for when
   the popup can't be opened from the page.
   Bundled to dist/popup.js by esbuild.
   ────────────────────────────────────────────────────────────── */

import { extApi, KEYS } from "../shared/protocol.js";
import { h } from "../config.js";
import { useDocumentRoot, $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { bindTablistKeys } from "../ui/helpers.js";
import { startTheme } from "../theme.js";
import { state } from "../state.js";
import { loadSavedHotkeys } from "../widget/hotkey-store.js";
import { loadWidgetCorner } from "../widget/position.js";
import { renderPortfolio, portfolioBack, leavePortfolio } from "./portfolio-view.js";
import { renderAccount, accountBack, ensureAccount } from "./account-view.js";
import { renderDiscovery, prefetchDiscovery } from "./discovery-view.js";
import { closeSettings, settingsEscape } from "../settings/window.js";
import { enterTab, leaveTab, back, openSectionOf, setListBack, setListLinks } from "./menus.js";
import { NOTIF_SECTIONS } from "../notifications/markup.js";
// Side-effect imports: register the Settings panes on settingsUi.panes
import "../settings/general.js";
import "../settings/strategies.js";
import "../settings/damm-pane.js";
import { stopHotkeyRecorder } from "../settings/hotkeys.js";

// The helpers that find MetAgent's elements look in this page, not in a shadow root
useDocumentRoot();

// `parent`: a page with no nav button of its own; its parent's button stays selected
const TABS = [
  { id: "portfolio", label: "Portfolio", icon: "wallet", panel: "metagent-popup-panel-portfolio" },
  { id: "discovery", label: "Discovery", icon: "compass", panel: "metagent-popup-panel-discovery" },
  { id: "alerts", parent: "settings", panel: "metagent-notifications-overlay" },
  { id: "settings", label: "Settings", icon: "sliders", panel: "metagent-settings-overlay" },
  { id: "account", label: "Account", icon: "userSquare", panel: "metagent-popup-panel-account" },
];
const NAV = TABS.filter((t) => !t.parent);
const navIdOf = (id) => tabOf(id).parent || tabOf(id).id;
// The stats live on Account now: "stats" (and "home", its name before 1.7) open Account.
// Unknown names open Portfolio
const OLD_NAMES = { stats: "account", home: "account" };
const tabOf = (id) => TABS.find((t) => t.id === (OLD_NAMES[id] || id)) || TABS[0];

const popup = {
  tab: "portfolio",
  resume: null,   // the sub-page open when the tab view was hidden, shown again when it comes back
  inTab: new URLSearchParams(location.search).get("view") === "tab",
};

// ── Tabs ──

function buildNav() {
  const nav = $("metagent-popup-nav");
  if (!nav) return;
  nav.replaceChildren(...NAV.map((t) => h("button", {
    type: "button",
    id: `metagent-popup-tab-${t.id}`,
    class: "metagent-popup-tab",
    role: "tab",
    "aria-controls": t.panel,
    "aria-selected": "false",
    tabindex: "-1",
    onclick: () => goTo(t.id),
    // Discovery: hovering, focusing or pressing the tab starts the load before the click lands
    ...(t.id === "discovery" ? { onpointerenter: prefetchDiscovery, onfocus: prefetchDiscovery, onpointerdown: prefetchDiscovery } : {}),
  },
    h("span", { class: "metagent-popup-tab-icon", "aria-hidden": "true" }, icon(t.icon || "", { size: 18 })),
    h("span", { class: "metagent-popup-tab-label", text: t.label }),
  )));
  bindTablistKeys(
    nav,
    () => NAV.map((t) => t.id),
    () => navIdOf(popup.tab),
    (id) => goTo(id),
    (id) => $(`metagent-popup-tab-${id}`)?.focus(),
  );
}

/** @param {string} id @param {string | null} [section] */
function goTo(id, section = null) {
  const next = tabOf(id);
  const prev = popup.tab;
  if (prev !== next.id) leave(prev);
  popup.tab = next.id;

  const navId = navIdOf(next.id);
  for (const t of NAV) {
    const on = t.id === navId;
    const btn = $(`metagent-popup-tab-${t.id}`);
    btn?.classList.toggle("active", on);
    btn?.setAttribute("aria-selected", on ? "true" : "false");
    if (btn) btn.tabIndex = on ? 0 : -1;
  }
  for (const t of TABS) {
    const panel = $(t.panel);
    if (panel) panel.hidden = t.id !== next.id;
  }
  enter(next.id, section);
}

function enter(id, section) {
  if (id === "portfolio") renderPortfolio();
  else if (id === "discovery") renderDiscovery();
  else if (id === "account") renderAccount(section);
  else if (id === "alerts" || id === "settings") enterTab(id, section); // list, or the section asked for
}

function leave(id) {
  if (id === "portfolio") leavePortfolio();
  if (id === "alerts" || id === "settings") leaveTab(id);
}

// ── Start ──

// The popup closes as soon as it loses focus: save what was typed in Alerts, leave Settings cleanly
function onHidden() {
  stopHotkeyRecorder();
  popup.resume = popup.tab === "settings" || popup.tab === "alerts" ? openSectionOf(popup.tab) : null;
  if (popup.tab === "settings") closeSettings(); // saves at once: the popup is going away
  leave(popup.tab);
}

// Escape closes an open dropdown or an armed delete in Settings before it closes the popup
// Escape on a sub-page: first closes what the section has open (a dropdown, an armed delete),
// then goes back to the list. Only on a list does Escape close the popup.
function onKeyDown(e) {
  if (e.key !== "Escape" || state.isRecordingHotkey) return;
  if (popup.tab === "account" || popup.tab === "portfolio") {
    if (popup.tab === "account" ? accountBack() : portfolioBack()) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }
  if (popup.tab !== "settings" && popup.tab !== "alerts") return;
  if (!openSectionOf(popup.tab)) return;
  if ((popup.tab === "settings" && settingsEscape()) || back(popup.tab)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

async function readRequestedTab() {
  try {
    const stored = await extApi.storage.session.get(KEYS.popupTab);
    const req = stored?.[KEYS.popupTab];
    if (!req) return null;
    await extApi.storage.session.remove(KEYS.popupTab);
    return req;
  } catch {
    return null;
  }
}

async function start() {
  if (popup.inTab) document.documentElement.classList.add("metagent-popup-in-tab");
  // The popup is our brand surface: always the default colours. The chosen preset colours the
  // widget on the page; the picker in Settings still shows and saves it.
  startTheme({ paintAs: "default" });
  buildNav();
  // Alerts has no list of its own: its sections are rows of the Settings list, and Back (or the
  // Toggle Notifications hotkey, which asks for Alerts without a section) lands on that list
  setListBack("alerts", (from) => goTo("settings", from || "telegram"));
  setListLinks("settings", NOTIF_SECTIONS.map((s) => ({ ...s, group: "Alerts", open: () => goTo("alerts", s.id) })));
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("pagehide", onHidden);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) onHidden();
    else enter(popup.tab, popup.resume); // the tab view came back: same page, fresh values
  });

  // Settings shows the saved hotkeys and window corner, like the page's window
  const [req] = await Promise.all([
    readRequestedTab(),
    loadSavedHotkeys().catch(() => {}),
    loadWidgetCorner().catch(() => {}),
  ]);
  goTo(req?.tab || "portfolio", req?.section || null);
  // The invisible account: made on the first popup open, checked on every later one
  ensureAccount();
}

start();
