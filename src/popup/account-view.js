/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup Account tab ("midnight grid", styles/account.css)
   The main view: the title and account status, the stats box
   (src/popup/stats-view.js: period, Time saved, Tokens scanned,
   Pools opened), then the rows, each opening a sub-page with a
   Back button:
     Account key              masked key, Show / Copy / Download
     Devices                  browsers on this account, Remove
     Key backup               account key kept in browser sync, on/off
     Settings sync            strategies, hotkeys, Telegram/Discord chat IDs
                              follow the account (encrypted), on/off
     Use an existing account  switch this browser to another key
   The stats show in every state, also while the account is being
   made or the server can't be reached.
   Speed: the last known plan, devices and stats (MSG.ACCOUNT_CACHED,
   no network) paint at once; the plan and the devices are then asked
   for together, and the fresh answers replace them.
   Everything goes through the background (MSG.ACCOUNT_*); the
   popup never calls the account server itself.
   ────────────────────────────────────────────────────────────── */

import { ask, MSG } from "../shared/protocol.js";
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
  try {
    return await ask(msg, { timeoutMs });
  } catch {
    return null;
  }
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

/** "just now", "5 min ago", "3 h ago", then days as above */
function sinceText(ms) {
  if (!Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return relativeTime(ms);
}

/** The Settings sync row's value */
function syncValue(sync) {
  if (!sync?.ok) return "";
  if (!sync.enabled) return "Off";
  if (sync.status === "offline") return "Offline";
  if (sync.status === "error") return "On · can't read";
  if (sync.status === "synced" && sync.lastSyncAt) return `On · ${sinceText(sync.lastSyncAt)}`;
  return sync.status === "pending" ? "On · syncing" : "On";
}

/** The Key backup row's value */
function backupValue(b) {
  if (!b?.ok) return "";
  if (!b.enabled || b.state === "off") return "Off";
  if (b.state === "saved") return "On";
  if (b.state === "no_account") return "";
  return "Not saved"; // missing, other_account, unavailable
}

// ── Main view ──

function rowFor(section, value = "") {
  return h("button", {
    type: "button",
    id: `metagent-popup-account-row-${section.id}`,
    class: "metagent-popup-row metagent-popup-menu-row",
    onclick: () => openPage(section.id),
  },
    h("span", { class: "metagent-popup-row-icon", "aria-hidden": "true" }, icon(section.icon, { size: 16 })),
    h("span", { class: "metagent-popup-row-text" },
      h("span", { class: "metagent-popup-row-label", text: section.label }),
    ),
    h("span", { class: "metagent-popup-row-value is-muted", text: value }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 })),
  );
}

const statusLine = (kind, text) => h("p", { class: `metagent-popup-status is-${kind}`, "aria-live": "polite" },
  h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }),
  h("span", { text }),
);

const topBar = (status = null) => h("div", { class: "metagent-account-top" },
  h("h2", { class: "metagent-popup-title", text: "Account" }),
  status,
);

const groupTitle = () => h("p", { class: "metagent-popup-eyebrow metagent-account-group", text: "Account" });

const browsers = (n) => (n === 1 ? "1 browser" : `${n} browsers`);

function renderMain() {
  const el = panel();
  if (!el) return;
  view.page = null;
  const st = view.status;
  // A re-render (the account loaded) keeps focus on the row that had it
  const focused = el.contains(document.activeElement) ? document.activeElement?.id : "";
  if (!view.from && focused?.startsWith("metagent-popup-account-row-")) view.from = focused.slice("metagent-popup-account-row-".length);
  paintMain(el, st);
  if (view.from) {
    $(`metagent-popup-account-row-${view.from}`)?.focus({ preventScroll: true });
    view.from = null;
  }
}

