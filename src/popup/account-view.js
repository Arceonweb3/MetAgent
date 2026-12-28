import { ask, MSG, canonicalAccountKey } from "../shared/protocol.js";
import { DATA, requestData } from "../shared/consent.js";
import { h } from "../config.js";
import { icon } from "../ui/icons.js";
import { $ } from "../ui/shadow.js";
import { statsBox } from "./stats-view.js";

const PANEL_ID = "metagent-popup-panel-account";
const ONBOARDING_ID = "metagent-popup-onboarding";
const AUTO_LOCK_CHOICES = [
  { min: 0, label: "When browser restarts", short: "Restart" },
  { min: 15, label: "After 15 minutes", short: "15 min" },
  { min: 60, label: "After 1 hour", short: "1 h" },
];
/** @type {{ page: string | null, status: any, devices: any[] | null, sync: any, backup: any, seq: number, from: string | null, stats: HTMLElement | null }} */
const view = { page: null, status: null, devices: null, sync: null, backup: null, seq: 0, from: null, stats: null };
/** @type {{ open: boolean, mode: string | null, standalone: boolean, hasBackup: boolean, createdKey: string | null, onDone: ((openAccount?: boolean) => void) | null }} */
const ob = { open: false, mode: null, standalone: false, hasBackup: false, createdKey: null, onDone: null };
const SECTIONS = [
  { id: "key", icon: "key", label: "Account key" },
  { id: "devices", icon: "laptop", label: "Devices" },
  { id: "security", icon: "lock", label: "Password & lock" },
  { id: "backup", icon: "refresh", label: "Key backup" },
  { id: "sync", icon: "swap", label: "Settings sync" },
  { id: "restore", icon: "user", label: "Use an existing account" },
];

async function send(msg, timeoutMs = 12000) {
  try { return await ask(msg, { timeoutMs }); } catch { return null; }
}
const NO_CONSENT = "Firefox needs your OK to send sign-in data. Without it, MetAgent works without an account.";
const panel = () => $(PANEL_ID);
const onboardingEl = () => $(ONBOARDING_ID);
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

function securityValue(st) {
  if (!st?.hasPassword) return "Not set";
  const found = AUTO_LOCK_CHOICES.find((c) => c.min === st.autoLockMin) || AUTO_LOCK_CHOICES[0];
  return `On · ${found.short}`;
}

function pwErrorText(err) {
  if (err === "password_short") return "Use at least 8 characters.";
  if (err === "password_long") return "Use 128 characters or fewer.";
  if (err === "wrong_password") return "Wrong password.";
  if (err === "invalid_key") return "That key doesn't match any account.";
  if (err === "bad_key") return "That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters.";
  if (err === "rate_limited") return "Too many tries. Wait a minute, then try again.";
  if (err === "no_backup") return "No synced account found.";
  return "Can't reach MetAgent right now. Try again in a moment.";
}

function checkNewPasswords(pw, pw2) {
  if (pw.length < 8) return "Use at least 8 characters.";
  if (pw.length > 128) return "Use 128 characters or fewer.";
  if (pw !== pw2) return "Passwords don't match.";
  return null;
}

function downloadKeyFile(k) {
  const url = URL.createObjectURL(new Blob([`MetAgent account key\n\n${k}\n\nUse it under Account → Import or Use an existing account to restore MetAgent on another browser. Keep it private.\n`], { type: "text/plain" }));
  const a = h("a", { href: url, download: "metagent-account-key.txt", hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const statusLine = (kind, text) => h("p", { class: `metagent-popup-status is-${kind}`, "aria-live": "polite" },
  h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }), h("span", { text }));
const topBar = (status = null, extra = null) => h("div", { class: "metagent-account-top" },
  h("h2", { class: "metagent-popup-title", text: "Account" }),
  extra ? h("div", { class: "metagent-account-top-right" }, status, extra) : status);
const groupTitle = (text = "Account") => h("p", { class: "metagent-popup-eyebrow metagent-account-group", text });
const pwField = (id, label, autocomplete = "current-password") => {
  const input = /** @type {HTMLInputElement} */ (h("input", { type: "password", id, class: "metagent-account-input", autocomplete }));
  return { input, wrap: h("div", { class: "metagent-account-field" }, h("label", { class: "metagent-account-label", for: id, text: label }), input) };
};

function rowFor(section, value = "") {
  return h("button", { type: "button", id: `metagent-popup-account-row-${section.id}`, class: "metagent-popup-row metagent-popup-menu-row", onclick: () => openPage(section.id) },
    h("span", { class: "metagent-popup-row-icon", "aria-hidden": "true" }, icon(section.icon, { size: 16 })),
    h("span", { class: "metagent-popup-row-text" }, h("span", { class: "metagent-popup-row-label", text: section.label })),
    h("span", { class: "metagent-popup-row-value is-muted", text: value }),
    h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 })));
}

