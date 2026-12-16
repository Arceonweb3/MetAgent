import {
  extApi, KEYS, TELEGRAM_KEYS, DISCORD_KEYS,
  isTelegramBotToken, isTelegramChatId, isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { h } from "../config.js";
import { icon } from "../ui/icons.js";
import { getWidgetCorner } from "../widget/controls.js";
import { state } from "../state.js";
import { qfStore } from "../quickfill/defaults.js";
import { $ } from "../ui/shadow.js";
import { watchlist, getNotificationSettings, getDiscordSettings } from "../notifications/storage.js";
import { mountNotifications, showNotifications, hideNotifications } from "../notifications/modal.js";
import { NOTIF_SECTIONS } from "../notifications/markup.js";
import { mountSettings, showSettings, hideSettings, settingsUi, SETTINGS_SECTIONS, isSettingsSectionDirty, settingsSectionId } from "../settings/window.js";
import { shortAddress } from "./portfolio-store.js";

/** @typedef {{ id: string, group: string, icon: string, label: string, hint?: string }} Section @typedef {"settings" | "alerts"} Kind */

const KINDS = {
  settings: {
    panel: "metagent-settings-overlay", menu: "metagent-popup-settings-menu", label: "Settings sections",
    sections: SETTINGS_SECTIONS, card: ".metagent-settings-card",
    mount: (panel, id) => mountSettings(panel, id), show: (id) => showSettings(id), hide: () => hideSettings(),
  },
  alerts: {
    panel: "metagent-notifications-overlay", label: "Alert sections",
    sections: NOTIF_SECTIONS, card: ".metagent-notifications-card",
    mount: (panel, id) => mountNotifications(panel, id), show: (id) => showNotifications(id), hide: () => hideNotifications(),
  },
};

/** @type {Record<Kind, { section: string | null, mounted: boolean, built: boolean }>} */
const view = { settings: { section: null, mounted: false, built: false }, alerts: { section: null, mounted: false, built: false } };
const sectionOf = (kind, id) => KINDS[kind].sections.find((s) => s.id === (kind === "settings" ? settingsSectionId(id) : id)) || null;
const panelOf = (kind) => $(KINDS[kind].panel);

/** @type {Partial<Record<Kind, (from: string | null) => void>>} */ const listBack = {};
/** @type {Partial<Record<Kind, (Section & { open: () => void })[]>>} */ const listLinks = {};
export const setListBack = (kind, fn) => { listBack[kind] = fn; };
export const setListLinks = (kind, links) => { listLinks[kind] = links; };
const linkOf = (kind, id) => listLinks[kind]?.find((s) => s.id === id) || null;
export const openSectionOf = (kind) => view[kind]?.section ?? null;

function row(kind, section) {
  const link = linkOf(kind, section.id);
  return h("button", {
    type: "button", id: `metagent-popup-row-${section.id}`, class: "metagent-popup-row metagent-popup-menu-row",
    onclick: link ? link.open : () => openSection(kind, section.id),
  }, h("span", { class: "metagent-popup-row-text" }, h("span", { class: "metagent-popup-row-label", text: section.label })),
    h("span", { class: "metagent-popup-row-value" }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 })));
}

function buildMenu(kind) {
  const k = KINDS[kind], sections = [...k.sections, ...(listLinks[kind] || [])], groups = [...new Set(sections.map((s) => s.group))];
  return h("div", { id: k.menu, class: "metagent-popup-menu", role: "navigation", "aria-label": k.label },
    h("div", { class: "metagent-popup-menu-head" }, h("h2", { class: "metagent-popup-title", text: "Settings" }),
      h("span", { id: "metagent-popup-settings-status", class: "metagent-popup-settings-status", role: "status" })),
    groups.map((group, i) => {
      const headingId = `${k.menu}-group-${i}`;
      return h("section", { class: "metagent-popup-group", "aria-labelledby": headingId },
        h("h3", { id: headingId, class: "metagent-popup-eyebrow", text: group }),
        h("div", { class: "metagent-popup-card metagent-popup-rows" }, sections.filter((s) => s.group === group).map((s) => row(kind, s))));
    }));
}

function setValue(id, text, tone = "muted") {
  const el = $(`metagent-popup-row-${id}`)?.querySelector(".metagent-popup-row-value");
  if (!el) return;
  el.textContent = text;
  el.className = `metagent-popup-row-value is-${tone}`;
}

const CORNER_NAMES = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" };
const countOf = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
let settingsSeq = 0, alertsSeq = 0;

async function refreshSettingsValues(saved = null) {
  const seq = ++settingsSeq, qf = saved || settingsUi.qf || await qfStore.load().catch(() => null);
  if (seq !== settingsSeq) return;
  setValue("position", CORNER_NAMES[getWidgetCorner()] || "Bottom right");
  if (!qf) return;
  setValue("wallet", qf.wallet ? shortAddress(qf.wallet) : "Not set", qf.wallet ? "plain" : "muted");
  setValue("hotkeys", `${Object.keys(state.hotkeys || {}).length + (qf.hotkeys?.length || 0)} set`);
  for (const kind of ["dlmm", "createDlmm", "createDamm"]) setValue(kind, countOf(qf[kind]?.length || 0, "strategy", "strategies"));
  setValue("damm", `${qf.dammPercent}%${qf.dammAutoFill ? " · auto" : ""}`);
}

