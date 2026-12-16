import { ask, MSG, canonicalAccountKey } from "../shared/protocol.js";
import { h } from "../config.js";
import { icon } from "../ui/icons.js";
import { $ } from "../ui/shadow.js";
import { statsBox } from "./stats-view.js";

const PANEL_ID = "metagent-popup-panel-account";
/** @type {{ page: string | null, status: any, devices: any[] | null, sync: any, backup: any, seq: number, from: string | null, stats: HTMLElement | null }} */
const view = { page: null, status: null, devices: null, sync: null, backup: null, seq: 0, from: null, stats: null };
const SECTIONS = [
  { id: "key", icon: "key", label: "Account key" },
  { id: "devices", icon: "laptop", label: "Devices" },
  { id: "backup", icon: "refresh", label: "Key backup" },
  { id: "sync", icon: "swap", label: "Settings sync" },
  { id: "restore", icon: "user", label: "Use an existing account" },
];

async function send(msg, timeoutMs = 12000) {
  try { return await ask(msg, { timeoutMs }); } catch { return null; }
}
const panel = () => $(PANEL_ID);
const capitalise = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

function relativeTime(ms) {
  if (!Number.isFinite(ms)) return "";
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "1 month ago" : `${months} months ago`;
}

function sinceText(ms) {
  if (!Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return s < 86_400 ? `${Math.floor(s / 3600)} h ago` : relativeTime(ms);
}

function syncValue(sync) {
  if (!sync?.ok) return "";
  if (!sync.enabled) return "Off";
  if (sync.status === "offline") return "Offline";
  if (sync.status === "error") return "On · can't read";
  if (sync.status === "synced" && sync.lastSyncAt) return `On · ${sinceText(sync.lastSyncAt)}`;
  return sync.status === "pending" ? "On · syncing" : "On";
}

function backupValue(b) {
  if (!b?.ok) return "";
  if (!b.enabled || b.state === "off") return "Off";
  return b.state === "saved" ? "On" : b.state === "no_account" ? "" : "Not saved";
}

const statusLine = (kind, text) => h("p", { class: `metagent-popup-status is-${kind}`, "aria-live": "polite" },
  h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }), h("span", { text }));
const topBar = (status = null) => h("div", { class: "metagent-account-top" }, h("h2", { class: "metagent-popup-title", text: "Account" }), status);
const groupTitle = () => h("p", { class: "metagent-popup-eyebrow metagent-account-group", text: "Account" });

function rowFor(section, value = "") {
  return h("button", { type: "button", id: `metagent-popup-account-row-${section.id}`, class: "metagent-popup-row metagent-popup-menu-row", onclick: () => openPage(section.id) },
    h("span", { class: "metagent-popup-row-icon", "aria-hidden": "true" }, icon(section.icon, { size: 16 })),
    h("span", { class: "metagent-popup-row-text" }, h("span", { class: "metagent-popup-row-label", text: section.label })),
    h("span", { class: "metagent-popup-row-value is-muted", text: value }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 })));
}

function renderMain() {
  const el = panel();
  if (!el) return;
  view.page = null;
  const focused = el.contains(document.activeElement) ? document.activeElement?.id : "";
  if (!view.from && focused?.startsWith("metagent-popup-account-row-")) view.from = focused.slice("metagent-popup-account-row-".length);
  view.stats ??= statsBox();
  const st = view.status;
  if (!st) el.replaceChildren(topBar(statusLine("idle", "Setting up your account…")), view.stats);
  else if (st.status !== "ready") {
    const retry = h("button", { type: "button", class: "metagent-popup-primary", text: "Try again" });
    retry.addEventListener("click", () => { retry.disabled = true; retry.textContent = "Trying…"; load(); });
    el.replaceChildren(topBar(), view.stats, groupTitle(), h("div", { class: "metagent-popup-card metagent-account-offline", "aria-live": "polite" },
      statusLine("off", "Can't reach MetAgent right now. Everything free keeps working."), retry));
  } else {
    const count = Array.isArray(view.devices) ? (view.devices.length === 1 ? "1 browser" : `${view.devices.length} browsers`) : "";
    el.replaceChildren(topBar(statusLine("ok", `Active · ${capitalise(st.plan || "free")} plan`)), view.stats, groupTitle(),
      h("div", { class: "metagent-popup-card metagent-popup-rows metagent-account-rows" },
        SECTIONS.map((s) => rowFor(s, s.id === "devices" ? count : s.id === "sync" ? syncValue(view.sync) : s.id === "backup" ? backupValue(view.backup) : ""))),
      h("p", { class: "metagent-popup-hint metagent-account-foot", text: "No email, no password, no wallet. Everything free works without an account." }));
  }
  if (view.from) { $(`metagent-popup-account-row-${view.from}`)?.focus({ preventScroll: true }); view.from = null; }
}

