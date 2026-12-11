/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup: the Settings list → sub-page
   The Settings tab first shows one grouped list of rows (General,
   Quick Fill, Alerts), each with its current value on the right; a
   row opens its section full width with a Back button, like a
   wallet extension. Settings sections live in src/settings/, the
   Alerts sections (Telegram, Discord, Watchlist) in
   src/notifications/modal.js and show in the "alerts" panel; their
   rows sit in the Settings list too, so Alerts has no list of its
   own. This file only decides which one is on screen and when they
   are shown or left (which saves).
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, TELEGRAM_KEYS, DISCORD_KEYS,
  isTelegramBotToken, isTelegramChatId, isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { h } from "../config.js";
import { icon } from "../ui/icons.js";
import { findThemePreset, getThemeId, onThemeChange } from "../theme.js";
import { getWidgetCorner } from "../widget/position.js";
import { state } from "../state.js";
import { qfStore } from "../quickfill/store.js";
import { $ } from "../ui/shadow.js";
import { watchlist, getNotificationSettings, getDiscordSettings } from "../notifications/storage.js";
import { mountNotifications, showNotifications, hideNotifications } from "../notifications/modal.js";
import { NOTIF_SECTIONS } from "../notifications/markup.js";
import {
  mountSettings, showSettings, hideSettings, settingsUi, SETTINGS_SECTIONS, isSettingsSectionDirty, settingsSectionId,
} from "../settings/window.js";

/**
 * @typedef {{ id: string, group: string, icon: string, label: string, hint?: string }} Section
 * @typedef {"settings" | "alerts"} Kind
 */

const KINDS = {
  settings: {
    panel: "metagent-settings-overlay",
    menu: "metagent-popup-settings-menu",
    label: "Settings sections",
    /** @type {readonly Section[]} */
    sections: SETTINGS_SECTIONS,
    card: ".metagent-settings-card",
    mount: (panel, id) => mountSettings(panel, id),
    show: (id) => showSettings(id),
    hide: () => hideSettings(),
  },
  alerts: {
    panel: "metagent-notifications-overlay",
    label: "Alert sections",
    /** @type {readonly Section[]} */
    sections: NOTIF_SECTIONS,
    card: ".metagent-notifications-card",
    mount: (panel, id) => mountNotifications(panel, id),
    show: (id) => showNotifications(id),
    hide: () => hideNotifications(),
  },
};

/** @type {Record<Kind, { section: string | null, mounted: boolean, built: boolean }>} */
const view = {
  settings: { section: null, mounted: false, built: false },
  alerts: { section: null, mounted: false, built: false },
};

const sectionOf = (kind, id) => {
  const key = kind === "settings" ? settingsSectionId(id) : id;
  return KINDS[kind].sections.find((s) => s.id === key) || null;
};
const panelOf = (kind) => $(KINDS[kind].panel);

/** @type {Partial<Record<Kind, (from: string | null) => void>>} where a tab without a list goes back to (Alerts → Settings) */
const listBack = {};

/** The tab has no list of its own: Back, and opening it without a section, call `fn` with the section left (or null). Call before the tab is first shown. */
export function setListBack(kind, fn) {
  listBack[kind] = fn;
}

/** @type {Partial<Record<Kind, (Section & { open: () => void })[]>>} rows that open another popup page (Settings → Alerts) */
const listLinks = {};

/** Adds rows under the tab's own sections that open another page. Call before the tab is first shown. */
export function setListLinks(kind, links) {
  listLinks[kind] = links;
}
const linkOf = (kind, id) => listLinks[kind]?.find((s) => s.id === id) || null;

/** The section open on the tab's sub-page, or null while its list shows */
export const openSectionOf = (kind) => view[kind]?.section ?? null;

// ── List ──

function row(kind, section) {
  const link = linkOf(kind, section.id);
  return h("button", {
    type: "button",
    id: `metagent-popup-row-${section.id}`,
    class: "metagent-popup-row metagent-popup-menu-row",
    onclick: link ? link.open : () => openSection(kind, section.id),
  },
    h("span", { class: "metagent-popup-row-text" },
      h("span", { class: "metagent-popup-row-label", text: section.label }),
    ),
    h("span", { class: "metagent-popup-row-value" }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 })),
  );
}

