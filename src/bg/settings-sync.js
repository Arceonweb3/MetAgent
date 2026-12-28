// Encrypted per-account settings sync (Quick Fill, hotkeys, chat/user IDs; bot tokens stay local)
import { DATA } from "../shared/consent.js";
import {
  KEYS, ACCOUNT_API_URL, isObj, readTelegramSettings, readDiscordSettings, isTelegramChatId, isDiscordSnowflake,
} from "../shared/protocol.js";
import { sanitizeSettings } from "../quickfill/defaults.js";
import { sanitizeHotkeyMap } from "../shared/hotkey.js";
import { defaultHotkeys } from "../state.js";

export const SETTINGS_SYNC_CONFIG = Object.freeze({ timeoutMs: 8000, debounceMs: 3000, maxTries: 3 });
const MAX_FUTURE_SKEW_MS = 86_400_000;
const clampAt = (v, t) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return 0;
  const n = Math.floor(v);
  return Number.isSafeInteger(n) && n <= t + MAX_FUTURE_SKEW_MS ? n : Math.max(0, t);
};

export const SECTIONS = Object.freeze(["quickfill", "hotkeys", "telegram", "discord"]);
export const SECTION_KEYS = Object.freeze({
  quickfill: [KEYS.quickfill],
  hotkeys: [KEYS.hotkeys],
  telegram: [KEYS.tgChatId, KEYS.tgEnabled], // bot tokens stay local
  discord: [KEYS.dcUserId, KEYS.dcEnabled],
});
export const SYNCED_KEYS = Object.freeze(Object.values(SECTION_KEYS).flat());

const enc = new TextEncoder();

/**
 * @param {typeof fetch} fetchImpl @param {string} url
 * @param {{ method?: string, token?: string | null, body?: any, timeoutMs?: number }} [opts]
 */