const pageShell = (id, title, ...content) => h("section", { class: "metagent-account-page", "data-page": id, "aria-labelledby": `metagent-account-page-${id}` },
  h("div", { class: "metagent-account-head" },
    h("button", { type: "button", class: "metagent-popup-back", "aria-label": "Back", onclick: accountBack }, icon("chevronLeft", { size: 18 })),
    h("h2", { class: "metagent-popup-title", id: `metagent-account-page-${id}`, text: title })),
  h("div", { class: "metagent-popup-card" }, ...content));

const switchRow = (id, ariaLabel, label, checked) => {
  const input = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox", id, class: "metagent-switch-input", role: "switch", "aria-label": ariaLabel, checked }));
  const row = h("label", { class: "metagent-account-switch-row", for: id }, h("span", { class: "metagent-account-switch-text", text: label }),
    h("span", { class: "metagent-switch" }, input, h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" }))));
  return { input, row };
};

export function accountBack() {
  if (!view.page) return false;
  renderMain();
  return true;
}
export const openAccountPage = () => view.page;

function openPage(id) {
  const el = panel();
  if (!el) return;
  view.page = view.from = id;
  const pages = { key: keyPage, devices: devicesPage, sync: syncPage, backup: backupPage, restore: restorePage };
  if (pages[id]) el.replaceChildren(pages[id]());
  /** @type {HTMLElement | null} */ (el.querySelector(".metagent-popup-back"))?.focus({ preventScroll: true });
}

function keyPage() {
  let key = null, shown = false;
  const value = h("code", { class: "metagent-account-key", text: "MA-••••-••••-••••-••••-••••-••••" });
  const showBtn = h("button", { type: "button", class: "metagent-account-btn", "aria-pressed": "false", text: "Show" });
  const copyBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Copy" });
  const dlBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Download as file" });
  const note = h("p", { class: "metagent-popup-hint", role: "status", "aria-live": "polite" });
  const getKey = async () => {
    if (key) return key;
    const r = await send({ type: MSG.ACCOUNT_KEY });
    key = r?.ok && typeof r.accountKey === "string" ? r.accountKey : null;
    if (!key) note.textContent = "No account on this browser yet.";
    return key;
  };
  showBtn.addEventListener("click", async () => {
    if (!shown && !(await getKey())) return;
    shown = !shown;
    value.textContent = shown ? key : "MA-••••-••••-••••-••••-••••-••••";
    showBtn.textContent = shown ? "Hide" : "Show";
    showBtn.setAttribute("aria-pressed", shown ? "true" : "false");
  });
  copyBtn.addEventListener("click", async () => {
    const k = await getKey();
    if (!k) return;
    try { await navigator.clipboard.writeText(k); note.textContent = "Copied. Paste it into your password manager."; }
    catch { note.textContent = "Couldn't copy. Use Show and copy it by hand."; }
  });
  dlBtn.addEventListener("click", async () => {
    const k = await getKey();
    if (!k) return;
    const url = URL.createObjectURL(new Blob([`MetAgent account key\n\n${k}\n\nUse it under Account → Use an existing account to restore MetAgent on another browser. Keep it private.\n`], { type: "text/plain" }));
    const a = h("a", { href: url, download: "metagent-account-key.txt", hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    note.textContent = "Saved as metagent-account-key.txt.";
  });
  return pageShell("key", "Account key",
    h("p", { class: "metagent-popup-text", text: "Use this key to restore MetAgent on another browser or after a reinstall. Anyone with this key can use your account, so keep it private." }),
    value, h("div", { class: "metagent-account-actions" }, showBtn, copyBtn, dlBtn), note,
    h("p", { class: "metagent-popup-hint", text: "Save it in your password manager. MetAgent can't send it to you again if this browser is lost." }));
}

function devicesPage() {
  const list = h("ul", { class: "metagent-account-devices", "aria-label": "Devices" });
  const note = h("p", { class: "metagent-popup-hint", role: "status", "aria-live": "polite", text: "Loading devices…" });
  const seq = ++view.seq;
  send({ type: MSG.ACCOUNT_DEVICES }).then((r) => {
    if (seq !== view.seq || view.page !== "devices") return;
    if (r?.ok && Array.isArray(r.devices)) {
      view.devices = r.devices;
      note.textContent = r.devices.length ? "" : "No devices.";
      list.replaceChildren(...r.devices.map((d) => deviceItem(d, list, note)));
    } else { note.textContent = "Can't load your devices right now. Try again in a moment."; note.classList.add("is-error"); }
  });
  return pageShell("devices", "Devices",
    h("p", { class: "metagent-popup-text", text: "Browsers using this account. Remove one you no longer use: it signs out at once." }), list, note);
}

function deviceItem(d, list, note) {
  const name = typeof d.label === "string" && d.label ? d.label : "Unknown browser";
  const meta = [`Last active ${relativeTime(d.lastSeen)}`, d.country].filter(Boolean).join(" · ");
  const actions = h("div", { class: "metagent-account-device-actions" });
  const item = h("li", { class: "metagent-account-device" },
    h("div", { class: "metagent-account-device-text" }, h("span", { class: "metagent-account-device-name", text: name }), h("span", { class: "metagent-popup-hint", text: meta })), actions);
  if (d.current) { actions.append(h("span", { class: "metagent-popup-row-value is-ok", text: "This device" })); return item; }

  const removeBtn = h("button", { type: "button", class: "metagent-account-btn", "aria-label": `Remove ${name}`, text: "Remove" });
  const idle = () => actions.replaceChildren(removeBtn);
  removeBtn.addEventListener("click", () => {
    const confirmBtn = h("button", { type: "button", class: "metagent-account-btn is-danger", text: "Remove" });
    const cancelBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Cancel" });
    cancelBtn.addEventListener("click", () => { idle(); removeBtn.focus(); });
    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = cancelBtn.disabled = true;
      const r = await send({ type: MSG.ACCOUNT_REMOVE_DEVICE, deviceId: d.id });
      if (r?.ok) {
        item.remove();
        if (Array.isArray(view.devices)) view.devices = view.devices.filter((x) => x.id !== d.id);
        note.classList.remove("is-error");
        note.textContent = `${name} removed.`;
        /** @type {HTMLElement | null} */ (list.querySelector("button") || panel()?.querySelector(".metagent-popup-back"))?.focus();
      } else {
        idle();
        note.textContent = "Couldn't remove that device. Try again in a moment.";
        note.classList.add("is-error");
        removeBtn.focus();
      }
    });
    actions.replaceChildren(h("span", { class: "metagent-account-confirm", text: "Remove this device?" }), confirmBtn, cancelBtn);
    cancelBtn.focus();
  });
  idle();
  return item;
}

function syncPage() {
  const { input, row } = switchRow("metagent-account-sync-switch", "Sync settings across devices", "Sync settings across devices", view.sync?.enabled !== false);
  const state = h("p", { class: "metagent-popup-hint", id: "metagent-account-sync-state", role: "status", "aria-live": "polite" });
  const now = h("button", { type: "button", class: "metagent-popup-primary", id: "metagent-account-sync-now", text: "Sync now" });
  let busy = false;
  const paint = () => {
    const s = view.sync, on = s?.enabled !== false;
    input.checked = on;
    input.disabled = busy;
    now.disabled = busy || !on;
    state.classList.toggle("is-error", !!s && (s.status === "error" || s.status === "offline"));
    state.textContent = !s?.ok ? ""
      : !on ? "Sync is off. Settings stay only in this browser."
      : s.status === "offline" ? "Can't reach MetAgent right now. Changes go up later."
      : s.status === "error" ? "The settings on your account can't be read with this key. Nothing was changed here."
      : s.status === "no_account" ? "Waiting for your account."
      : s.lastSyncAt ? `Last synced ${sinceText(s.lastSyncAt)}.` : "Syncing…";
  };
  const refresh = async (msg) => {
    const seq = ++view.seq, r = await send(msg, 20000);
    if (seq !== view.seq) return false;
    if (r?.ok) view.sync = r;
    if (view.page === "sync") paint();
    return true;
  };
  input.addEventListener("change", async () => {
    if (busy) return;
    const enabled = input.checked;
    busy = true;
    const seq = ++view.seq;
    paint();
    await send({ type: MSG.SETTINGS_SYNC_SET, enabled }, 20000);
    if (seq !== view.seq || view.page !== "sync") return;
    const r = await send({ type: MSG.SETTINGS_SYNC_GET }, 20000);
    if (seq !== view.seq || view.page !== "sync") return;
    if (r?.ok) view.sync = r;
    busy = false;
    paint();
  });
  now.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    now.textContent = "Syncing…";
    paint();
    if (!(await refresh({ type: MSG.SETTINGS_SYNC_NOW })) || view.page !== "sync") return;
    busy = false;
    now.textContent = "Sync now";
    paint();
  });
  paint();
  refresh({ type: MSG.SETTINGS_SYNC_GET });
  return pageShell("sync", "Settings sync", row,
    h("p", { class: "metagent-popup-text", text: "Your Quick Fill strategies, hotkeys and Telegram and Discord chat IDs follow your account to every browser that uses it. Bot tokens stay on this device." }),
    h("p", { class: "metagent-popup-hint", text: "They are encrypted with your account key before they leave this browser, so MetAgent can't read them." }), state, now);
}