function buildMenu(kind) {
  const k = KINDS[kind];
  const sections = [...k.sections, ...(listLinks[kind] || [])];
  const groups = [...new Set(sections.map((s) => s.group))];
  return h("div", { id: k.menu, class: "metagent-popup-menu", role: "navigation", "aria-label": k.label },
    h("div", { class: "metagent-popup-menu-head" },
      h("h2", { class: "metagent-popup-title", text: "Settings" }),
      h("span", { id: "metagent-popup-settings-status", class: "metagent-popup-settings-status", role: "status" }),
    ),
    groups.map((group, i) => {
      const headingId = `${k.menu}-group-${i}`;
      return h("section", { class: "metagent-popup-group", "aria-labelledby": headingId },
        h("h3", { id: headingId, class: "metagent-popup-eyebrow", text: group }),
        h("div", { class: "metagent-popup-card metagent-popup-rows" },
          sections.filter((s) => s.group === group).map((s) => row(kind, s)),
        ),
      );
    }),
  );
}

function setValue(id, text, tone = "muted") {
  const el = $(`metagent-popup-row-${id}`)?.querySelector(".metagent-popup-row-value");
  if (!el) return;
  el.textContent = text;
  el.className = `metagent-popup-row-value is-${tone}`;
}

const CORNER_NAMES = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" };
const countOf = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
/** A public address as "7xKp…3fQ2" */
export const shortAddress = (a) => (a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

let settingsSeq = 0;

// The General and Quick Fill rows' values, from the saved settings
// `saved`: the settings a storage change just brought (newer than settingsUi.qf, which another
// watcher may not have updated yet when a section saves on leaving)
async function refreshSettingsValues(saved = null) {
  const seq = ++settingsSeq;
  const qf = saved || settingsUi.qf || await qfStore.load().catch(() => null);
  if (seq !== settingsSeq) return;
  setValue("colours", findThemePreset(getThemeId())?.name || "Default");
  setValue("position", CORNER_NAMES[getWidgetCorner()] || "Bottom right");
  setValue("backup", "Export · Import");
  if (!qf) return;
  setValue("wallet", qf.wallet ? shortAddress(qf.wallet) : "Not set", qf.wallet ? "plain" : "muted");
  setValue("hotkeys", `${Object.keys(state.hotkeys || {}).length + (qf.hotkeys?.length || 0)} set`);
  for (const kind of ["dlmm", "createDlmm", "createDamm"]) setValue(kind, countOf(qf[kind]?.length || 0, "strategy", "strategies"));
  setValue("damm", `${qf.dammPercent}%${qf.dammAutoFill ? " · auto" : ""}`);
}

// Unsaved-changes dots on the Settings rows, and the list's status line
function refreshDirtyDots() {
  const status = $("metagent-popup-settings-status");
  if (status) {
    const dirty = SETTINGS_SECTIONS.some((s) => isSettingsSectionDirty(s.id));
    const text = dirty ? "Unsaved changes" : "All saved";
    if (status.textContent !== text) status.textContent = text;
    status.classList.toggle("is-dirty", dirty);
  }
  for (const s of SETTINGS_SECTIONS) {
    const btn = $(`metagent-popup-row-${s.id}`);
    if (!btn) continue;
    const dot = btn.querySelector(".metagent-sw-dirty-dot");
    const dirty = isSettingsSectionDirty(s.id);
    if (dirty && !dot) {
      btn.querySelector(".metagent-popup-row-label")?.after(
        h("span", { class: "metagent-sw-dirty-dot", role: "img", "aria-label": "Unsaved changes" }));
    }
    if (!dirty && dot) dot.remove();
  }
}

let alertsSeq = 0;

// Telegram, Discord: Not set up / On / Off; Watchlist: how many tokens
async function refreshAlertValues() {
  const seq = ++alertsSeq;
  const [tg, dc, list] = await Promise.all([
    getNotificationSettings().catch(() => null),
    getDiscordSettings().catch(() => null),
    watchlist.load().catch(() => []),
  ]);
  if (seq !== alertsSeq) return;
  const channel = (s, ready) => (!s || !ready(s) ? ["Not set up", "muted"] : s.enabled === false ? ["Off", "muted"] : ["On", "ok"]);
  setValue("telegram", ...channel(tg, (s) => isTelegramBotToken(s.token) && isTelegramChatId(s.chatId)));
  setValue("discord", ...channel(dc, (s) => isDiscordBotToken(s.token) && isDiscordSnowflake(s.userId)));
  renderWatchCount(list);
}

function renderWatchCount(list) {
  const n = Array.isArray(list) ? list.length : 0;
  setValue("watchlist", n === 0 ? "No tokens" : n === 1 ? "1 token" : `${n} tokens`, n ? "ok" : "muted");
}

function ensureMenu(kind) {
  const v = view[kind];
  if (v.built) return;
  const panel = panelOf(kind);
  if (!panel) return;
  panel.prepend(buildMenu(kind));
  v.built = true;
  settingsUi.onDirtyChange = refreshDirtyDots;
  // Values stay current: a section saved on leaving its page, a channel saved, a token added
  const listShown = () => view.settings.section === null;
  watchlist.watch(renderWatchCount);
  qfStore.watch((next) => { if (listShown()) refreshSettingsValues(next); });
  onThemeChange(() => { if (listShown()) refreshSettingsValues(); });
  /** @type {Set<string>} */
  const channelKeys = new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS, KEYS.watchlist]);
  extApi.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).some((key) => channelKeys.has(key))) refreshAlertValues();
  });
}