function refreshDirtyDots() {
  const status = $("metagent-popup-settings-status");
  if (status) {
    const dirty = SETTINGS_SECTIONS.some((s) => isSettingsSectionDirty(s.id)), text = dirty ? "Unsaved changes" : "All saved";
    if (status.textContent !== text) status.textContent = text;
    status.classList.toggle("is-dirty", dirty);
  }
  for (const s of SETTINGS_SECTIONS) {
    const btn = $(`metagent-popup-row-${s.id}`);
    if (!btn) continue;
    const dot = btn.querySelector(".metagent-sw-dirty-dot"), dirty = isSettingsSectionDirty(s.id);
    if (dirty && !dot) btn.querySelector(".metagent-popup-row-label")?.after(h("span", { class: "metagent-sw-dirty-dot", role: "img", "aria-label": "Unsaved changes" }));
    if (!dirty && dot) dot.remove();
  }
}

async function refreshAlertValues() {
  const seq = ++alertsSeq;
  const [tg, dc, list] = await Promise.all([getNotificationSettings().catch(() => null), getDiscordSettings().catch(() => null), watchlist.load().catch(() => [])]);
  if (seq !== alertsSeq) return;
  const ch = (s, ready) => (!s || !ready(s) ? ["Not set up", "muted"] : s.enabled === false ? ["Off", "muted"] : ["On", "ok"]);
  setValue("telegram", ...ch(tg, (s) => isTelegramBotToken(s.token) && isTelegramChatId(s.chatId)));
  setValue("discord", ...ch(dc, (s) => isDiscordBotToken(s.token) && isDiscordSnowflake(s.userId)));
  renderWatchCount(list);
}

function renderWatchCount(list) {
  const n = Array.isArray(list) ? list.length : 0;
  setValue("watchlist", n === 0 ? "No tokens" : countOf(n, "token", "tokens"), n ? "ok" : "muted");
}

function ensureMenu(kind) {
  const v = view[kind];
  if (v.built) return;
  const panel = panelOf(kind);
  if (!panel) return;
  panel.prepend(buildMenu(kind));
  v.built = true;
  settingsUi.onDirtyChange = refreshDirtyDots;
  watchlist.watch(renderWatchCount);
  qfStore.watch((next) => { if (view.settings.section === null) refreshSettingsValues(next); });
  /** @type {Set<string>} */
  const channelKeys = new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS, KEYS.watchlist]);
  extApi.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(changes).some((key) => channelKeys.has(key))) refreshAlertValues();
  });
}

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

function openSection(kind, id) {
  const section = sectionOf(kind, id);
  if (!section) return listBack[kind] ? listBack[kind](null) : showList(kind);
  if (kind === "settings") ensureMenu(kind);
  const k = KINDS[kind], v = view[kind], panel = panelOf(kind);
  if (!panel) return;
  panel.dataset.view = "section";
  v.section = section.id;
  if (!v.mounted) {
    v.mounted = true;
    k.mount(panel, section.id);
    const header = panelOf(kind)?.querySelector(`${k.card} .metagent-modal-header`);
    if (header && !header.querySelector(".metagent-popup-back")) {
      header.prepend(h("button", { type: "button", class: "metagent-popup-back", "aria-label": "Back to Settings", onclick: () => back(kind) },
        icon("chevronLeft", { size: 16 }), h("span", { text: "Settings" })));
    }
  } else k.show(section.id);
  /** @type {HTMLElement | null} */ (panel.querySelector(`${k.card} .metagent-popup-back`))?.focus({ preventScroll: true });
}

export function back(kind) {
  const from = view[kind]?.section;
  if (!from) return false;
  if (listBack[kind]) listBack[kind](from); else showList(kind, { focusRow: from });
  return true;
}

export function enterTab(kind, section) {
  if (section && sectionOf(kind, section)) openSection(kind, section);
  else if (listBack[kind]) listBack[kind](null);
  else showList(kind, { focusRow: section && linkOf(kind, section) ? section : null });
}

export function leaveTab(kind) {
  const v = view[kind];
  if (v.section) KINDS[kind].hide();
  v.section = null;
}

const TOAST_ID = "metagent-toast", TOAST_MS = 1800, LEAVE_MS = 220;
let hideTimer = 0, removeTimer = 0;
const toastHost = () => /** @type {HTMLElement} */ ($("metagent-popup") || document.body);

function showToast(text, { tone = "ok", ms = TOAST_MS } = {}) {
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  let el = document.getElementById(TOAST_ID);
  if (!el) { el = /** @type {HTMLElement} */ (h("div", { id: TOAST_ID, class: "metagent-toast", role: "status", "aria-live": "polite" })); toastHost().append(el); }
  el.dataset.tone = tone;
  el.replaceChildren(h("span", { class: "metagent-toast-icon", "aria-hidden": "true" }, icon(tone === "error" ? "close" : "check", { size: 14 })), h("span", { class: "metagent-toast-text", text }));
  const toast = el;
  requestAnimationFrame(() => toast.classList.add("is-shown"));
  hideTimer = setTimeout(() => { toast.classList.remove("is-shown"); removeTimer = setTimeout(() => toast.remove(), LEAVE_MS); }, ms);
}

/** @param {string} address */
export async function copyAddress(address) {
  let ok = false;
  try { await navigator.clipboard.writeText(address); ok = true; } catch {
    const field = /** @type {HTMLTextAreaElement} */ (h("textarea", { class: "metagent-toast-copy-field", "aria-hidden": "true" }));
    field.value = address;
    toastHost().append(field);
    field.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    field.remove();
  }
  showToast(ok ? "Address copied" : "Could not copy the address", { tone: ok ? "ok" : "error" });
  return ok;
}