function backupPage() {
  const { input, row } = switchRow("metagent-account-backup-switch", "Back up account key in browser sync", "Back up account key in browser sync", view.backup?.enabled !== false);
  const state = h("p", { class: "metagent-popup-hint", id: "metagent-account-backup-state", role: "status", "aria-live": "polite" });
  const paint = () => {
    const b = view.backup;
    input.checked = b?.enabled !== false;
    state.classList.toggle("is-error", !!b && b.enabled !== false && b.state !== "saved" && b.state !== "no_account");
    state.textContent = !b?.ok ? ""
      : b.state === "off" ? "Off. If this browser loses MetAgent's data, the account is only back with your saved key."
      : b.state === "saved" ? "Saved in this browser's sync storage."
      : b.state === "other_account" ? "Browser sync holds the key of another MetAgent account (from another browser), so this account isn't backed up there. Save this account's key yourself, or switch to that account with Use an existing account."
      : b.state === "unavailable" ? "This browser's sync storage can't be used right now."
      : b.state === "no_account" ? "Waiting for your account."
      : "Not saved yet. It's saved as soon as browser sync can be written.";
  };
  const refresh = async () => { const r = await send({ type: MSG.ACCOUNT_BACKUP_GET }); if (r?.ok) view.backup = r; if (view.page === "backup") paint(); };
  input.addEventListener("change", async () => {
    input.disabled = true;
    await send({ type: MSG.ACCOUNT_BACKUP_SET, enabled: input.checked });
    input.disabled = false;
    await refresh();
  });
  paint();
  refresh();
  return pageShell("backup", "Key backup", row,
    h("p", { class: "metagent-popup-text", text: "Keeps your account after a reinstall or on a new computer: MetAgent signs back in by itself. This only works if browser sync is on (Firefox Account or Google account, with extensions/add-ons synced)." }),
    h("p", { class: "metagent-popup-hint", text: "Firefox encrypts synced data end to end. Chrome's sync can be read by Google unless you set a sync passphrase. Telegram and Discord bot tokens are never synced." }),
    h("p", { class: "metagent-popup-hint", text: "Turning it off removes the backup for every browser that uses the same sync." }), state);
}

