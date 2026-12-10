/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup: Settings and Alerts as list → sub-page
   Each of the two tabs first shows a grouped list of sections
   (rows); a row opens the section full width with a Back button in
   its header, like a wallet extension. The sections themselves are
   the existing Settings and Alerts panes (src/settings/window.js,
   src/notifications/modal.js): this file only decides which one is
   on screen and when they are shown or left (which saves).
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, TELEGRAM_KEYS, DISCORD_KEYS,
  isTelegramBotToken, isTelegramChatId, isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { h } from "../config.js";
import { icon } from "../ui/icons.js";
import { $ } from "../ui/shadow.js";
import { watchlist, getNotificationSettings, getDiscordSettings } from "../notifications/storage.js";
import { mountNotifications, showNotifications, hideNotifications } from "../notifications/modal.js";
import { NOTIF_SECTIONS } from "../notifications/markup.js";
import {
  mountSettings, showSettings, hideSettings, settingsUi, SETTINGS_SECTIONS, isSettingsSectionDirty,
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
    menu: "metagent-popup-alerts-menu",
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

const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sectionOf = (kind, id) => KINDS[kind].sections.find((s) => s.id === id) || null;
const panelOf = (kind) => $(KINDS[kind].panel);

/** @type {Partial<Record<Kind, () => void>>} what the list's own Back button does (Alerts → Settings) */
const listBack = {};

/** Gives the tab's list a Back button at the top. Call before the tab is first shown. */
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
    h("span", { class: "metagent-popup-row-icon", "aria-hidden": "true" }, icon(section.icon, { size: 16 })),
    h("span", { class: "metagent-popup-row-text" },
      h("span", { class: "metagent-popup-row-label", text: section.label }),
      section.hint && h("span", { class: "metagent-popup-row-hint", text: section.hint }),
    ),
    h("span", { class: "metagent-popup-row-value" }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 })),
  );
}

function buildMenu(kind) {
  const k = KINDS[kind];
  const sections = [...k.sections, ...(listLinks[kind] || [])];
  const groups = [...new Set(sections.map((s) => s.group))];
  const goBack = listBack[kind];
  return h("div", { id: k.menu, class: "metagent-popup-menu", role: "navigation", "aria-label": k.label },
    goBack && h("div", { class: "metagent-account-head" },
      h("button", { type: "button", class: "metagent-popup-back", "aria-label": "Back", onclick: goBack },
        icon("chevronLeft", { size: 18 })),
      h("h2", { class: "metagent-popup-title", text: capitalise(kind) }),
    ),
    groups.map((group, i) => {
      const headingId = `${k.menu}-group-${i}`;
      return h("section", { class: "metagent-popup-group", "aria-labelledby": headingId },
        h("h2", { id: headingId, class: "metagent-popup-eyebrow", text: group }),
        h("div", { class: "metagent-popup-card metagent-popup-rows" },
          sections.filter((s) => s.group === group).map((s) => row(kind, s)),
        ),
      );
    }),
  );
}

function setValue(id, text, tone) {
  const el = $(`metagent-popup-row-${id}`)?.querySelector(".metagent-popup-row-value");
  if (!el) return;
  el.textContent = text;
  el.className = `metagent-popup-row-value is-${tone}`;
}

// Unsaved-changes dots on the Settings rows
function refreshDirtyDots() {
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
  if (kind === "settings") {
    settingsUi.onDirtyChange = refreshDirtyDots;
  } else {
    // Values stay current: a channel saved on leaving its page, a token added from a page
    watchlist.watch(renderWatchCount);
    /** @type {Set<string>} */
    const channelKeys = new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS, KEYS.watchlist]);
    extApi.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && Object.keys(changes).some((key) => channelKeys.has(key))) refreshAlertValues();
    });
  }
}

/**
 * Shows the tab's list. A sub-page that was open is left first (it saves what it holds).
 * @param {Kind} kind @param {{ focusRow?: string | null }} [opts]
 */
function showList(kind, { focusRow = null } = {}) {
  ensureMenu(kind);
  const v = view[kind];
  if (v.section) KINDS[kind].hide();
  v.section = null;
  const panel = panelOf(kind);
  if (panel) panel.dataset.view = "list";
  if (kind === "alerts") refreshAlertValues();
  else refreshDirtyDots();
  if (focusRow) $(`metagent-popup-row-${focusRow}`)?.focus();
}

/** Opens one section as the tab's sub-page. @param {Kind} kind @param {string} id */
function openSection(kind, id) {
  const section = sectionOf(kind, id);
  if (!section) return showList(kind);
  ensureMenu(kind);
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
    "aria-label": "Back",
    onclick: () => back(kind),
  }, icon("chevronLeft", { size: 18 })));
}

/** From a sub-page back to the list, focus on the row that opened it. True when it went back. */
export function back(kind) {
  const from = view[kind]?.section;
  if (!from) return false;
  showList(kind, { focusRow: from });
  return true;
}

/** The tab is shown: on `section` when it names one, else on its list (focus on a link row it names). */
export function enterTab(kind, section) {
  if (section && sectionOf(kind, section)) openSection(kind, section);
  else showList(kind, { focusRow: section && linkOf(kind, section) ? section : null });
}

/** The tab leaves the screen (another tab, or the popup closes): an open sub-page saves. */
export function leaveTab(kind) {
  const v = view[kind];
  if (v.section) KINDS[kind].hide();
  v.section = null;
}
