/* ──────────────────────────────────────────────────────────────
   MetAgent — Toolbar popup
   Opens when the toolbar icon is clicked (manifest "default_popup").
   Four tabs in a bottom nav, like a wallet extension:
     Home      this page's status, "Scan this page", shortcuts
     Alerts    Telegram, Discord, Watchlist (src/notifications/)
     Settings  General, Hotkeys, Quick Fill (src/settings/)
     Account   sign-in (placeholder until accounts exist)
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
import { versionLabel, bindTablistKeys } from "../ui/helpers.js";
import { startTheme } from "../theme.js";
import { state } from "../state.js";
import { loadSavedHotkeys } from "../widget/hotkey-store.js";
import { loadWidgetCorner } from "../widget/position.js";
import { injectScanner, scannerRunsIn } from "../shared/inject.js";
import { watchlist, getNotificationSettings, getDiscordSettings } from "../notifications/storage.js";
import { mountNotifications, showNotifications, hideNotifications } from "../notifications/modal.js";
import { mountSettings, showSettings, hideSettings, closeSettings, settingsEscape } from "../settings/window.js";
// Side-effect imports: register the Settings panes on settingsUi.panes
import "../settings/general.js";
import "../settings/strategies.js";
import "../settings/damm-pane.js";
import { stopHotkeyRecorder } from "../settings/hotkeys.js";

// The helpers that find MetAgent's elements look in this page, not in a shadow root
useDocumentRoot();

const TABS = [
  { id: "home", label: "Home", icon: "home", panel: "metagent-popup-panel-home" },
  { id: "alerts", label: "Alerts", icon: "bellOutline", panel: "metagent-notifications-overlay" },
  { id: "settings", label: "Settings", icon: "gear", panel: "metagent-settings-overlay" },
  { id: "account", label: "Account", icon: "user", panel: "metagent-popup-panel-account" },
];
const tabOf = (id) => TABS.find((t) => t.id === id) || TABS[0];

// Browser pages and stores where no extension may run
const RESTRICTED_URL = /^(chrome|edge|brave|opera|vivaldi|about|moz-extension|chrome-extension|view-source|devtools):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons)/i;

const popup = {
  tab: "home",
  mounted: { alerts: false, settings: false },
  inTab: new URLSearchParams(location.search).get("view") === "tab",
};

// ── Tabs ──

function buildNav() {
  const nav = $("metagent-popup-nav");
  if (!nav) return;
  nav.replaceChildren(...TABS.map((t) => h("button", {
    type: "button",
    id: `metagent-popup-tab-${t.id}`,
    class: "metagent-popup-tab",
    role: "tab",
    "aria-controls": t.panel,
    "aria-selected": "false",
    tabindex: "-1",
    onclick: () => goTo(t.id),
  },
    h("span", { class: "metagent-popup-tab-icon", "aria-hidden": "true" }, icon(t.icon, { size: 18 })),
    h("span", { class: "metagent-popup-tab-label", text: t.label }),
  )));
  bindTablistKeys(
    nav,
    () => TABS.map((t) => t.id),
    () => popup.tab,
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

  for (const t of TABS) {
    const on = t.id === next.id;
    const btn = $(`metagent-popup-tab-${t.id}`);
    btn?.classList.toggle("active", on);
    btn?.setAttribute("aria-selected", on ? "true" : "false");
    if (btn) btn.tabIndex = on ? 0 : -1;
    const panel = $(t.panel);
    if (panel) panel.hidden = !on;
  }
  enter(next.id, section);
}

function enter(id, section) {
  if (id === "home") renderHome();
  else if (id === "account") renderAccount();
  else if (id === "alerts") {
    if (!popup.mounted.alerts) {
      popup.mounted.alerts = true;
      mountNotifications($("metagent-notifications-overlay"), section);
    } else {
      showNotifications(section || undefined);
    }
  } else if (id === "settings") {
    if (!popup.mounted.settings) {
      popup.mounted.settings = true;
      mountSettings($("metagent-settings-overlay"), section);
    } else {
      showSettings(section || undefined);
    }
  }
}

function leave(id) {
  if (id === "alerts") hideNotifications();
  else if (id === "settings") hideSettings();
}

// ── Home ──

async function activeTab() {
  if (popup.inTab) return null; // the active tab is this page itself
  try {
    const [tab] = await extApi.tabs.query({ active: true, currentWindow: true });
    return tab || null;
  } catch {
    return null;
  }
}

const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
};

const statusRow = (kind, text) => h("p", { class: `metagent-popup-status is-${kind}` },
  h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }),
  h("span", { text }),
);

let homeSeq = 0;

async function renderHome() {
  const panel = $("metagent-popup-panel-home");
  if (!panel) return;
  const seq = ++homeSeq;

  const pageCard = h("div", { class: "metagent-popup-card metagent-popup-page", "aria-live": "polite" },
    h("p", { class: "metagent-popup-eyebrow", text: "This page" }),
    h("p", { class: "metagent-popup-page-host", text: "Checking…" }),
  );
  const overview = h("div", { class: "metagent-popup-card metagent-popup-overview" },
    h("p", { class: "metagent-popup-eyebrow", text: "Your setup" }),
    h("div", { class: "metagent-popup-rows", id: "metagent-popup-rows" }),
  );
  panel.replaceChildren(pageCard, overview);

  fillPageCard(pageCard, seq);
  fillOverview(seq);
}

async function fillPageCard(card, seq) {
  const tab = await activeTab();
  if (seq !== homeSeq) return;
  const host = tab?.url ? hostOf(tab.url) : "";
  const hostEl = h("p", { class: "metagent-popup-page-host", text: host || "Current page" });
  const eyebrow = h("p", { class: "metagent-popup-eyebrow", text: "This page" });

  if (!tab || tab.id == null) {
    card.replaceChildren(eyebrow,
      h("p", { class: "metagent-popup-page-host", text: "Open a trading page" }),
      h("p", { class: "metagent-popup-hint", text: "Click the MetAgent icon on a page with a Solana token, like DexScreener or GMGN, to scan it." }),
    );
    return;
  }
  if (tab.url && RESTRICTED_URL.test(tab.url)) {
    card.replaceChildren(eyebrow,
      h("p", { class: "metagent-popup-page-host", text: "Browser page" }),
      statusRow("off", "MetAgent can't run on browser pages"),
      h("p", { class: "metagent-popup-hint", text: "Switch to a trading site, then click the icon again." }),
    );
    return;
  }

  const running = await scannerRunsIn(tab.id);
  if (seq !== homeSeq) return;
  if (running) {
    card.replaceChildren(eyebrow, hostEl,
      statusRow("ok", "Scanning: the pool window is on the page"),
    );
    return;
  }

  const button = h("button", { type: "button", class: "metagent-popup-primary", id: "metagent-popup-scan", text: "Scan this page" });
  const note = h("p", { class: "metagent-popup-hint", text: "Finds the token on this page and shows its Meteora pools." });
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Starting…";
    const res = await injectScanner(tab.id);
    if (res.ok) {
      window.close(); // the pool window is on the page now
      return;
    }
    button.disabled = false;
    button.textContent = "Try again";
    note.textContent = "MetAgent couldn't start on this page. Reload it and try again.";
    note.classList.add("is-error");
  });
  card.replaceChildren(eyebrow, hostEl, statusRow("idle", "Not running on this page"), button, note);
}

function overviewRow({ label, value, kind, tab, section }) {
  return h("button", {
    type: "button",
    class: "metagent-popup-row",
    onclick: () => goTo(tab, section),
  },
    h("span", { class: "metagent-popup-row-label", text: label }),
    h("span", { class: `metagent-popup-row-value is-${kind}`, text: value }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true", text: "›" }),
  );
}

async function fillOverview(seq) {
  const [tg, dc, list] = await Promise.all([
    getNotificationSettings().catch(() => null),
    getDiscordSettings().catch(() => null),
    watchlist.load().catch(() => []),
  ]);
  if (seq !== homeSeq) return;
  const rows = $("metagent-popup-rows");
  if (!rows) return;
  const channel = (s, ready) => (!s || !ready(s) ? ["Not set up", "muted"] : s.enabled === false ? ["Off", "muted"] : ["On", "ok"]);
  const [tgText, tgKind] = channel(tg, (s) => !!(s.token && s.chatId));
  const [dcText, dcKind] = channel(dc, (s) => !!(s.token && s.userId));
  const count = Array.isArray(list) ? list.length : 0;
  rows.replaceChildren(
    overviewRow({ label: "Telegram alerts", value: tgText, kind: tgKind, tab: "alerts", section: "telegram" }),
    overviewRow({ label: "Discord alerts", value: dcText, kind: dcKind, tab: "alerts", section: "discord" }),
    overviewRow({ label: "Watchlist", value: count === 1 ? "1 token" : `${count} tokens`, kind: count ? "ok" : "muted", tab: "alerts", section: "watchlist" }),
    overviewRow({ label: "Hotkeys", value: "Edit", kind: "muted", tab: "settings", section: "hotkeys" }),
  );
}

// ── Account (placeholder until accounts exist) ──

function renderAccount() {
  const panel = $("metagent-popup-panel-account");
  if (!panel || panel.childElementCount) return;
  panel.replaceChildren(
    h("div", { class: "metagent-popup-card" },
      h("p", { class: "metagent-popup-eyebrow", text: "Account" }),
      h("h2", { class: "metagent-popup-title", text: "Accounts are on the way" }),
      h("p", { class: "metagent-popup-text", text: "You'll sign in with one account number. No email, no password, no wallet connection." }),
      h("ul", { class: "metagent-popup-list" },
        h("li", { text: "Use MetAgent on up to 2 devices" }),
        h("li", { text: "Alerts that keep running when your browser is closed" }),
        h("li", { text: "Pay by card or in USDC" }),
      ),
      h("button", { type: "button", class: "metagent-popup-primary", disabled: true, text: "Create account" }),
      h("p", { class: "metagent-popup-hint", text: "Everything you use today stays free and works without an account." }),
    ),
  );
}

// ── Start ──

// The popup closes as soon as it loses focus: save what was typed in Alerts, leave Settings cleanly
function onHidden() {
  stopHotkeyRecorder();
  if (popup.tab === "settings") closeSettings();
  else leave(popup.tab);
}

// Escape closes an open dropdown or an armed delete in Settings before it closes the popup
function onKeyDown(e) {
  if (e.key !== "Escape" || popup.tab !== "settings" || state.isRecordingHotkey) return;
  if (settingsEscape()) {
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
  const version = $("metagent-popup-version");
  if (version) version.textContent = versionLabel("").replace(/^ · /, "");
  startTheme();
  buildNav();
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("pagehide", onHidden);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) onHidden();
    else enter(popup.tab, null); // the tab view came back: show fresh values
  });

  // Settings shows the saved hotkeys and window corner, like the page's window
  const [req] = await Promise.all([
    readRequestedTab(),
    loadSavedHotkeys().catch(() => {}),
    loadWidgetCorner().catch(() => {}),
  ]);
  goTo(req?.tab || "home", req?.section || null);
}

start();
