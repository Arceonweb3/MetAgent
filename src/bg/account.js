/* ──────────────────────────────────────────────────────────────
   MetAgent — Account (background)
   An invisible account, made the first time the popup opens:
   POST /v1/auth/anonymous with this install's ID returns an
   account key (for restoring on another browser) and a device
   token (sent as Bearer on every call). Both live only in
   storage.local under KEYS.account; the server keeps only hashes.
   Also: per-day stats upload (POST /v1/stats), account-wide stats
   for the Stats tab, devices, restore with a key, activity. Settings
   sync (src/bg/settings-sync.js) hears about sign-ups and restores
   through onJoined.
   Key backup: the account key (and account id, nothing else) is
   also kept in storage.sync (KEYS.accountBackup), so a reinstall or
   a new computer on the same browser profile joins the same account
   by itself. On by default (KEYS.accountBackupPrefs, storage.local).
   An account made by a silent sign-up gives way to a backup of
   another account that lands later; one that was restored never.
   After a 401 this install doesn't rejoin that account by itself
   (KEYS.accountBackupSkip).
   Every failure answers "offline" and touches nothing else: all
   free features work without the account server.
   Speed: each server read (/v1/me, /v1/devices, /v1/stats) is kept
   for ACCOUNT_CONFIG.cacheMs, and calls made meanwhile share one
   request; failures are never kept. The last good answers are also
   stored (KEYS.accountView), so the Account tab paints them at once
   (cached()) while fresh ones load. Removing a device, a restore
   and a 401 drop what they make stale.
   ────────────────────────────────────────────────────────────── */

import { extApi, KEYS, ACCOUNT_API_URL } from "../shared/protocol.js";
import { installId, newInstallId } from "./coingecko.js";
import { stats, timeSavedSeconds, dayKey, dayKeyBefore, STATS_CONFIG } from "./stats.js";
import { createSettingsSync } from "./settings-sync.js";

export const ACCOUNT_CONFIG = Object.freeze({
  timeoutMs: 8000,
  statsTimeoutMs: 2500,  // the Stats tab's read; the popup gives GET_STATS 4 s
  syncMinutes: 15,       // the background's sync alarm
  maxDaysPerUpload: 400, // the server's limit per POST /v1/stats
  cacheMs: 30_000,       // a server read is reused this long (popup open → Account tab → period switches)
});

const CROCKFORD_RE = /^[0-9A-HJKMNP-TV-Z]{24}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43,128}$/;
const PERIOD_DAYS = { "7d": 7, "30d": 30 };

/** A typed account key in canonical form (MA-XXXX-… upper case), or null if malformed. Same rules as the server. */
export function canonicalAccountKey(input) {
  if (typeof input !== "string") return null;
  let s = input.toUpperCase().replace(/[\s-]/g, "");
  if (s.startsWith("MA")) s = s.slice(2);
  s = s.replace(/[IL]/g, "1").replace(/O/g, "0");
  return CROCKFORD_RE.test(s) ? "MA-" + (s.match(/.{4}/g) || []).join("-") : null;
}

/** Coarse device label for the device list, e.g. "Chrome · macOS". Never the full user agent. */
export function deviceLabel(ua = globalThis.navigator?.userAgent || "", isBrave = !!(/** @type {any} */ (globalThis.navigator))?.brave) {
  const browser = /Firefox\//.test(ua) ? "Firefox"
    : /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
    : /Vivaldi\//.test(ua) ? "Vivaldi"
    : isBrave ? "Brave"
    : /Chrome\//.test(ua) ? "Chrome"
    : "Browser";
  const os = /Android/.test(ua) ? "Android"
    : /iPhone|iPad/.test(ua) ? "iOS"
    : /CrOS/.test(ua) ? "ChromeOS"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS"
    : /Windows/.test(ua) ? "Windows"
    : /Linux/.test(ua) ? "Linux"
    : "";
  return os ? `${browser} · ${os}` : browser;
}