export async function accountApiCall(fetchImpl, url, { method = "GET", token = null, body, timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    /** @type {Record<string, string>} */
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetchImpl(url, {
      method, headers, signal: ctrl.signal, credentials: "omit", cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = /** @type {any} */ (null);
    try { json = await res.json(); } catch {}
    return { status: res.status, body: json };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(text) {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

async function deriveHkdfKey(accountKey, accountId, salt, derivedType, usages, subtle) {
  const ikm = await subtle.importKey("raw", enc.encode(accountKey), "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode(salt), info: enc.encode(accountId) },
    ikm, derivedType, false, usages
  );
}

export const settingsKey = (accountKey, accountId, subtle = crypto.subtle) =>
  deriveHkdfKey(accountKey, accountId, "metagent-settings-v1", { name: "AES-GCM", length: 256 }, ["encrypt", "decrypt"], subtle);

const fingerprintKey = (accountKey, accountId, subtle = crypto.subtle) =>
  deriveHkdfKey(accountKey, accountId, "metagent-settings-fp-v1", { name: "HMAC", hash: "SHA-256", length: 256 }, ["sign"], subtle);

export async function encryptSettings(plain, key, accountId, cryptoImpl = crypto) {
  const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
  const ct = await cryptoImpl.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(accountId), tagLength: 128 },
    key, enc.encode(JSON.stringify(plain))
  );
  return `v1.${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}

export async function decryptSettings(blob, key, accountId, subtle = crypto.subtle) {
  try {
    const parts = typeof blob === "string" ? blob.split(".") : [];
    if (parts.length !== 3 || parts[0] !== "v1") return null;
    const iv = fromB64url(parts[1]);
    if (iv.length !== 12) return null;
    const pt = await subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(accountId), tagLength: 128 },
      key, fromB64url(parts[2])
    );
    const data = JSON.parse(new TextDecoder().decode(pt));
    return isObj(data) && data.v === 1 && isObj(data.sections) ? data : null;
  } catch {
    return null;
  }
}

const sanitizeMainHotkeys = (input) => sanitizeHotkeyMap(input, defaultHotkeys);

function readSection(name, all) {
  const present = SECTION_KEYS[name].some((k) => all[k] !== undefined);
  if (name === "quickfill") return { present, data: present ? all[KEYS.quickfill] : null };
  if (name === "hotkeys") return { present, data: present ? all[KEYS.hotkeys] : null };
  if (name === "telegram") {
    const t = readTelegramSettings(all);
    return { present, data: { chatId: t.chatId, enabled: t.enabled } };
  }
  const d = readDiscordSettings(all);
  return { present, data: { userId: d.userId, enabled: d.enabled } };
}

const TOKEN_SECTIONS = new Set(["telegram", "discord"]);
const carriesToken = (name, data) => TOKEN_SECTIONS.has(name) && isObj(data) && "token" in data;
function withoutToken(name, data) {
  if (!carriesToken(name, data)) return data;
  const { token, ...rest } = data;
  return rest;
}

const optional = (v, check) => v === "" || check(v);

export function sectionEntries(name, data) {
  if (name === "quickfill") return isObj(data) ? { [KEYS.quickfill]: sanitizeSettings(data) } : null;
  if (name === "hotkeys") return isObj(data) ? { [KEYS.hotkeys]: sanitizeMainHotkeys(data) } : null;
  if (!isObj(data) || typeof data.enabled !== "boolean") return null;
  if (name === "telegram") {
    if (typeof data.chatId !== "string" || !optional(data.chatId, isTelegramChatId)) return null;
    return { [KEYS.tgChatId]: data.chatId, [KEYS.tgEnabled]: data.enabled };
  }
  if (name === "discord") {
    if (typeof data.userId !== "string" || !optional(data.userId, isDiscordSnowflake)) return null;
    return { [KEYS.dcUserId]: data.userId, [KEYS.dcEnabled]: data.enabled };
  }
  return null;
}

// Sorted-key JSON so chrome.storage key reordering never triggers false edits
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
const sameJson = (a, b) => canonical(a) === canonical(b);

/**
 * @param {{
 *   area: { get(k: any): Promise<any>, set(v: object): Promise<void> },
 *   currentAccount: () => Promise<{ accountId: string, deviceToken: string, accountKey: string } | null>,
 *   dropToken: (token: string) => Promise<void>,
 *   fetchImpl?: typeof fetch, now?: () => number, baseUrl?: string,
 *   allowed?: (type: string) => Promise<boolean>,
 * }} deps
 */
export function createSettingsSync(deps) {
  const { area, currentAccount, dropToken, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), baseUrl = ACCOUNT_API_URL, allowed = async () => true } = deps;
  // The device token and the (encrypted) settings both leave the browser here
  const maySync = async () => (await allowed(DATA.auth)) && (await allowed(DATA.technical));

  const call = (method, token, body) =>
    accountApiCall(fetchImpl, `${baseUrl}/v1/settings`, { method, token, body, timeoutMs: SETTINGS_SYNC_CONFIG.timeoutMs })
      .then((r) => r || { status: 0, body: null });

  /** @type {Promise<unknown>} */
  let lock = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  function exclusive(fn) {
    const p = lock.then(fn, fn);
    lock = p.catch(() => {});
    return p;
  }

  async function loadState() {
    try {
      const s = (await area.get(KEYS.settingsSync))?.[KEYS.settingsSync];
      if (!isObj(s)) return {};
      const known = isObj(s.known) ? Object.fromEntries(Object.entries(s.known).filter(([, v]) => typeof v === "string")) : {};
      return { ...s, known };
    } catch {
      return {};
    }
  }
  const saveState = (state) => area.set({ [KEYS.settingsSync]: state }).catch(() => {});
  async function patchState(patch) {
    const s = { ...(await loadState()), ...patch };
    await saveState(s);
    return s;
  }

  const readAll = async () => (await area.get(SYNCED_KEYS)) || {};
  let keyCache = { id: "", key: /** @type {CryptoKey | null} */ (null) };
  async function keyFor(account) {
    const id = `${account.accountId}|${account.accountKey}`;
    if (keyCache.id !== id) keyCache = { id, key: await settingsKey(account.accountKey, account.accountId) };
    return /** @type {CryptoKey} */ (keyCache.key);
  }
  let fpCache = { id: "", key: /** @type {CryptoKey | null} */ (null) };
  async function fingerprint(account, data) {
    const id = `${account.accountId}|${account.accountKey}`;
    if (fpCache.id !== id) fpCache = { id, key: await fingerprintKey(account.accountKey, account.accountId) };
    const mac = await crypto.subtle.sign("HMAC", /** @type {CryptoKey} */ (fpCache.key), enc.encode(canonical(data)));
    return b64url(new Uint8Array(mac));
  }

  let applyingRemote = 0;
  /** @type {Map<string, { value: any, at: number }>} */
  const recentRemoteWrites = new Map();

  /** @param {"merge" | "accountWins"} mode */
  async function runOnce(mode) {
    let state = await loadState();
    if (state.enabled === false || !(await maySync())) return;
    const account = await currentAccount();
    if (!account) { await patchState({ status: "no_account" }); return; }

    if (state.accountId !== account.accountId) {
      state = { enabled: state.enabled, accountId: account.accountId, revision: 0, at: {}, known: {}, lastSyncAt: null };
      await saveState(state);
    }
    const tStart = now();
    /** @type {Record<string, number>} */
    const at = {};
    for (const name of SECTIONS) {
      if (state.at && state.at[name] !== undefined) at[name] = clampAt(state.at[name], tStart);
    }
    const known = { ...(state.known || {}) };
    let all = await readAll();
    /** @type {Record<string, { present: boolean, data: any }>} */
    const local = {};
    let offlineEdits = false;
    for (const name of SECTIONS) {
      local[name] = readSection(name, all);
      const changed = name in known ? (await fingerprint(account, local[name].data)) !== known[name] : local[name].present;
      if (changed) {
        const nextAt = name in known ? Math.max((at[name] || 0) + 1, now()) : (at[name] || 1);
        if (at[name] !== nextAt) { at[name] = nextAt; offlineEdits = true; }
      }
    }
    if (offlineEdits) { state = { ...state, at }; await saveState(state); }

    const key = await keyFor(account);
    for (let attempt = 0; attempt < SETTINGS_SYNC_CONFIG.maxTries; attempt++) {
      const got = await call("GET", account.deviceToken);
      if (got.status === 401) { await dropToken(account.deviceToken); await patchState({ status: "no_account" }); return; }
      if (got.status !== 200 || !isObj(got.body) || !Number.isSafeInteger(got.body.revision)) {
        await patchState({ status: got.status === 0 ? "offline" : "pending" });
        return;
      }
      const revision = got.body.revision;
      /** @type {Record<string, { at: number, data: any }>} */
      let remote = {};
      if (revision > 0) {
        const plain = await decryptSettings(got.body.blob, key, account.accountId);
        if (!plain) { await patchState({ status: "error" }); return; }
        remote = plain.sections;
      }

      const tNow = now();
      const freshAll = await readAll();
      /** @type {Set<string>} */
      const editedInFlight = new Set();
      for (const name of SECTIONS) {
        const fresh = readSection(name, freshAll);
        if (fresh.present !== local[name].present || !sameJson(fresh.data, local[name].data)) {
          local[name] = fresh;
          at[name] = Math.max((at[name] || 0) + 1, tNow);
          editedInFlight.add(name);
        }
      }
      all = freshAll;

      const merged = /** @type {Record<string, { at: number, data: any }>} */ ({});
      const writes = /** @type {Record<string, any>} */ ({});
      const kept = /** @type {Set<string>} */ (new Set());
      let upload = false;
      for (const name of SECTIONS) {
        const raw = isObj(remote[name]) && Number.isFinite(remote[name].at) ? remote[name] : null;
        const safeAt = raw ? clampAt(raw.at, tNow) : 0;
        if (raw && (carriesToken(name, raw.data) || safeAt !== raw.at)) upload = true;
        const r = raw ? { at: safeAt, data: withoutToken(name, raw.data) } : null;
        const entries = r ? sectionEntries(name, r.data) : null;
        const hasLocal = local[name].present || name in known;
        if (r && entries && !editedInFlight.has(name) && (mode === "accountWins" || !hasLocal || r.at >= (at[name] || 0))) {
          merged[name] = { at: r.at, data: r.data };
          if (!local[name].present || !sameJson(readSection(name, { ...all, ...entries }).data, local[name].data)) Object.assign(writes, entries);
          at[name] = r.at;
          kept.add(name);
        } else if (hasLocal) {
          merged[name] = { at: at[name] || 1, data: local[name].data };
          kept.add(name);
          if (!r || !sameJson(r.data, local[name].data) || r.at !== merged[name].at) upload = true;
        } else if (r) {
          merged[name] = r;
        }
      }

      Object.assign(all, writes);
      for (const name of kept) {
        local[name] = readSection(name, all);
        known[name] = await fingerprint(account, local[name].data);
      }
      if (Object.keys(writes).length) {
        await saveState({ ...state, at, known, revision, status: "pending" });
        applyingRemote++;
        const writtenAt = now();
        for (const [k, v] of Object.entries(writes)) recentRemoteWrites.set(k, { value: v, at: writtenAt });
        try { await area.set(writes); } finally { applyingRemote--; }
      }

      if (!upload) {
        await saveState({ ...state, at, known, revision, lastSyncAt: now(), status: "synced" });
        return;
      }
      const blob = await encryptSettings({ v: 1, sections: merged }, key, account.accountId);
      const put = await call("PUT", account.deviceToken, { baseRevision: revision, blob });
      if (put.status === 200 && Number.isSafeInteger(put.body?.revision)) {
        await saveState({ ...state, at, known, revision: put.body.revision, lastSyncAt: now(), status: "synced" });
        return;
      }
      if (put.status === 401) { await dropToken(account.deviceToken); await patchState({ status: "no_account" }); return; }
      if (put.status !== 409) {
        await saveState({ ...state, at, known, revision, status: put.status === 0 ? "offline" : "pending" });
        return;
      }
      state = { ...state, at, known, revision };
      mode = "merge";
    }
    await saveState({ ...state, status: "pending" });
  }

  /** @type {Promise<void> | null} */
  let running = null;
  let again = /** @type {"merge" | "accountWins" | null} */ (null);
  function sync(mode = /** @type {"merge" | "accountWins"} */ ("merge")) {
    if (running) {
      if (again !== "accountWins") again = mode;
      return running;
    }
    running = (async () => {
      const once = (m) => exclusive(async () => {
        try { await runOnce(m); } catch { await patchState({ status: "pending" }).catch(() => {}); }
      });
      await once(mode);
      while (again) {
        const next = again;
        again = null;
        await once(next);
      }
    })().finally(() => { running = null; });
    return running;
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** @param {number} [delay] */
  function syncSoon(delay = SETTINGS_SYNC_CONFIG.debounceMs) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; sync().catch(() => {}); }, delay);
  }

  async function status() {
    const s = await loadState();
    const enabled = s.enabled !== false && await maySync();
    const account = await currentAccount().catch(() => null);
    let st = !enabled ? "off" : !account ? "no_account" : (s.accountId === account.accountId ? s.status : null) || "pending";
    if (enabled && account && s.accountId === account.accountId && st === "synced" && timer) st = "pending";
    return { ok: true, enabled, status: st, lastSyncAt: enabled && s.accountId === account?.accountId ? s.lastSyncAt ?? null : null };
  }

  return {
    sync,
    syncSoon,
    status,
    /** @param {Record<string, { newValue?: any }> | null} [changes] */
    isApplyingRemote(changes = null) {
      if (applyingRemote > 0) return true;
      if (!changes || !recentRemoteWrites.size) return false;
      const t = now();
      for (const [k, entry] of recentRemoteWrites) if (t - entry.at > 2000 || t < entry.at) recentRemoteWrites.delete(k);
      const keys = Object.keys(changes);
      return !!keys.length && keys.every((k) => {
        const entry = recentRemoteWrites.get(k);
        return !!entry && sameJson(entry.value, changes[k]?.newValue);
      });
    },
    onStorageChanged(changes) {
      const names = SECTIONS.filter((n) => SECTION_KEYS[n].some((k) => k in changes));
      if (!names.length) return Promise.resolve();
      return exclusive(async () => {
        const s = await loadState();
        if (s.enabled === false) return;
        const account = await currentAccount().catch(() => null);
        if (!account || s.accountId !== account.accountId) { syncSoon(); return; }
        const tNow = now(), all = await readAll(), known = s.known || {}, at = { ...(s.at || {}) };
        let edited = false;
        for (const name of names) {
          const { present, data } = readSection(name, all);
          if (name in known ? (await fingerprint(account, data)) === known[name] : !present) continue;
          at[name] = Math.max(clampAt(at[name], tNow) + 1, tNow);
          edited = true;
        }
        if (!edited) return;
        await saveState({ ...s, at, status: "pending" });
        syncSoon();
      }).catch(() => {});
    },
    joined(kind) {
      if (timer) { clearTimeout(timer); timer = null; }
      return sync(kind === "restore" ? "accountWins" : "merge");
    },
    async syncIfStale(maxAgeMs = 30_000) {
      if (running) return;
      const s = await loadState();
      if (s.enabled === false) return;
      const account = await currentAccount().catch(() => null);
      if (!account) return;
      if (s.accountId === account.accountId && s.status === "synced" && typeof s.lastSyncAt === "number" && now() - s.lastSyncAt < maxAgeMs) return;
      sync().catch(() => {});
    },
    async setEnabled(enabled) {
      await exclusive(async () => {
        const s = await loadState();
        await saveState({ ...s, enabled: enabled ? undefined : false, status: enabled ? "pending" : "off" });
      });
      if (enabled) await sync().catch(() => {});
      return { ok: true };
    },
    async syncNow() {
      if (timer) { clearTimeout(timer); timer = null; }
      await sync().catch(() => {});
      return status();
    },
  };
}