function resetView() {
  view.devices = view.status = view.sync = view.backup = view.stats = view.from = null;
}

async function lockAccount() {
  await send({ type: MSG.ACCOUNT_LOCK });
  resetView();
  renderAccount();
}

function unlockCard() {
  const { input, wrap } = pwField("metagent-account-unlock-pw", "Password", "current-password");
  const note = h("p", { class: "metagent-popup-hint", id: "metagent-account-unlock-note", role: "status", "aria-live": "polite" });
  const btn = /** @type {HTMLButtonElement} */ (h("button", { type: "button", id: "metagent-account-unlock-btn", class: "metagent-popup-primary", text: "Unlock" }));
  const forgot = /** @type {HTMLButtonElement} */ (h("button", { type: "button", id: "metagent-account-forgot", class: "metagent-account-link", text: "Forgot password?" }));
  const confirmBox = h("div", { class: "metagent-account-confirm-box", hidden: true },
    h("p", { class: "metagent-popup-hint", text: "Resetting clears only the locked account vault on this browser so you can import your recovery key again. Local wallets, strategies, and alerts stay intact." }),
    h("div", { class: "metagent-account-actions" },
      h("button", {
        type: "button", id: "metagent-account-reset-confirm", class: "metagent-account-btn is-danger", text: "Reset & import",
        onclick: async () => {
          await send({ type: MSG.ACCOUNT_RESET });
          resetView();
          showOnboarding({ mode: "import", standalone: true, onDone: () => renderAccount() });
        },
      }),
      h("button", { type: "button", class: "metagent-account-btn", text: "Cancel", onclick: () => { confirmBox.hidden = true; forgot.hidden = false; input.focus(); } })));

  const submit = async () => {
    note.classList.remove("is-error");
    input.removeAttribute("aria-invalid");
    if (!input.value) {
      note.textContent = "Enter your password.";
      note.classList.add("is-error");
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "Unlocking…";
    note.textContent = "";
    const r = await send({ type: MSG.ACCOUNT_UNLOCK, password: input.value }, 20000);
    btn.disabled = false;
    btn.textContent = "Unlock";
    if (r?.ok) {
      input.value = "";
      resetView();
      renderAccount();
      return;
    }
    note.textContent = pwErrorText(r?.error);
    note.classList.add("is-error");
    input.setAttribute("aria-invalid", "true");
    input.select();
  };
  btn.addEventListener("click", submit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
  forgot.addEventListener("click", () => { forgot.hidden = true; confirmBox.hidden = false; });

  return h("div", { class: "metagent-popup-card metagent-account-unlock", id: "metagent-account-unlock-card" },
    h("div", { class: "metagent-account-lock-head" }, icon("lock", { size: 16 }), h("span", { class: "metagent-account-switch-text", text: "Unlock your account" })),
    h("p", { class: "metagent-popup-hint", text: "Enter your password to view your recovery key, devices, and cloud sync." }),
    wrap, btn, note, forgot, confirmBox);
}

function setupCard(st) {
  const signedOut = st.status === "signed_out";
  const msg = signedOut
    ? "This browser was signed out from another device. Import your account key or create a new account."
    : "Create an account protected by a local password, or import an existing recovery key.";
  const buttons = [];
  if (st.hasBackup) {
    buttons.push(h("button", {
      type: "button", id: "metagent-account-setup-backup", class: "metagent-popup-primary", text: "Continue with synced account",
      onclick: () => showOnboarding({ mode: "importBackup", standalone: true, hasBackup: true, onDone: () => renderAccount() }),
    }));
  }
  buttons.push(
    h("button", {
      type: "button", id: "metagent-account-setup-create", class: st.hasBackup ? "metagent-account-btn" : "metagent-popup-primary", text: "Create account",
      onclick: () => showOnboarding({ mode: "create", standalone: true, onDone: () => renderAccount() }),
    }),
    h("button", {
      type: "button", id: "metagent-account-setup-import", class: "metagent-account-btn", text: "Import existing account",
      onclick: () => showOnboarding({ mode: "import", standalone: true, onDone: () => renderAccount() }),
    }),
  );
  return h("div", { class: "metagent-popup-card metagent-account-setup-card" },
    h("p", { class: "metagent-popup-text", text: msg }),
    ...buttons);
}

function renderMain() {
  const el = panel();
  if (!el) return;
  view.page = null;
  const focused = el.contains(document.activeElement) ? document.activeElement?.id : "";
  if (!view.from && focused?.startsWith("metagent-popup-account-row-")) view.from = focused.slice("metagent-popup-account-row-".length);
  view.stats ??= statsBox();
  const st = view.status;
  if (!st) el.replaceChildren(topBar(statusLine("idle", "Loading account…")), view.stats);
  else if (st.status === "locked") {
    el.replaceChildren(topBar(statusLine("off", "Locked")), view.stats, groupTitle(), unlockCard());
  } else if (st.status === "needs_setup" || st.status === "skipped" || st.status === "signed_out") {
    el.replaceChildren(topBar(statusLine("idle", st.status === "signed_out" ? "Signed out" : "No account")),
      view.stats, groupTitle(), setupCard(st),
      h("p", { class: "metagent-popup-hint metagent-account-foot", text: "No email, no wallet. Everything free works without an account." }));
  } else if (st.status !== "ready") {
    const retry = h("button", { type: "button", class: "metagent-popup-primary", text: "Try again" });
    retry.addEventListener("click", () => { retry.disabled = true; retry.textContent = "Trying…"; requestData(DATA.auth).then(() => load()); });
    el.replaceChildren(topBar(), view.stats, groupTitle(), h("div", { class: "metagent-popup-card metagent-account-offline", "aria-live": "polite" },
      statusLine("off", "Can't reach MetAgent right now. Everything free keeps working."), retry));
  } else {
    const count = Array.isArray(view.devices) ? (view.devices.length === 1 ? "1 browser" : `${view.devices.length} browsers`) : "";
    const lockBtn = st.hasPassword
      ? h("button", { type: "button", id: "metagent-account-lock-btn", class: "metagent-account-lock-btn", title: "Lock account", onclick: lockAccount },
        icon("lock", { size: 13 }), h("span", { text: "Lock" }))
      : null;
    el.replaceChildren(topBar(statusLine("ok", `Active · ${capitalise(st.plan || "free")} plan`), lockBtn), view.stats, groupTitle(),
      h("div", { class: "metagent-popup-card metagent-popup-rows metagent-account-rows" },
        SECTIONS.map((s) => rowFor(s, s.id === "devices" ? count : s.id === "security" ? securityValue(st) : s.id === "sync" ? syncValue(view.sync) : s.id === "backup" ? backupValue(view.backup) : ""))),
      h("p", { class: "metagent-popup-hint metagent-account-foot", text: "No email, no wallet. Everything free works without an account." }));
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
  const pages = { key: keyPage, devices: devicesPage, security: securityPage, sync: syncPage, backup: backupPage, restore: restorePage };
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
    downloadKeyFile(k);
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
  const seen = relativeTime(d.lastSeen);
  const meta = [seen ? `Last active ${seen}` : "", d.country].filter(Boolean).join(" · ");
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

function securityPage() {
  const hasPw = !!view.status?.hasPassword;
  const note = h("p", { class: "metagent-popup-hint", id: "metagent-account-security-note", role: "status", "aria-live": "polite" });
  const curField = hasPw ? pwField("metagent-account-pw-cur", "Current password", "current-password") : null;
  const newField = pwField("metagent-account-pw-new", hasPw ? "New password (8+ characters)" : "Password (8+ characters)", "new-password");
  const confirmField = pwField("metagent-account-pw-confirm", "Confirm password", "new-password");
  const saveBtn = /** @type {HTMLButtonElement} */ (h("button", { type: "button", id: "metagent-account-pw-save", class: "metagent-popup-primary", text: hasPw ? "Update password" : "Set password" }));

  const nodes = [];
  if (hasPw) {
    let curMin = view.status?.autoLockMin ?? 0;
    const opts = AUTO_LOCK_CHOICES.map((c) => h("button", {
      type: "button", role: "radio", class: "metagent-account-autolock-btn", "data-min": String(c.min),
      "aria-checked": c.min === curMin ? "true" : "false", text: c.label,
      onclick: async () => {
        const r = await send({ type: MSG.ACCOUNT_AUTOLOCK_SET, minutes: c.min });
        if (view.page !== "security" || !r?.ok) return;
        curMin = r.autoLockMin;
        if (view.status) view.status.autoLockMin = curMin;
        for (const o of opts) o.setAttribute("aria-checked", Number(o.dataset.min) === curMin ? "true" : "false");
        note.classList.remove("is-error");
        note.textContent = `Auto-lock set to ${c.label.toLowerCase()}.`;
      },
    }));
    nodes.push(
      h("span", { class: "metagent-account-label", text: "Auto-lock" }),
      h("div", { class: "metagent-account-autolock", role: "radiogroup", "aria-label": "Auto-lock" }, ...opts),
      h("div", { class: "metagent-account-divider" }),
    );
  } else {
    nodes.push(h("p", { class: "metagent-popup-text", text: "Set a local password so your account locks automatically when you restart your browser." }));
  }

  const submit = async () => {
    note.classList.remove("is-error");
    const err = checkNewPasswords(newField.input.value, confirmField.input.value);
    if (err) {
      note.textContent = err;
      note.classList.add("is-error");
      newField.input.focus();
      return;
    }
    if (curField && !curField.input.value) {
      note.textContent = "Enter your current password.";
      note.classList.add("is-error");
      curField.input.focus();
      return;
    }
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
    const r = await send({ type: MSG.ACCOUNT_SET_PASSWORD, currentPassword: curField?.input.value || "", newPassword: newField.input.value }, 20000);
    saveBtn.disabled = false;
    saveBtn.textContent = hasPw ? "Update password" : "Set password";
    if (view.page !== "security") return;
    if (r?.ok) {
      if (curField) curField.input.value = "";
      newField.input.value = confirmField.input.value = "";
      if (!hasPw) {
        if (view.status) { view.status.hasPassword = true; view.status.autoLockMin = 0; }
        openPage("security");
        const n = $("metagent-account-security-note");
        if (n) n.textContent = "Password set. Your account now locks when the browser restarts.";
        return;
      }
      note.textContent = "Password updated.";
      return;
    }
    note.textContent = pwErrorText(r?.error);
    note.classList.add("is-error");
  };
  saveBtn.addEventListener("click", submit);
  confirmField.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });
  if (curField) nodes.push(curField.wrap);
  nodes.push(newField.wrap, confirmField.wrap, saveBtn, note);
  if (hasPw) {
    nodes.push(h("button", { type: "button", id: "metagent-account-lock-now", class: "metagent-account-btn", text: "Lock account now", onclick: lockAccount }));
  }
  return pageShell("security", "Password & lock", ...nodes);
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
    const allowedP = enabled ? requestData(DATA.technical) : null;
    paint();
    if (allowedP && !(await allowedP)) {
      if (seq !== view.seq || view.page !== "sync") return;
      busy = false;
      paint();
      state.textContent = "Sync stays off: Firefox needs your OK to send technical data.";
      state.classList.add("is-error");
      return;
    }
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
  const useThisBtn = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "metagent-account-btn", id: "metagent-account-backup-overwrite", text: "Back up this account instead", hidden: true }));
  let busy = false;
  const paint = () => {
    const b = view.backup;
    input.checked = b?.enabled !== false;
    input.disabled = busy;
    useThisBtn.hidden = !(b?.ok && b.state === "other_account");
    useThisBtn.disabled = busy;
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
    const seq = ++view.seq;
    const r = await send({ type: MSG.ACCOUNT_BACKUP_GET });
    if (seq !== view.seq || view.page !== "backup") return;
    if (r?.ok) view.backup = r;
    paint();
  };
  const setBackup = async (enabled) => {
    if (busy) return;
    busy = true;
    const seq = ++view.seq;
    paint();
    await send({ type: MSG.ACCOUNT_BACKUP_SET, enabled });
    if (seq !== view.seq || view.page !== "backup") return;
    const r = await send({ type: MSG.ACCOUNT_BACKUP_GET });
    if (seq !== view.seq || view.page !== "backup") return;
    if (r?.ok) view.backup = r;
    busy = false;
    paint();
  };
  input.addEventListener("change", () => setBackup(input.checked));
  useThisBtn.addEventListener("click", () => setBackup(true));
  paint();
  refresh();
  return pageShell("backup", "Key backup", row,
    h("p", { class: "metagent-popup-text", text: "Signs you back in automatically on your other synced browsers (and after a reinstall in Firefox) when browser sync is on with extensions/add-ons synced." }),
    h("p", { class: "metagent-popup-hint", text: "Removing the extension in Chrome or Chromium (or any local unpacked install) wipes browser sync storage too — save your Account key to restore after a reinstall." }),
    h("p", { class: "metagent-popup-hint", text: "Firefox encrypts synced data end to end. Chrome's sync can be read by Google unless you set a sync passphrase. Telegram and Discord bot tokens are never synced." }),
    h("p", { class: "metagent-popup-hint", text: "Turning it off removes the backup for every browser that uses the same sync." }), state, useThisBtn);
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
    if (!(await requestData(DATA.auth))) { fail(NO_CONSENT); return; }
    btn.disabled = true;
    btn.textContent = "Switching…";
    note.textContent = "";
    const r = await send({ type: MSG.ACCOUNT_RESTORE, accountKey: canonical }, 20000);
    btn.disabled = false;
    btn.textContent = "Switch to this account";
    if (view.page !== "restore") return;
    if (r?.ok) {
      input.value = "";
      resetView();
      renderMain();
      await load();
      return;
    }
    fail(pwErrorText(r?.error));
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