const isAccount = (a) => !!a && typeof a === "object"
  && typeof a.accountId === "string" && typeof a.deviceId === "string"
  && typeof a.deviceToken === "string" && TOKEN_RE.test(a.deviceToken)
  && typeof a.accountKey === "string";

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** storage.sync's backup as { accountId, accountKey }, or null if it isn't a valid one */
function validBackup(b) {
  if (!isPlainObject(b) || b.v !== 1 || typeof b.accountId !== "string" || !b.accountId) return null;
  const accountKey = canonicalAccountKey(b.accountKey);
  return accountKey ? { accountId: b.accountId, accountKey } : null;
}
const nonNeg = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

const OFFLINE = "offline";

/**
 * @param {{
 *   area: { get(k: string): Promise<any>, set(v: object): Promise<void>, remove(k: string | string[]): Promise<void> },
 *   fetchImpl?: typeof fetch,
 *   statsStore: { days(now?: number): Promise<Record<string, { scans: number, opens: number }>>, read(p: string, now?: number): Promise<any> },
 *   getInstallId: () => Promise<string>,
 *   replaceInstallId: () => Promise<string>,
 *   label?: () => string,
 *   now?: () => number,
 *   baseUrl?: string,
 *   onJoined?: (kind: "signup" | "restore") => void,
 *   syncArea?: { get(k: string): Promise<any>, set(v: object): Promise<void>, remove(k: string | string[]): Promise<void> } | null,
 * }} deps
 */
