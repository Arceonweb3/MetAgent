/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings sync (background)
   Quick Fill strategies, main window hotkeys, the Telegram chat ID
   and Discord user ID (with their on/off) follow the MetAgent
   account; the bot tokens never leave this device: GET/PUT /v1/settings holds one blob
   per account, encrypted here with a key derived from the account
   key (HKDF-SHA-256 → AES-GCM), so the server never sees them.
   Four sections merge one by one: the newer local edit (`at`) wins,
   equal times → the server's. After "Use an existing account" the
   account's sections replace this browser's.
   State (KEYS.settingsSync, storage.local): enabled (missing = on),
   accountId, revision merged, at / known per section (an HMAC
   fingerprint of the last synced value, keyed from the account key
   and never stored, so our own writes and unchanged values are not
   edits and no setting lands in storage a second time), lastSyncAt,
   status. Every read-modify-write of the state runs under one lock.
   Never logs or sends a token or key; every failure leaves local
   settings untouched and is retried at the next trigger.
   ────────────────────────────────────────────────────────────── */

import {
  KEYS, ACCOUNT_API_URL, readTelegramSettings, readDiscordSettings, isTelegramChatId, isDiscordSnowflake,
} from "../shared/protocol.js";
import { sanitizeSettings } from "../quickfill/defaults.js";
import { fromStored } from "../shared/hotkey.js";
import { defaultHotkeys } from "../state.js";

export const SETTINGS_SYNC_CONFIG = Object.freeze({
  timeoutMs: 8000,
  debounceMs: 3000,  // quick edits become one upload
  maxTries: 3,       // 409 → fetch, merge, upload again
});

export const SECTIONS = Object.freeze(["quickfill", "hotkeys", "telegram", "discord"]);
/** Storage keys behind each section (a change to any of them is an edit of the section) */
export const SECTION_KEYS = Object.freeze({
  quickfill: [KEYS.quickfill],
  hotkeys: [KEYS.hotkeys],
  telegram: [KEYS.tgChatId, KEYS.tgEnabled], // never the bot token: it stays on this device
  discord: [KEYS.dcUserId, KEYS.dcEnabled],
});
export const SYNCED_KEYS = Object.freeze(Object.values(SECTION_KEYS).flat());

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const enc = new TextEncoder();