function setBgInert(on) {
  for (const sel of [".metagent-popup-main", "#metagent-popup-nav"]) {
    const el = /** @type {HTMLElement | null} */ (document.querySelector(sel));
    if (el) el.inert = on;
  }
}

function closeOnboarding(openAccount = false) {
  const el = onboardingEl();
  if (el) { el.hidden = true; el.replaceChildren(); }
  setBgInert(false);
  const done = ob.onDone;
  ob.open = false; ob.mode = null; ob.createdKey = null; ob.onDone = null;
  done?.(openAccount);
}

export function onboardingBack() {
  if (!ob.open) return false;
  if (ob.mode === "saveKey") return true;
  if (ob.mode === "welcome") return false;
  if (ob.standalone) closeOnboarding(false);
  else renderOnboarding("welcome");
  return true;
}

function renderOnboarding(mode) {
  const el = onboardingEl();
  if (!el) return;
  ob.open = true;
  ob.mode = mode;
  setBgInert(true);
  el.hidden = false;

  if (mode === "welcome") {
    const skipBtn = h("button", {
      type: "button", id: "metagent-onboarding-skip", class: "metagent-account-link", text: "Skip for now",
      onclick: async () => { await send({ type: MSG.ACCOUNT_SKIP }); closeOnboarding(false); },
    });
    const btns = [];
    if (ob.hasBackup) {
      btns.push(h("button", { type: "button", id: "metagent-onboarding-backup", class: "metagent-popup-primary", text: "Continue with synced account", onclick: () => renderOnboarding("importBackup") }));
    }
    btns.push(
      h("button", { type: "button", id: "metagent-onboarding-create", class: ob.hasBackup ? "metagent-account-btn" : "metagent-popup-primary", text: "Create account", onclick: () => renderOnboarding("create") }),
      h("button", { type: "button", id: "metagent-onboarding-import", class: "metagent-account-btn", text: "Import existing account", onclick: () => renderOnboarding("import") }),
      skipBtn,
    );
    el.replaceChildren(h("div", { class: "metagent-onboarding-center" },
      h("div", { class: "metagent-onboarding-badge", "aria-hidden": "true" }, icon("lock", { size: 22 })),
      h("h1", { class: "metagent-onboarding-title", text: "Welcome to MetAgent" }),
      h("p", { class: "metagent-popup-text metagent-onboarding-sub", text: "Create an anonymous account locked with a password, or import your recovery key." }),
      h("div", { class: "metagent-popup-card metagent-onboarding-card" }, ...btns),
      h("p", { class: "metagent-popup-hint metagent-onboarding-foot", text: "No email, no wallet. Free scanner, Portfolio & alerts work even if you skip." })));
    /** @type {HTMLElement | null} */ (btns[0])?.focus({ preventScroll: true });
    return;
  }

  const backBtn = h("button", { type: "button", class: "metagent-popup-back", "aria-label": "Back", onclick: () => onboardingBack() }, icon("chevronLeft", { size: 18 }));

  if (mode === "saveKey") {
    const k = ob.createdKey || "";
    const copyBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Copy" });
    const dlBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Download as file" });
    const note = h("p", { class: "metagent-popup-hint", role: "status", "aria-live": "polite" });
    const check = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox", id: "metagent-onboarding-saved", class: "metagent-onboarding-checkbox" }));
    const doneBtn = /** @type {HTMLButtonElement} */ (h("button", { type: "button", id: "metagent-onboarding-done", class: "metagent-popup-primary", text: "Continue", disabled: true, onclick: () => closeOnboarding(false) }));
    copyBtn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(k); note.textContent = "Copied. Paste it into your password manager."; }
      catch { note.textContent = "Couldn't copy. Download or copy it by hand."; }
    });
    dlBtn.addEventListener("click", () => { downloadKeyFile(k); note.textContent = "Saved as metagent-account-key.txt."; });
    check.addEventListener("change", () => { doneBtn.disabled = !check.checked; });
    el.replaceChildren(h("div", { class: "metagent-onboarding-inner" },
      h("h1", { class: "metagent-onboarding-title", text: "Save your recovery key" }),
      h("div", { class: "metagent-popup-card" },
        h("p", { class: "metagent-popup-text", text: "This key is the only way to recover your account if you forget your password or reinstall the extension." }),
        h("code", { class: "metagent-account-key", id: "metagent-onboarding-created-key", text: k }),
        h("div", { class: "metagent-account-actions" }, copyBtn, dlBtn),
        note,
        h("label", { class: "metagent-account-check", for: "metagent-onboarding-saved" }, check, h("span", { text: "I saved my account key" })),
        doneBtn)));
    copyBtn.focus({ preventScroll: true });
    return;
  }

  const isImport = mode === "import" || mode === "importBackup";
  const keyInput = mode === "import"
    ? h("input", { type: "text", id: "metagent-onboarding-key", class: "metagent-account-input", autocomplete: "off", spellcheck: "false", placeholder: "MA-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" })
    : null;
  const pw1 = pwField("metagent-onboarding-pw", "Password (8+ characters)", "new-password");
  const pw2 = pwField("metagent-onboarding-pw2", "Confirm password", "new-password");
  const note = h("p", { class: "metagent-popup-hint", id: "metagent-onboarding-note", role: "status", "aria-live": "polite" });
  const submitBtn = /** @type {HTMLButtonElement} */ (h("button", { type: "button", id: "metagent-onboarding-submit", class: "metagent-popup-primary", text: isImport ? "Import & unlock" : "Create account" }));

  const submit = async () => {
    note.classList.remove("is-error");
    let canonical = "";
    if (keyInput) {
      canonical = canonicalAccountKey(/** @type {HTMLInputElement} */ (keyInput).value) || "";
      if (!canonical) {
        note.textContent = pwErrorText("bad_key");
        note.classList.add("is-error");
        keyInput.focus();
        return;
      }
    }
    const err = checkNewPasswords(pw1.input.value, pw2.input.value);
    if (err) {
      note.textContent = err;
      note.classList.add("is-error");
      pw1.input.focus();
      return;
    }
    if (!(await requestData(DATA.auth))) {
      note.textContent = NO_CONSENT;
      note.classList.add("is-error");
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = isImport ? "Importing…" : "Creating…";
    note.textContent = "";
    const r = isImport
      ? await send({ type: MSG.ACCOUNT_IMPORT, accountKey: canonical, useBackup: mode === "importBackup", password: pw1.input.value }, 20000)
      : await send({ type: MSG.ACCOUNT_CREATE, password: pw1.input.value }, 20000);
    submitBtn.disabled = false;
    submitBtn.textContent = isImport ? "Import & unlock" : "Create account";
    if (!ob.open) return;
    if (r?.ok) {
      if (!isImport && r.accountKey) { ob.createdKey = r.accountKey; renderOnboarding("saveKey"); return; }
      closeOnboarding(false);
      return;
    }
    note.textContent = pwErrorText(r?.error);
    note.classList.add("is-error");
  };
  submitBtn.addEventListener("click", submit);
  pw2.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } });

  const fields = [];
  if (keyInput) fields.push(h("div", { class: "metagent-account-field" }, h("label", { class: "metagent-account-label", for: "metagent-onboarding-key", text: "Account key" }), keyInput));
  fields.push(pw1.wrap, pw2.wrap, submitBtn, note,
    h("p", { class: "metagent-popup-hint", text: "Your password locks your account when you restart your browser." }));
  const title = mode === "importBackup" ? "Unlock synced account" : mode === "import" ? "Import existing account" : "Create password";
  el.replaceChildren(h("div", { class: "metagent-onboarding-inner" },
    h("div", { class: "metagent-account-head" }, backBtn, h("h1", { class: "metagent-onboarding-title", text: title })),
    h("div", { class: "metagent-popup-card" }, ...fields)));
  /** @type {HTMLElement} */ (keyInput || pw1.input).focus({ preventScroll: true });
}