export function createAccountClient(deps) {
  const {
    area, statsStore, getInstallId, replaceInstallId,
    fetchImpl = (...a) => fetch(...a),
    label = () => deviceLabel(),
    now = () => Date.now(),
    baseUrl = ACCOUNT_API_URL,
    onJoined = () => {},
    syncArea = null,
  } = deps;

  // ── Requests ──

  /**
   * { status, body } from the account API; throws OFFLINE on network errors and timeouts.
   * @param {string} method @param {string} path
   * @param {{ token?: string | null, body?: any, timeoutMs?: number }} [opts]
   * @returns {Promise<{ status: number, body: any }>}
   */
  async function call(method, path, { token = null, body, timeoutMs = ACCOUNT_CONFIG.timeoutMs } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      /** @type {Record<string, string>} */
      const headers = {};
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetchImpl(baseUrl + path, {
        method, headers, signal: ctrl.signal, credentials: "omit", cache: "no-store",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      /** @type {any} */
      let json = null;
      try { json = await res.json(); } catch { /* 204 or not JSON */ }
      return { status: res.status, body: json };
    } catch {
      throw new Error(OFFLINE);
    } finally {
      clearTimeout(timer);
    }
  }

  // ── Storage ──

  async function load() {
    try {
      const a = (await area.get(KEYS.account))?.[KEYS.account];
      return isAccount(a) ? a : null;
    } catch {
      return null;
    }
  }

  async function save(account) {
    await area.set({ [KEYS.account]: account });
  }

  /** Forgets the stored account, but only if it is still the one whose token was refused. */
  async function forget(token) {
    const current = await load();
    if (current && current.deviceToken !== token) return;
    // This install no longer rejoins that account from the backup by itself
    if (current) { try { await area.set({ [KEYS.accountBackupSkip]: current.accountId }); } catch {} }
    memo.clear();
    snap = null;
    snapLoaded = true;
    try { await area.remove([KEYS.account, KEYS.accountSync, KEYS.accountView]); } catch {}
  }

  async function loadSync() {
    try {
      const s = (await area.get(KEYS.accountSync))?.[KEYS.accountSync];
      if (isPlainObject(s) && typeof s.deviceId === "string" && isPlainObject(s.sent)) return s;
    } catch {}
    return null;
  }

  // ── Server reads kept for a while (memo) and stored for the next popup (snapshot) ──

  /** @type {Map<string, { token: string, at: number, value?: any, pending?: Promise<any> }>} */
  const memo = new Map();
  /** @type {{ deviceId: string, plan?: string, devices?: any[], stats?: any } | null} */
  let snap = null;
  let snapLoaded = false;

  /**
   * The value `load` resolves for this account, kept cacheMs; calls meanwhile share one request.
   * `load` resolves { value, keep }: an answer with keep false (a failure) is passed on, not kept.
   */
  function remember(name, account, load) {
    const hit = memo.get(name);
    if (hit && hit.token === account.deviceToken) {
      if (hit.pending) return hit.pending;
      if (now() - hit.at < ACCOUNT_CONFIG.cacheMs) return Promise.resolve(hit.value);
    }
    const entry = { token: account.deviceToken, at: 0, pending: /** @type {Promise<any> | undefined} */ (undefined), value: undefined };
    const pending = load().then(({ value, keep }) => {
      if (memo.get(name) !== entry) return value; // dropped meanwhile (401, restore): not kept
      if (!keep) memo.delete(name);
      else Object.assign(entry, { at: now(), value, pending: undefined });
      return value;
    }, (err) => {
      if (memo.get(name) === entry) memo.delete(name);
      throw err;
    });
    entry.pending = pending;
    memo.set(name, entry);
    return pending;
  }

  async function loadSnap(account) {
    if (!snapLoaded) {
      snapLoaded = true;
      try {
        const s = (await area.get(KEYS.accountView))?.[KEYS.accountView];
        if (isPlainObject(s) && typeof s.deviceId === "string" && !snap) snap = s;
      } catch {}
    }
    return snap && snap.deviceId === account.deviceId ? snap : null;
  }

  /** Keeps a server answer for the next popup: part is { plan } | { devices } | { stats } */
  function saveSnap(account, part) {
    snap = { ...(snap && snap.deviceId === account.deviceId ? snap : {}), deviceId: account.deviceId, ...part };
    snapLoaded = true;
    area.set({ [KEYS.accountView]: snap }).catch(() => {});
  }

  function dropCached() {
    memo.clear();
    snap = null;
    snapLoaded = true;
    area.remove(KEYS.accountView).catch(() => {});
  }

  // ── Sign-up ──

  async function signup() {
    let id = await getInstallId();
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await call("POST", "/v1/auth/anonymous", { body: { installId: id, label: label().slice(0, 40) } });
      if (r.status === 201 && isAccount(r.body)) {
        const account = {
          accountId: r.body.accountId, deviceId: r.body.deviceId,
          deviceToken: r.body.deviceToken, accountKey: r.body.accountKey, origin: "signup",
        };
        await save(account);
        return account;
      }
      // The server already has an active device for this install ID (its token is lost): new ID, once
      if (r.status === 409 && attempt === 0) {
        id = await replaceInstallId();
        continue;
      }
      break;
    }
    throw new Error(OFFLINE);
  }

  // ── Key backup (storage.sync) ──

  async function backupEnabled() {
    try {
      const p = (await area.get(KEYS.accountBackupPrefs))?.[KEYS.accountBackupPrefs];
      return !(isPlainObject(p) && p.enabled === false);
    } catch {
      return true;
    }
  }

  /** A valid backup in storage.sync: { accountId, accountKey }, null when none; throws when storage.sync fails. */
  async function readBackup() {
    if (!syncArea) throw new Error("unavailable");
    const b = (await syncArea.get(KEYS.accountBackup))?.[KEYS.accountBackup];
    return validBackup(b);
  }
  /** readBackup, but null when storage.sync fails */
  const readBackupSafe = () => readBackup().catch(() => null);

  async function writeBackup(account) {
    if (!syncArea) return;
    try {
      await syncArea.set({ [KEYS.accountBackup]: { v: 1, accountId: account.accountId, accountKey: account.accountKey, at: now() } });
    } catch {}
  }

  /** Removes the backup, but only if it still holds `accountKey` (when given). */
  async function removeBackup(accountKey) {
    if (!syncArea) return;
    try {
      if (accountKey) {
        const b = await readBackup();
        if (!b || b.accountKey !== accountKey) return;
      }
      await syncArea.remove(KEYS.accountBackup);
    } catch {}
  }

  async function skippedAccount() {
    try {
      const v = (await area.get(KEYS.accountBackupSkip))?.[KEYS.accountBackupSkip];
      return typeof v === "string" ? v : null;
    } catch {
      return null;
    }
  }

  /** Writes the backup when it is on, there is an account, and storage.sync holds no valid backup. Inside serial() only. */
  async function fillBackupNow() {
    if (!syncArea || !(await backupEnabled())) return;
    const account = await load();
    if (!account) return;
    let b;
    try { b = await readBackup(); } catch { return; }
    if (!b) await writeBackup(account);
  }

  // One sign-up, restore or switch at a time
  /** @type {Promise<any>} */
  let chain = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  function serial(fn) {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  }

  /**
   * Joins the account `accountKey` belongs to (a new device on it), replacing this browser's account.
   * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
   */
  async function join(accountKey, origin) {
    const current = await load();
    let id = await getInstallId();
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await call("POST", "/v1/auth/restore", {
          token: current?.deviceToken || null,
          body: { accountKey, installId: id, label: label().slice(0, 40) },
        });
        if (r.status === 201 && r.body && typeof r.body.deviceToken === "string") {
          dropCached(); // another account: its plan, devices and stats are read afresh
          await save({ accountId: r.body.accountId, deviceId: r.body.deviceId, deviceToken: r.body.deviceToken, accountKey, origin });
          try { await area.remove(KEYS.accountSync); } catch {}
          await sync().catch(() => {}); // full upload of this browser's days to the restored account
          try { onJoined("restore"); } catch {} // settings sync: the account's settings replace this browser's
          return { ok: true };
        }
        if (r.status === 401) return { ok: false, error: "invalid_key" };
        if (r.status === 400) return { ok: false, error: "bad_key" };
        if (r.status === 429) return { ok: false, error: "rate_limited" };
        // Install ID taken by a device whose token we don't hold: continue under a fresh ID, once
        if (r.status === 409 && attempt === 0) { id = await replaceInstallId(); continue; }
        break;
      }
    } catch {}
    return { ok: false, error: OFFLINE };
  }

  /** Joins the backed-up account; a backup the server refuses is removed. */
  async function joinBackup(b) {
    const r = await join(b.accountKey, "backup");
    if (!r.ok && r.error === "invalid_key") await removeBackup(b.accountKey);
    return r;
  }

  /** @type {Promise<any> | null} */
  let ensuring = null;
  /** The stored account, else the backed-up one, else a new one from a silent sign-up. One at a time. */
  function ensure() {
    if (!ensuring) {
      ensuring = serial(async () => {
        const stored = await load();
        if (stored) return stored;
        const on = await backupEnabled();
        if (on) {
          const b = await readBackupSafe();
          if (b && b.accountId !== (await skippedAccount())) {
            const r = await joinBackup(b);
            if (r.ok) {
              const joined = await load();
              if (joined) return joined;
            }
            // Offline or busy: no second account; the next call tries again
            if (!r.ok && (r.error === OFFLINE || r.error === "rate_limited")) throw new Error(OFFLINE);
          }
        }
        const account = await signup();
        syncSoon(); // first upload: all local days
        try { onJoined("signup"); } catch {} // settings sync: this browser's settings go up
        if (on) await fillBackupNow();
        return account;
      }).finally(() => { ensuring = null; });
    }
    return ensuring;
  }

  /** storage.sync changed the backup (e.g. browser sync landed after a silent sign-up) */
  function backupChanged(value) {
    return serial(async () => {
      const b = validBackup(value);
      if (!b || !(await backupEnabled())) return;
      const account = await load();
      if (!account || account.origin !== "signup" || account.accountId === b.accountId) return;
      if (b.accountId === (await skippedAccount())) return;
      await joinBackup(b);
    });
  }

  /** ACCOUNT_BACKUP_GET */
  async function backupStatus() {
    const enabled = await backupEnabled();
    const reply = (state) => ({ ok: true, enabled, state });
    if (!enabled) return reply("off");
    if (!syncArea) return reply("unavailable");
    const account = await load();
    if (!account) return reply("no_account");
    let b;
    try { b = await readBackup(); } catch { return reply("unavailable"); }
    if (!b) return reply("missing");
    return reply(b.accountId === account.accountId && b.accountKey === account.accountKey ? "saved" : "other_account");
  }

  /** fillBackupNow, after any sign-up, restore or switch in flight (so it can't undo "off") */
  const fillBackup = () => serial(fillBackupNow);

  /** ACCOUNT_BACKUP_SET */
  async function setBackupEnabled(enabled) {
    if (typeof enabled !== "boolean") return { ok: false, error: "bad_input" };
    return serial(async () => {
      try { await area.set({ [KEYS.accountBackupPrefs]: { enabled } }); } catch {}
      if (!enabled) await removeBackup();
      else {
        const account = await load();
        if (account) await writeBackup(account);
      }
      return { ok: true };
    });
  }

  // ── Stats upload ──

  /** @type {Promise<void> | null} */
  let syncing = null;
  function syncSoon() {
    sync().catch(() => {});
  }

  /** Uploads this device's per-day totals that changed since the last upload (all of them after a sign-up or restore). */
  function sync() {
    if (!syncing) syncing = doSync().finally(() => { syncing = null; });
    return syncing;
  }

  async function doSync() {
    const account = await load();
    if (!account) return;
    const t = now();
    const from = dayKeyBefore(t, STATS_CONFIG.keepDays - 1);
    const prev = await loadSync();
    const sent = prev && prev.deviceId === account.deviceId ? { ...prev.sent } : {};
    const days = await statsStore.days(t);

    const changed = Object.entries(days)
      .filter(([day, v]) => day >= from && (sent[day]?.[0] !== v.scans || sent[day]?.[1] !== v.opens))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, v]) => ({ day, scans: v.scans, opens: v.opens }));

    for (let i = 0; i < changed.length; i += ACCOUNT_CONFIG.maxDaysPerUpload) {
      const chunk = changed.slice(i, i + ACCOUNT_CONFIG.maxDaysPerUpload);
      let r;
      try {
        r = await call("POST", "/v1/stats", { token: account.deviceToken, body: { days: chunk } });
      } catch {
        return; // offline: the next run sends the same days again
      }
      if (r.status === 401) { await forget(account.deviceToken); return; }
      if (r.status !== 200) return;
      for (const d of chunk) sent[d.day] = [d.scans, d.opens];
    }
    for (const day of Object.keys(sent)) if (day < from) delete sent[day];
    try {
      await area.set({ [KEYS.accountSync]: { deviceId: account.deviceId, sent } });
    } catch {}
  }

  // ── Reads (kept cacheMs, see remember) ──

  /** The stored account, waiting for a sign-up in progress (so devices can be asked alongside get) */
  async function current() {
    if (ensuring) {
      try { return await ensuring; } catch { return null; }
    }
    return load();
  }

  async function get() {
    let account;
    try {
      account = await ensure();
    } catch {
      return { ok: true, status: "offline" };
    }
    try {
      const me = await remember("me", account, async () => {
        const r = await call("GET", "/v1/me", { token: account.deviceToken });
        if (r.status === 200 && r.body) {
          const value = { plan: typeof r.body.plan === "string" && r.body.plan ? r.body.plan : "free", deviceId: r.body.deviceId || account.deviceId };
          saveSnap(account, { plan: value.plan });
          return { value, keep: true };
        }
        // Device removed (from another browser) or account gone: the next call signs up fresh
        if (r.status === 401) await forget(account.deviceToken);
        return { value: null, keep: false };
      });
      if (me) {
        fillBackup().catch(() => {});
        return { ok: true, status: "ready", plan: me.plan, deviceId: me.deviceId };
      }
    } catch {}
    return { ok: true, status: "offline" };
  }

  async function devices() {
    const account = await current();
    if (!account) return { ok: false, error: "no_account" };
    try {
      return await remember("devices", account, async () => {
        const r = await call("GET", "/v1/devices", { token: account.deviceToken });
        if (r.status === 200 && Array.isArray(r.body?.devices)) {
          saveSnap(account, { devices: r.body.devices });
          return { value: { ok: true, devices: r.body.devices }, keep: true };
        }
        if (r.status === 401) { await forget(account.deviceToken); return { value: { ok: false, error: "unauthorized" }, keep: false }; }
        if (r.status === 429) return { value: { ok: false, error: "rate_limited" }, keep: false };
        return { value: { ok: false, error: OFFLINE }, keep: false };
      });
    } catch {
      return { ok: false, error: OFFLINE };
    }
  }

  /**
   * GET /v1/stats's days (every day of the account) with `sent`: this device's uploads they already
   * hold, so counts uploaded later aren't missed while the answer is kept. null when it can't be had.
   */
  function serverStats(account) {
    return remember("stats", account, async () => {
      // Short: the Stats box waits for this answer (it falls back to local numbers)
      const r = await call("GET", "/v1/stats", { token: account.deviceToken, timeoutMs: ACCOUNT_CONFIG.statsTimeoutMs });
      if (r.status === 401) await forget(account.deviceToken);
      if (r.status !== 200 || !Array.isArray(r.body?.days)) return { value: null, keep: false };
      const sync = await loadSync();
      const value = { days: r.body.days, from: r.body.from, sent: sync && sync.deviceId === account.deviceId ? sync.sent : {} };
      saveSnap(account, { stats: value });
      return { value, keep: true };
    });
  }

  /** The account's sums over all devices for local.period, plus what this device counted but hasn't uploaded yet */
  async function accountStats(account, local, body) {
    const t = now();
    const to = dayKey(t);
    const from = local.period === "all"
      ? (typeof body.from === "string" ? body.from : dayKeyBefore(t, STATS_CONFIG.keepDays - 1))
      : dayKeyBefore(t, PERIOD_DAYS[local.period] - 1);

    const perDay = new Map();
    for (const d of body.days) {
      if (typeof d?.day !== "string") continue;
      perDay.set(d.day, { scans: nonNeg(d.scans), opens: nonNeg(d.opens) });
    }
    // This device's counts not yet in the answer
    const sent = isPlainObject(body.sent) ? body.sent : {};
    for (const [day, v] of Object.entries(await statsStore.days(t))) {
      const s = Array.isArray(sent[day]) ? sent[day] : [0, 0];
      const extraScans = Math.max(0, v.scans - nonNeg(s[0]));
      const extraOpens = Math.max(0, v.opens - nonNeg(s[1]));
      if (!extraScans && !extraOpens) continue;
      const cur = perDay.get(day) || { scans: 0, opens: 0 };
      perDay.set(day, { scans: cur.scans + extraScans, opens: cur.opens + extraOpens });
    }

    let scans = 0;
    let opens = 0;
    for (const [day, v] of perDay) {
      if (day >= from && day <= to) { scans += v.scans; opens += v.opens; }
    }
    return { period: local.period, scans, poolOpens: opens, timeSavedSec: timeSavedSeconds(scans, opens), scope: "account" };
  }

  // ── Public ──

  return {
    ensure,
    sync,

    /** The stored account (no sign-up, no network), or null */
    current: load,
    /** Drops the stored account if `token` is still its device token (the server refused it) */
    forget,

    /** ACCOUNT_GET: signs up if needed, then asks the server for the plan. */
    get,

    /** ACCOUNT_GET with warm: also loads the devices and the stats, so the Account tab finds them ready */
    async warm() {
      const reply = await get();
      if (reply.status === "ready") {
        const account = await load();
        if (account) {
          devices().catch(() => {});
          serverStats(account).catch(() => {});
        }
      }
      return reply;
    },

    /** ACCOUNT_CACHED: the last known plan, devices and stats (every period), without asking the server */
    async cached() {
      const account = await load();
      const s = account ? await loadSnap(account) : null;
      if (!account || !s || typeof s.plan !== "string") return { ok: false };
      /** @type {Record<string, any> | null} */
      let byPeriod = null;
      if (isPlainObject(s.stats) && Array.isArray(s.stats.days)) {
        byPeriod = {};
        for (const p of ["7d", "30d", "all"]) byPeriod[p] = await accountStats(account, await statsStore.read(p), s.stats);
      }
      return {
        ok: true, status: "ready", plan: s.plan, deviceId: account.deviceId,
        devices: Array.isArray(s.devices) ? s.devices : null,
        stats: byPeriod,
      };
    },

    /** ACCOUNT_KEY */
    async key() {
      const account = await load();
      return account ? { ok: true, accountKey: account.accountKey } : { ok: false };
    },

    /** ACCOUNT_DEVICES */
    devices,

    /** ACCOUNT_REMOVE_DEVICE */
    async removeDevice(deviceId) {
      if (typeof deviceId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(deviceId)) return { ok: false, error: "bad_request" };
      const account = await load();
      if (!account) return { ok: false, error: "no_account" };
      try {
        const r = await call("DELETE", `/v1/devices/${deviceId}`, { token: account.deviceToken });
        if (r.status === 204) {
          if (deviceId === account.deviceId) await forget(account.deviceToken);
          else {
            memo.delete("devices");
            const s = await loadSnap(account);
            if (Array.isArray(s?.devices)) saveSnap(account, { devices: s.devices.filter((d) => d?.id !== deviceId) });
          }
          return { ok: true };
        }
        if (r.status === 404) return { ok: false, error: "not_found" };
        if (r.status === 401) { await forget(account.deviceToken); return { ok: false, error: "unauthorized" }; }
        if (r.status === 429) return { ok: false, error: "rate_limited" };
      } catch {}
      return { ok: false, error: OFFLINE };
    },

    /** ACCOUNT_RESTORE: this browser joins the account the key belongs to (replacing its current device). */
    restore(input) {
      const accountKey = canonicalAccountKey(input);
      if (!accountKey) return Promise.resolve({ ok: false, error: "bad_key" });
      return serial(async () => {
        const r = await join(accountKey, "restore");
        if (r.ok) {
          try { await area.remove(KEYS.accountBackupSkip); } catch {}
          if (syncArea && await backupEnabled()) {
            const account = await load();
            if (account) await writeBackup(account);
          }
        }
        return r;
      });
    },

    /** ACCOUNT_BACKUP_GET / ACCOUNT_BACKUP_SET */
    backupStatus,
    setBackupEnabled,
    /** storage.sync's KEYS.accountBackup changed (its new value) */
    backupChanged,
    /** Background start / popup open: writes the backup if storage.sync has none */
    fillBackup,
    /** Background start: a backup that landed while the background slept is acted on, else one is written */
    async checkBackup() {
      let raw;
      try { raw = syncArea ? (await syncArea.get(KEYS.accountBackup))?.[KEYS.accountBackup] : undefined; } catch { return; }
      if (validBackup(raw)) await backupChanged(raw);
      await fillBackup();
    },

    /** POST /v1/activity for real use that isn't a counter (e.g. setting up an alert). Silent. */
    async activity(kind) {
      const account = await load();
      if (!account) return;
      try {
        const r = await call("POST", "/v1/activity", { token: account.deviceToken, body: { kind } });
        if (r.status === 401) await forget(account.deviceToken);
      } catch {}
    },

    /**
     * GET_STATS: the account's sums over all devices for the period, plus what this device counted
     * but hasn't uploaded yet. Falls back to this browser's own numbers.
     */
    async readStats(period) {
      const local = await statsStore.read(period);
      const account = await load();
      if (!account) return { ...local, scope: "local" };
      try {
        const body = await serverStats(account);
        return body ? await accountStats(account, local, body) : { ...local, scope: "local" };
      } catch {
        return { ...local, scope: "local" };
      }
    },
  };
}

// The background's client; created on first use so importing this file needs no browser
/** @type {ReturnType<typeof createAccountClient> | null} */
let shared = null;
export function account() {
  if (!shared) {
    shared = createAccountClient({
      area: extApi.storage.local,
      statsStore: stats(),
      getInstallId: installId,
      replaceInstallId: newInstallId,
      syncArea: extApi.storage?.sync || null,
      onJoined: (kind) => { settingsSync().joined(kind).catch(() => {}); },
    });
  }
  return shared;
}

// The background's settings sync, sharing the account client's stored account
/** @type {ReturnType<typeof createSettingsSync> | null} */
let sharedSync = null;
export function settingsSync() {
  if (!sharedSync) {
    sharedSync = createSettingsSync({
      area: extApi.storage.local,
      currentAccount: () => account().current(),
      dropToken: (token) => account().forget(token),
    });
  }
  return sharedSync;
}