/**
 * Shows the tab's list. A sub-page that was open is left first (it saves what it holds).
 * @param {Kind} kind @param {{ focusRow?: string | null }} [opts]
 */
function showList(kind, { focusRow = null } = {}) {
  if (kind !== "settings") return;
  ensureMenu(kind);
  const v = view[kind];
  if (v.section) KINDS[kind].hide();
  v.section = null;
  const panel = panelOf(kind);
  if (panel) panel.dataset.view = "list";
  refreshAlertValues();
  refreshSettingsValues();
  refreshDirtyDots();
  if (focusRow) $(`metagent-popup-row-${focusRow}`)?.focus();
}

/** Opens one section as the tab's sub-page. @param {Kind} kind @param {string} id */
function openSection(kind, id) {
  const section = sectionOf(kind, id);
  if (!section) return listBack[kind] ? listBack[kind](null) : showList(kind);
  if (kind === "settings") ensureMenu(kind);
  const k = KINDS[kind];
  const v = view[kind];
  const panel = panelOf(kind);
  if (!panel) return;
  panel.dataset.view = "section";
  v.section = section.id;
  if (!v.mounted) {
    v.mounted = true;
    k.mount(panel, section.id);
    addBackButton(kind);
  } else {
    k.show(section.id);
  }
  /** @type {HTMLElement | null} */ (panel.querySelector(`${k.card} .metagent-popup-back`))?.focus({ preventScroll: true });
}

function addBackButton(kind) {
  const header = panelOf(kind)?.querySelector(`${KINDS[kind].card} .metagent-modal-header`);
  if (!header || header.querySelector(".metagent-popup-back")) return;
  header.prepend(h("button", {
    type: "button",
    class: "metagent-popup-back",
    "aria-label": "Back to Settings",
    onclick: () => back(kind),
  }, icon("chevronLeft", { size: 16 }), h("span", { text: "Settings" })));
}

/** From a sub-page back to the list, focus on the row that opened it. True when it went back. */
export function back(kind) {
  const from = view[kind]?.section;
  if (!from) return false;
  if (listBack[kind]) listBack[kind](from);
  else showList(kind, { focusRow: from });
  return true;
}

/** The tab is shown: on `section` when it names one, else on its list (focus on a link row it names). */
export function enterTab(kind, section) {
  if (section && sectionOf(kind, section)) openSection(kind, section);
  else if (listBack[kind]) listBack[kind](null);
  else showList(kind, { focusRow: section && linkOf(kind, section) ? section : null });
}

/** The tab leaves the screen (another tab, or the popup closes): an open sub-page saves. */
export function leaveTab(kind) {
  const v = view[kind];
  if (v.section) KINDS[kind].hide();
  v.section = null;
}