function paintMain(el, st) {
  if (!view.stats) view.stats = statsBox();

  if (!st) {
    el.replaceChildren(topBar(statusLine("idle", "Setting up your account…")), view.stats);
    return;
  }

  if (st.status !== "ready") {
    const retry = h("button", { type: "button", class: "metagent-popup-primary", text: "Try again" });
    retry.addEventListener("click", () => {
      retry.disabled = true;
      retry.textContent = "Trying…";
      load();
    });
    el.replaceChildren(
      topBar(),
      view.stats,
      groupTitle(),
      h("div", { class: "metagent-popup-card metagent-account-offline", "aria-live": "polite" },
        statusLine("off", "Can't reach MetAgent right now. Everything free keeps working."),
        retry,
      ),
    );
    return;
  }

  const count = Array.isArray(view.devices) ? browsers(view.devices.length) : "";
  el.replaceChildren(
    topBar(statusLine("ok", `Active · ${capitalise(st.plan || "free")} plan`)),
    view.stats,
    groupTitle(),
    h("div", { class: "metagent-popup-card metagent-popup-rows metagent-account-rows" },
      SECTIONS.map((s) => rowFor(s, s.id === "devices" ? count
        : s.id === "sync" ? syncValue(view.sync)
        : s.id === "backup" ? backupValue(view.backup)
        : "")),
    ),
    h("p", { class: "metagent-popup-hint metagent-account-foot", text: "No email, no password, no wallet. Everything free works without an account." }),
  );
}

// ── Sub-pages ──

function pageShell(id, title, ...content) {
  const backBtn = h("button", { type: "button", class: "metagent-popup-back", "aria-label": "Back", onclick: () => back() },
    icon("chevronLeft", { size: 18 }));
  return h("section", { class: "metagent-account-page", "data-page": id, "aria-labelledby": `metagent-account-page-${id}` },
    h("div", { class: "metagent-account-head" },
      backBtn,
      h("h2", { class: "metagent-popup-title", id: `metagent-account-page-${id}`, text: title }),
    ),
    h("div", { class: "metagent-popup-card" }, ...content),
  );
}

function openPage(id) {
  const el = panel();
  if (!el) return;
  view.page = id;
  view.from = id;
  if (id === "key") el.replaceChildren(keyPage());
  else if (id === "devices") el.replaceChildren(devicesPage());
  else if (id === "sync") el.replaceChildren(syncPage());
  else if (id === "backup") el.replaceChildren(backupPage());
  else if (id === "restore") el.replaceChildren(restorePage());
  /** @type {HTMLElement | null} */ (el.querySelector(".metagent-popup-back"))?.focus({ preventScroll: true });
}

/** From a sub-page back to the main view. True when it went back. */
export function accountBack() {
  if (!view.page) return false;
  renderMain();
  return true;
}
const back = accountBack;