/** @param {{ mode?: string, standalone?: boolean, hasBackup?: boolean, onDone?: ((openAccount?: boolean) => void) | null }} [opts] */
function showOnboarding({ mode = "welcome", standalone = false, hasBackup = false, onDone = null } = {}) {
  ob.standalone = standalone;
  ob.hasBackup = hasBackup;
  ob.onDone = onDone;
  renderOnboarding(mode);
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
  const st = await send({ type: MSG.ACCOUNT_GET });
  fresh = true;
  if (seq !== view.seq) return;
  view.status = st?.ok ? st : { status: "offline" };
  if (view.status.status === "ready") {
    const [d, sync, backup] = await Promise.all([
      send({ type: MSG.ACCOUNT_DEVICES }),
      send({ type: MSG.SETTINGS_SYNC_GET }),
      send({ type: MSG.ACCOUNT_BACKUP_GET }),
    ]);
    if (seq !== view.seq) return;
    if (d?.ok && Array.isArray(d.devices)) view.devices = d.devices;
    if (sync?.ok) view.sync = sync;
    if (backup?.ok) view.backup = backup;
  }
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

/** @param {{ requestedTab?: string | null, onDone?: ((openAccount?: boolean) => void) | null }} [opts] */
export async function maybeShowOnboarding({ requestedTab = null, onDone = null } = {}) {
  const st = await send({ type: MSG.ACCOUNT_STATE });
  if (!st?.ok) return;
  if (st.state === "unlocked" || st.state === "legacy") {
    send({ type: MSG.ACCOUNT_GET, warm: true });
    return;
  }
  if (st.state === "needs_setup" && !requestedTab) {
    showOnboarding({ mode: "welcome", standalone: false, hasBackup: !!st.hasBackup, onDone });
  }
}