// ── Blob crypto: "v1." + base64url(iv) + "." + base64url(ciphertext + tag) ──

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(text) {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** The account's AES-GCM key: HKDF-SHA-256(account key, salt "metagent-settings-v1", info account id). */
export async function settingsKey(accountKey, accountId, subtle = crypto.subtle) {
  const ikm = await subtle.importKey("raw", enc.encode(accountKey), "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("metagent-settings-v1"), info: enc.encode(accountId) },
    ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}

/** HMAC-SHA-256 key for fingerprints of synced values (separate HKDF salt, never stored) */
async function fingerprintKey(accountKey, accountId, subtle = crypto.subtle) {
  const ikm = await subtle.importKey("raw", enc.encode(accountKey), "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("metagent-settings-fp-v1"), info: enc.encode(accountId) },
    ikm, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]
  );
}

export async function encryptSettings(plain, key, accountId, cryptoImpl = crypto) {
  const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
  const ct = await cryptoImpl.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: enc.encode(accountId), tagLength: 128 },
    key, enc.encode(JSON.stringify(plain))
  );
  return `v1.${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}

/** The blob's plaintext object, or null when it isn't ours (wrong key, tampered, other version). */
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

// ── Sections: read from storage, check what the server sends, write back ──

function sanitizeMainHotkeys(input) {
  const stored = isObj(input) ? input : {};
  const out = {};
  for (const [id, def] of Object.entries(defaultHotkeys)) out[id] = fromStored(stored[id], def) || { ...def };
  return out;
}

/** { present, data } of one section from a storage.local read */
function readSection(name, all) {
  const has = SECTION_KEYS[name].some((k) => all[k] !== undefined);
  if (name === "quickfill") return { present: has, data: has ? all[KEYS.quickfill] : null };
  if (name === "hotkeys") return { present: has, data: has ? all[KEYS.hotkeys] : null };
  if (name === "telegram") {
    const t = readTelegramSettings(all);
    return { present: has, data: { chatId: t.chatId, enabled: t.enabled } };
  }
  const d = readDiscordSettings(all);
  return { present: has, data: { userId: d.userId, enabled: d.enabled } };
}

const TOKEN_SECTIONS = new Set(["telegram", "discord"]);
/** True when a section from the server still carries a bot token (blobs from older versions) */
const carriesToken = (name, data) => TOKEN_SECTIONS.has(name) && isObj(data) && "token" in data;
/** A section's data without any bot token */
function withoutToken(name, data) {
  if (!carriesToken(name, data)) return data;
  const { token, ...rest } = data;
  return rest;
}

const optional = (v, check) => v === "" || check(v);

/** The storage entries for a section's data from the server, or null when it fails our checks. */
export function sectionEntries(name, data) {
  if (name === "quickfill") return isObj(data) ? { [KEYS.quickfill]: sanitizeSettings(data) } : null;
  if (name === "hotkeys") return isObj(data) ? { [KEYS.hotkeys]: sanitizeMainHotkeys(data) } : null;
  if (!isObj(data) || typeof data.enabled !== "boolean") return null;
  if (name === "telegram") {
    // A token from an older version's blob is ignored: the local one is never touched
    if (typeof data.chatId !== "string" || !optional(data.chatId, isTelegramChatId)) return null;
    return { [KEYS.tgChatId]: data.chatId, [KEYS.tgEnabled]: data.enabled };
  }
  if (name === "discord") {
    if (typeof data.userId !== "string" || !optional(data.userId, isDiscordSnowflake)) return null;
    return { [KEYS.dcUserId]: data.userId, [KEYS.dcEnabled]: data.enabled };
  }
  return null;
}

/** JSON with object keys sorted: chrome.storage hands objects back with sorted keys, so plain JSON order isn't stable */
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
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   baseUrl?: string,
 * }} deps
 */
export function createSettingsSync(deps) {
  const { area, currentAccount, dropToken, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), baseUrl = ACCOUNT_API_URL } = deps;

  async function call(method, token, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), SETTINGS_SYNC_CONFIG.timeoutMs);
    try {
      /** @type {Record<string, string>} */
      const headers = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetchImpl(baseUrl + "/v1/settings", {
        method, headers, signal: ctrl.signal, credentials: "omit", cache: "no-store",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      let json = /** @type {any} */ (null);
      try { json = await res.json(); } catch { /* not JSON */ }
      return { status: res.status, body: json };
    } catch {
      return { status: 0, body: null };
    } finally {
      clearTimeout(timer);
    }
  }

  // ── State: one lock for every read-modify-write (syncs, the change listener, on/off) ──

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
      // Only fingerprints count as a baseline (anything else is dropped)
      const known = isObj(s.known) ? Object.fromEntries(Object.entries(s.known).filter(([, v]) => typeof v === "string")) : {};
      return { ...s, known };
    } catch {
      return {};
    }
  }
  async function saveState(state) {
    try { await area.set({ [KEYS.settingsSync]: state }); } catch { /* retried at the next sync */ }
  }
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
  /** Fingerprint of a section's value for this account */
  async function fingerprint(account, data) {
    const id = `${account.accountId}|${account.accountKey}`;
    if (fpCache.id !== id) fpCache = { id, key: await fingerprintKey(account.accountKey, account.accountId) };
    const mac = await crypto.subtle.sign("HMAC", /** @type {CryptoKey} */ (fpCache.key), enc.encode(canonical(data)));
    return b64url(new Uint8Array(mac));
  }

  // ── One sync: read local, GET, merge, apply, PUT ──

  /** @param {"merge" | "accountWins"} mode */
  async function runOnce(mode) {
    let state = await loadState();
    if (state.enabled === false) return;
    const account = await currentAccount();
    if (!account) { await patchState({ status: "no_account" }); return; }

    if (state.accountId !== account.accountId) {
      // Another account (new, restored or remade after a 401): start over; existing local values count as
      // very old edits, so any section the account already holds wins over them
      state = { enabled: state.enabled, accountId: account.accountId, revision: 0, at: {}, known: {}, lastSyncAt: null };
      await saveState(state); // so a status saved before the first full sync belongs to this account
    }
    const at = { ...(state.at || {}) };
    const known = { ...(state.known || {}) };

    // Local edits the change listener didn't see (service worker asleep, first sync)
    const all = await readAll();
    /** @type {Record<string, { present: boolean, data: any }>} */
    const local = {};
    for (const name of SECTIONS) {
      local[name] = readSection(name, all);
      const changed = name in known ? (await fingerprint(account, local[name].data)) !== known[name] : local[name].present;
      if (changed) at[name] = name in known ? Math.max((at[name] || 0) + 1, now()) : (at[name] || 1);
    }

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
        if (!plain) { await patchState({ status: "error" }); return; } // never overwrite what we can't read
        remote = plain.sections;
      }

      const hasLocalOf = (name) => local[name].present || name in known;
      // Merge section by section
      /** @type {Record<string, { at: number, data: any }>} */
      const merged = {};
      /** @type {Record<string, any>} */
      const writes = {};
      /** @type {Set<string>} */
      const kept = new Set(); // sections this browser holds after the merge
      let upload = false;
      for (const name of SECTIONS) {
        const raw = isObj(remote[name]) && Number.isFinite(remote[name].at) ? remote[name] : null;
        // An older blob still holding a bot token: this sync uploads a token-free one
        if (raw && carriesToken(name, raw.data)) upload = true;
        const r = raw ? { at: raw.at, data: withoutToken(name, raw.data) } : null;
        const entries = r ? sectionEntries(name, r.data) : null;
        const hasLocal = hasLocalOf(name);
        const remoteWins = r && entries && (mode === "accountWins" || !hasLocal || r.at >= (at[name] || 0));
        if (remoteWins) {
          merged[name] = { at: r.at, data: r.data };
          // Only what really changes is written (an equal value is no news to the open pages)
          if (!local[name].present || !sameJson(readSection(name, { ...all, ...entries }).data, local[name].data)) Object.assign(writes, entries);
          at[name] = r.at;
          kept.add(name);
        } else if (hasLocal) {
          merged[name] = { at: at[name] || 1, data: local[name].data };
          kept.add(name);
          if (!r || !sameJson(r.data, local[name].data) || r.at !== merged[name].at) upload = true;
        } else if (r) {
          merged[name] = r; // a section we can't use: kept for the other devices as it is
        }
      }

      // What each merged section now holds locally: the baseline for telling later edits apart.
      // Saved before the write, so the change listener doesn't take our own write for an edit.
      Object.assign(all, writes);
      for (const name of kept) {
        local[name] = readSection(name, all);
        known[name] = await fingerprint(account, local[name].data);
      }
      if (Object.keys(writes).length) {
        await saveState({ ...state, at, known, revision, status: "pending" });
        await area.set(writes);
      }

      if (!upload) {
        state = { ...state, at, known, revision, lastSyncAt: now(), status: "synced" };
        await saveState(state);
        return;
      }
      const blob = await encryptSettings({ v: 1, sections: merged }, key, account.accountId);
      const put = await call("PUT", account.deviceToken, { baseRevision: revision, blob });
      if (put.status === 200 && Number.isSafeInteger(put.body?.revision)) {
        state = { ...state, at, known, revision: put.body.revision, lastSyncAt: now(), status: "synced" };
        await saveState(state);
        return;
      }
      if (put.status === 401) { await dropToken(account.deviceToken); await patchState({ status: "no_account" }); return; }
      if (put.status !== 409) {
        await saveState({ ...state, at, known, revision, status: put.status === 0 ? "offline" : "pending" });
        return;
      }
      // 409: someone wrote meanwhile; merge again on top of theirs
      state = { ...state, at, known, revision };
      mode = "merge";
    }
    await patchState({ status: "pending" });
  }

  // One sync at a time; a trigger during a sync runs one more afterwards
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
    const enabled = s.enabled !== false;
    const account = await currentAccount().catch(() => null);
    let st = !enabled ? "off" : !account ? "no_account" : (s.accountId === account.accountId ? s.status : null) || "pending";
    if (enabled && account && s.accountId === account.accountId && st === "synced" && timer) st = "pending";
    return { ok: true, enabled, status: st, lastSyncAt: enabled && s.accountId === account?.accountId ? s.lastSyncAt ?? null : null };
  }

  return {
    sync,
    syncSoon,
    status,

    /** storage.onChanged in the background: a change to a synced key that isn't our own write is an edit */
    // Runs under the lock, so it never sees a sync half done (its own writes match `known` by then)
    onStorageChanged(changes) {
      const names = SECTIONS.filter((n) => SECTION_KEYS[n].some((k) => k in changes));
      if (!names.length) return Promise.resolve();
      return exclusive(async () => {
        const s = await loadState();
        if (s.enabled === false) return;
        const account = await currentAccount().catch(() => null);
        if (!account || s.accountId !== account.accountId) { syncSoon(); return; } // the next sync starts over anyway
        const all = await readAll();
        const known = s.known || {};
        const at = { ...(s.at || {}) };
        let edited = false;
        for (const name of names) {
          const { present, data } = readSection(name, all);
          if (name in known ? (await fingerprint(account, data)) === known[name] : !present) continue;
          at[name] = Math.max((at[name] || 0) + 1, now()); // newer than what it replaces, even past a fast clock
          edited = true;
        }
        if (!edited) return;
        await saveState({ ...s, at, status: "pending" });
        syncSoon();
      }).catch(() => {});
    },

    /** After a sign-up: merge (upload this browser's). After a restore: the account's settings win. */
    joined(kind) {
      return sync(kind === "restore" ? "accountWins" : "merge");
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