// Account key: masked until Show; the real key only enters the DOM while shown
function keyPage() {
  let key = null;
  let shown = false;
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
    try {
      await navigator.clipboard.writeText(k);
      note.textContent = "Copied. Paste it into your password manager.";
    } catch {
      note.textContent = "Couldn't copy. Use Show and copy it by hand.";
    }
  });
  dlBtn.addEventListener("click", async () => {
    const k = await getKey();
    if (!k) return;
    const blob = new Blob([`MetAgent account key\n\n${k}\n\nUse it under Account → Use an existing account to restore MetAgent on another browser. Keep it private.\n`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: "metagent-account-key.txt", hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    note.textContent = "Saved as metagent-account-key.txt.";
  });

  return pageShell("key", "Account key",
    h("p", { class: "metagent-popup-text", text: "Use this key to restore MetAgent on another browser or after a reinstall. Anyone with this key can use your account, so keep it private." }),
    value,
    h("div", { class: "metagent-account-actions" }, showBtn, copyBtn, dlBtn),
    note,
    h("p", { class: "metagent-popup-hint", text: "Save it in your password manager. MetAgent can't send it to you again if this browser is lost." }),
  );
}

// Devices: the server's list; Remove asks once more before it acts
function devicesPage() {
  const list = h("ul", { class: "metagent-account-devices", "aria-label": "Devices" });
  const note = h("p", { class: "metagent-popup-hint", role: "status", "aria-live": "polite", text: "Loading devices…" });
  const seq = ++view.seq;

  const render = (devices) => {
    note.textContent = "";
    list.replaceChildren(...devices.map((d) => deviceItem(d, list, note)));
    if (!devices.length) note.textContent = "No devices.";
  };

  send({ type: MSG.ACCOUNT_DEVICES }).then((r) => {
    if (seq !== view.seq || view.page !== "devices") return;
    if (r?.ok && Array.isArray(r.devices)) {
      view.devices = r.devices;
      render(r.devices);
    } else {
      note.textContent = "Can't load your devices right now. Try again in a moment.";
      note.classList.add("is-error");
    }
  });

  return pageShell("devices", "Devices",
    h("p", { class: "metagent-popup-text", text: "Browsers using this account. Remove one you no longer use: it signs out at once." }),
    list,
    note,
  );
}

function deviceItem(d, list, note) {
  const name = typeof d.label === "string" && d.label ? d.label : "Unknown browser";
  const meta = [`Last active ${relativeTime(d.lastSeen)}`, d.country].filter(Boolean).join(" · ");
  const actions = h("div", { class: "metagent-account-device-actions" });
  const item = h("li", { class: "metagent-account-device" },
    h("div", { class: "metagent-account-device-text" },
      h("span", { class: "metagent-account-device-name", text: name }),
      h("span", { class: "metagent-popup-hint", text: meta }),
    ),
    actions,
  );

  if (d.current) {
    actions.append(h("span", { class: "metagent-popup-row-value is-ok", text: "This device" }));
    return item;
  }

  const removeBtn = h("button", { type: "button", class: "metagent-account-btn", "aria-label": `Remove ${name}`, text: "Remove" });
  const idle = () => {
    actions.replaceChildren(removeBtn);
  };
  removeBtn.addEventListener("click", () => {
    const confirmBtn = h("button", { type: "button", class: "metagent-account-btn is-danger", text: "Remove" });
    const cancelBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Cancel" });
    const q = h("span", { class: "metagent-account-confirm", text: "Remove this device?" });
    cancelBtn.addEventListener("click", () => { idle(); removeBtn.focus(); });
    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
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
    actions.replaceChildren(q, confirmBtn, cancelBtn);
    cancelBtn.focus();
  });
  idle();
  return item;
}

// Settings sync: on/off, what it covers, last sync, Sync now
function syncPage() {
  const input = /** @type {HTMLInputElement} */ (h("input", {
    type: "checkbox", id: "metagent-account-sync-switch", class: "metagent-switch-input", role: "switch",
    "aria-label": "Sync settings across devices", checked: view.sync?.enabled !== false,
  }));
  const state = h("p", { class: "metagent-popup-hint", id: "metagent-account-sync-state", role: "status", "aria-live": "polite" });
  const now = h("button", { type: "button", class: "metagent-popup-primary", id: "metagent-account-sync-now", text: "Sync now" });

  const paint = () => {
    const sync = view.sync;
    const on = sync?.enabled !== false;
    input.checked = on;
    now.disabled = !on;
    state.classList.toggle("is-error", !!sync && (sync.status === "error" || sync.status === "offline"));
    state.textContent = !sync?.ok ? ""
      : !on ? "Sync is off. Settings stay only in this browser."
      : sync.status === "offline" ? "Can't reach MetAgent right now. Changes go up later."
      : sync.status === "error" ? "The settings on your account can't be read with this key. Nothing was changed here."
      : sync.status === "no_account" ? "Waiting for your account."
      : sync.lastSyncAt ? `Last synced ${sinceText(sync.lastSyncAt)}.`
      : "Syncing…";
  };
  const refresh = async (msg) => {
    const r = await send(msg, 20000);
    if (r?.ok) view.sync = r;
    if (view.page === "sync") paint();
  };

  input.addEventListener("change", async () => {
    input.disabled = true;
    await send({ type: MSG.SETTINGS_SYNC_SET, enabled: input.checked }, 20000);
    input.disabled = false;
    await refresh({ type: MSG.SETTINGS_SYNC_GET });
  });
  now.addEventListener("click", async () => {
    now.disabled = true;
    now.textContent = "Syncing…";
    await refresh({ type: MSG.SETTINGS_SYNC_NOW });
    now.textContent = "Sync now";
    now.disabled = view.sync?.enabled === false;
  });

  paint();
  refresh({ type: MSG.SETTINGS_SYNC_GET });
  return pageShell("sync", "Settings sync",
    h("label", { class: "metagent-account-switch-row", for: "metagent-account-sync-switch" },
      h("span", { class: "metagent-account-switch-text", text: "Sync settings across devices" }),
      h("span", { class: "metagent-switch" }, input,
        h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" }))),
    ),
    h("p", { class: "metagent-popup-text", text: "Your Quick Fill strategies, hotkeys and Telegram and Discord chat IDs follow your account to every browser that uses it. Bot tokens stay on this device." }),
    h("p", { class: "metagent-popup-hint", text: "They are encrypted with your account key before they leave this browser, so MetAgent can't read them." }),
    state,
    now,
  );
}

// Key backup: the account key in the browser's own sync storage, on/off
function backupPage() {
  const input = /** @type {HTMLInputElement} */ (h("input", {
    type: "checkbox", id: "metagent-account-backup-switch", class: "metagent-switch-input", role: "switch",
    "aria-label": "Back up account key in browser sync", checked: view.backup?.enabled !== false,
  }));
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
  const refresh = async () => {
    const r = await send({ type: MSG.ACCOUNT_BACKUP_GET });
    if (r?.ok) view.backup = r;
    if (view.page === "backup") paint();
  };

  input.addEventListener("change", async () => {
    input.disabled = true;
    await send({ type: MSG.ACCOUNT_BACKUP_SET, enabled: input.checked });
    input.disabled = false;
    await refresh();
  });

  paint();
  refresh();
  return pageShell("backup", "Key backup",
    h("label", { class: "metagent-account-switch-row", for: "metagent-account-backup-switch" },
      h("span", { class: "metagent-account-switch-text", text: "Back up account key in browser sync" }),
      h("span", { class: "metagent-switch" }, input,
        h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" }))),
    ),
    h("p", { class: "metagent-popup-text", text: "Keeps your account after a reinstall or on a new computer: MetAgent signs back in by itself. This only works if browser sync is on (Firefox Account or Google account, with extensions/add-ons synced)." }),
    h("p", { class: "metagent-popup-hint", text: "Firefox encrypts synced data end to end. Chrome's sync can be read by Google unless you set a sync passphrase. Telegram and Discord bot tokens are never synced." }),
    h("p", { class: "metagent-popup-hint", text: "Turning it off removes the backup for every browser that uses the same sync." }),
    state,
  );
}

// Use an existing account
function restorePage() {
  const input = h("input", {
    type: "text",
    id: "metagent-account-key-input",
    class: "metagent-account-input",
    autocomplete: "off",
    spellcheck: "false",
    placeholder: "MA-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX",
    "aria-describedby": "metagent-account-restore-note",
  });
  const note = h("p", { class: "metagent-popup-hint", id: "metagent-account-restore-note", role: "status", "aria-live": "polite" });
  const btn = h("button", { type: "button", class: "metagent-popup-primary", text: "Switch to this account" });
  const KEY_RE = /^(MA)?[0-9A-HJ-NP-Z]{24}$/;

  const fail = (text) => {
    note.textContent = text;
    note.classList.add("is-error");
    input.setAttribute("aria-invalid", "true");
  };

  const submit = async () => {
    note.classList.remove("is-error");
    input.removeAttribute("aria-invalid");
    const raw = input.value.toUpperCase().replace(/[\s-]/g, "");
    if (!KEY_RE.test(raw) || /U/.test(raw.replace(/^MA/, ""))) {
      fail("That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters.");
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "Switching…";
    note.textContent = "";
    const r = await send({ type: MSG.ACCOUNT_RESTORE, accountKey: input.value }, 20000);
    btn.disabled = false;
    btn.textContent = "Switch to this account";
    if (r?.ok) {
      input.value = "";
      view.devices = null;
      view.status = null;
      view.from = null;
      renderMain();
      await load();
      return;
    }
    const error = r?.error;
    if (error === "invalid_key") fail("That key doesn't match any account.");
    else if (error === "bad_key") fail("That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters.");
    else if (error === "rate_limited") fail("Too many tries. Wait a minute, then try again.");
    else fail("Can't reach MetAgent right now. Try again in a moment.");
    input.focus();
  };

  btn.addEventListener("click", submit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); submit(); }
  });

  return pageShell("restore", "Use an existing account",
    h("p", { class: "metagent-popup-text", text: "Enter the account key from your other browser." }),
    h("label", { class: "metagent-account-label", for: "metagent-account-key-input", text: "Account key" }),
    input,
    btn,
    note,
    h("p", { class: "metagent-popup-hint", text: "This browser leaves its current account. Your stats from this browser move with it." }),
    h("p", { class: "metagent-popup-hint", text: "This browser's strategies, hotkeys and alert settings are replaced by the account's (if it has any)." }),
  );
}

// ── Loading ──

/** @param {Promise<any> | null} [cachedP] the last known values (MSG.ACCOUNT_CACHED), shown until the fresh ones arrive */
async function load(cachedP = null) {
  const seq = ++view.seq;
  let fresh = false;
  cachedP?.then((c) => {
    if (fresh || seq !== view.seq || !c?.ok || c.status !== "ready") return;
    view.status = { ok: true, status: "ready", plan: c.plan, deviceId: c.deviceId };
    if (Array.isArray(c.devices)) view.devices = c.devices;
    if (!view.page) renderMain();
  });
  // Together: the devices don't wait for the plan (the background waits for a sign-up in progress)
  const [st, d, sync] = await Promise.all([
    send({ type: MSG.ACCOUNT_GET }), send({ type: MSG.ACCOUNT_DEVICES }), send({ type: MSG.SETTINGS_SYNC_GET }),
  ]);
  // After ACCOUNT_GET: a sign-up or restore has written the backup by then
  const backup = await send({ type: MSG.ACCOUNT_BACKUP_GET });
  fresh = true;
  if (seq !== view.seq) return;
  if (sync?.ok) view.sync = sync;
  if (backup?.ok) view.backup = backup;
  view.status = st?.ok ? st : { status: "offline" };
  // A failed devices answer keeps the last known count
  if (view.status.status === "ready" && d?.ok && Array.isArray(d.devices)) view.devices = d.devices;
  if (!view.page) renderMain();
}

/** Shows the Account tab (main view, fresh from the background). `from`: the row to focus. */
export function renderAccount(from = null) {
  view.page = null;
  const cachedP = send({ type: MSG.ACCOUNT_CACHED }, 2000);
  view.stats = statsBox({ cached: cachedP.then((c) => (c?.ok ? c.stats : null)) }); // fresh numbers each time the tab is shown
  view.from = from && SECTIONS.some((s) => s.id === from) ? from : null;
  renderMain();
  load(cachedP);
}

/** Called on every popup open: makes the invisible account if there is none, and loads the Account tab's values ahead (no UI). */
export function ensureAccount() {
  send({ type: MSG.ACCOUNT_GET, warm: true });
}