function restorePage() {
  const input = h("input", { type: "text", id: "metagent-account-key-input", class: "metagent-account-input", autocomplete: "off", spellcheck: "false", placeholder: "MA-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX", "aria-describedby": "metagent-account-restore-note" });
  const note = h("p", { class: "metagent-popup-hint", id: "metagent-account-restore-note", role: "status", "aria-live": "polite" });
  const btn = h("button", { type: "button", class: "metagent-popup-primary", text: "Switch to this account" });
  const fail = (text) => { note.textContent = text; note.classList.add("is-error"); input.setAttribute("aria-invalid", "true"); };
  const submit = async () => {
    note.classList.remove("is-error");
    input.removeAttribute("aria-invalid");
    const canonical = canonicalAccountKey(input.value);
    if (!canonical) { fail("That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters."); input.focus(); return; }
    btn.disabled = true;
    btn.textContent = "Switching…";
    note.textContent = "";
    const r = await send({ type: MSG.ACCOUNT_RESTORE, accountKey: canonical }, 20000);
    btn.disabled = false;
    btn.textContent = "Switch to this account";
    if (r?.ok) {
      input.value = "";
      view.devices = view.status = view.sync = view.backup = view.stats = view.from = null;
      renderMain();
      await load();
      return;
    }
    const err = r?.error;
    fail(err === "invalid_key" ? "That key doesn't match any account."
      : err === "bad_key" ? "That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters."
      : err === "rate_limited" ? "Too many tries. Wait a minute, then try again."
      : "Can't reach MetAgent right now. Try again in a moment.");
    input.focus();
  };
  btn.addEventListener("click", submit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
  return pageShell("restore", "Use an existing account",
    h("p", { class: "metagent-popup-text", text: "Enter the account key from your other browser." }),
    h("label", { class: "metagent-account-label", for: "metagent-account-key-input", text: "Account key" }), input, btn, note,
    h("p", { class: "metagent-popup-hint", text: "This browser leaves its current account. Your stats from this browser move with it." }),
    h("p", { class: "metagent-popup-hint", text: "This browser's strategies, hotkeys and alert settings are replaced by the account's (if it has any)." }));
}

/** @param {Promise<any> | null} [cachedP] */
async function load(cachedP = null) {
  const seq = ++view.seq;
  let fresh = false;
  cachedP?.then((c) => {
    if (fresh || seq !== view.seq || !c?.ok || c.status !== "ready") return;
    view.status = { ok: true, status: "ready", plan: c.plan, deviceId: c.deviceId };
    if (Array.isArray(c.devices)) view.devices = c.devices;
    if (!view.page) renderMain();
  });
  const [st, d, sync] = await Promise.all([send({ type: MSG.ACCOUNT_GET }), send({ type: MSG.ACCOUNT_DEVICES }), send({ type: MSG.SETTINGS_SYNC_GET })]);
  const backup = await send({ type: MSG.ACCOUNT_BACKUP_GET });
  fresh = true;
  if (seq !== view.seq) return;
  if (sync?.ok) view.sync = sync;
  if (backup?.ok) view.backup = backup;
  view.status = st?.ok ? st : { status: "offline" };
  if (view.status.status === "ready" && d?.ok && Array.isArray(d.devices)) view.devices = d.devices;
  if (!view.page) renderMain();
}

export function renderAccount(from = null) {
  view.page = null;
  const cachedP = send({ type: MSG.ACCOUNT_CACHED }, 2000);
  view.stats = statsBox({ cached: cachedP.then((c) => (c?.ok ? c.stats : null)) });
  view.from = from && SECTIONS.some((s) => s.id === from) ? from : null;
  renderMain();
  load(cachedP);
}

export const ensureAccount = () => send({ type: MSG.ACCOUNT_GET, warm: true });
