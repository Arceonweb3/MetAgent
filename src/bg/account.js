// Anonymous account, device management, per-day stats sync & storage.sync backup
import { extApi, KEYS, ACCOUNT_API_URL, canonicalAccountKey, isObj } from "../shared/protocol.js";
import { installId, newInstallId } from "./coingecko.js";
import { stats, timeSavedSeconds, dayKey, dayKeyBefore, STATS_CONFIG } from "./stats.js";
import { createSettingsSync, accountApiCall } from "./settings-sync.js";

export const ACCOUNT_CONFIG = Object.freeze({
  timeoutMs: 8000,
  statsTimeoutMs: 2500,
  syncMinutes: 15,
  maxDaysPerUpload: 400,
  cacheMs: 30_000,
});

const TOKEN_RE = /^[A-Za-z0-9_-]{43,128}$/;
/** @type {Record<string, number>} */
const PERIOD_DAYS = { "7d": 7, "30d": 30 };

export function deviceLabel(ua = globalThis.navigator?.userAgent || "", isBrave = !!(/** @type {any} */ (globalThis.navigator))?.brave) {
  const browser = /Firefox\//.test(ua) ? "Firefox"
    : /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
    : /Vivaldi\//.test(ua) ? "Vivaldi"
    : isBrave ? "Brave"
    : /Chrome\//.test(ua) ? "Chrome" : "Browser";
  const os = /Android/.test(ua) ? "Android"
    : /iPhone|iPad/.test(ua) ? "iOS"
    : /CrOS/.test(ua) ? "ChromeOS"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS"
    : /Windows/.test(ua) ? "Windows"
    : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

const isAccount = (a) => isObj(a) && typeof a.accountId === "string" && typeof a.deviceId === "string" &&
  typeof a.deviceToken === "string" && TOKEN_RE.test(a.deviceToken) && typeof a.accountKey === "string";

function validBackup(b) {
  if (!isObj(b) || b.v !== 1 || typeof b.accountId !== "string" || !b.accountId) return null;
  const accountKey = canonicalAccountKey(b.accountKey);
  return accountKey ? { accountId: b.accountId, accountKey } : null;
}
const nonNeg = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const OFFLINE = "offline";

/**
 * @param {{
 *   area: { get(k: string): Promise<any>, set(v: object): Promise<void>, remove(k: string | string[]): Promise<void> },
 *   fetchImpl?: typeof fetch,
 *   statsStore: { days(now?: number): Promise<Record<string, { scans: number, opens: number }>>, older?(now?: number): Promise<{ scans: number, opens: number }>, read(p: string, now?: number): Promise<any> },
 *   getInstallId: () => Promise<string>, replaceInstallId: () => Promise<string>,
 *   label?: () => string, now?: () => number, baseUrl?: string,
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

  /**
   * @param {string} method @param {string} path
   * @param {{ token?: string | null, body?: any, timeoutMs?: number }} [opts]
   * @returns {Promise<{ status: number, body: any }>}
   */
  async function call(method, path, opts = {}) {
    const r = await accountApiCall(fetchImpl, baseUrl + path, { method, timeoutMs: ACCOUNT_CONFIG.timeoutMs, ...opts });
    if (!r) throw new Error(OFFLINE);
    return r;
  }

  async function load() {
    try {
      const a = (await area.get(KEYS.account))?.[KEYS.account];
      return isAccount(a) ? a : null;
    } catch { return null; }
  }
  const save = (account) => area.set({ [KEYS.account]: account });

  async function forget(token) {
    const cur = await load();
    if (cur && cur.deviceToken !== token) return;
    if (cur) try { await area.set({ [KEYS.accountBackupSkip]: cur.accountId }); } catch {}
    memo.clear();
    snap = null;
    snapLoaded = true;
    try { await area.remove([KEYS.account, KEYS.accountSync, KEYS.accountView]); } catch {}
  }

  async function loadSync() {
    try {
      const s = (await area.get(KEYS.accountSync))?.[KEYS.accountSync];
      if (isObj(s) && typeof s.deviceId === "string" && isObj(s.sent)) return s;
    } catch {}
    return null;
  }

  /** @type {Map<string, { token: string, at: number, value?: any, pending?: Promise<any> }>} */
  const memo = new Map();
  /** @type {{ deviceId: string, plan?: string, devices?: any[], stats?: any } | null} */
  let snap = null;
  let snapLoaded = false;

  function remember(name, account, loader) {
    const hit = memo.get(name);
    if (hit && hit.token === account.deviceToken) {
      if (hit.pending) return hit.pending;
      if (now() - hit.at < ACCOUNT_CONFIG.cacheMs) return Promise.resolve(hit.value);
    }
    const entry = { token: account.deviceToken, at: 0, pending: /** @type {Promise<any> | undefined} */ (undefined), value: undefined };
    const pending = loader().then(({ value, keep }) => {
      if (memo.get(name) !== entry) return value;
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
        if (isObj(s) && typeof s.deviceId === "string" && !snap) snap = s;
      } catch {}
    }
    return snap && snap.deviceId === account.deviceId ? snap : null;
  }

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
      if (r.status === 409 && attempt === 0) { id = await replaceInstallId(); continue; }
      break;
    }
    throw new Error(OFFLINE);
  }

  async function backupEnabled() {
    try {
      const p = (await area.get(KEYS.accountBackupPrefs))?.[KEYS.accountBackupPrefs];
      return !(isObj(p) && p.enabled === false);
    } catch { return true; }
  }

  async function readBackup() {
    if (!syncArea) throw new Error("unavailable");
    return validBackup((await syncArea.get(KEYS.accountBackup))?.[KEYS.accountBackup]);
  }
  const readBackupSafe = () => readBackup().catch(() => null);

  async function writeBackup(account) {
    if (!syncArea) return;
    try { await syncArea.set({ [KEYS.accountBackup]: { v: 1, accountId: account.accountId, accountKey: account.accountKey, at: now() } }); } catch {}
  }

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
    } catch { return null; }
  }

  async function fillBackupNow() {
    if (!syncArea || !(await backupEnabled())) return;
    const account = await load();
    if (!account) return;
    let b;
    try { b = await readBackup(); } catch { return; }
    if (!b) await writeBackup(account);
  }

  /** @type {Promise<any>} */
  let chain = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  /** @returns {Promise<{ ok: true } | { ok: false, error: string }>} */
  async function join(accountKey, origin) {
    const cur = await load();
    let id = await getInstallId();
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await call("POST", "/v1/auth/restore", {
          token: cur?.deviceToken || null,
          body: { accountKey, installId: id, label: label().slice(0, 40) },
        });
        if (r.status === 201 && isObj(r.body) && isAccount({ ...r.body, accountKey })) {
          dropCached();
          await save({ accountId: r.body.accountId, deviceId: r.body.deviceId, deviceToken: r.body.deviceToken, accountKey, origin });
          try { await area.remove(KEYS.accountSync); } catch {}
          await sync().catch(() => {});
          try { onJoined("restore"); } catch {}
          return { ok: true };
        }
        if (r.status === 401) return { ok: false, error: "invalid_key" };
        if (r.status === 400) return { ok: false, error: "bad_key" };
        if (r.status === 429) return { ok: false, error: "rate_limited" };
        if (r.status === 409 && attempt === 0) { id = await replaceInstallId(); continue; }
        break;
      }
    } catch {}
    return { ok: false, error: OFFLINE };
  }

  async function joinBackup(b) {
    const r = await join(b.accountKey, "backup");
    if (!r.ok && r.error === "invalid_key") await removeBackup(b.accountKey);
    return r;
  }

  /** @type {Promise<any> | null} */
  let ensuring = null;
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
            if (!r.ok && (r.error === OFFLINE || r.error === "rate_limited")) throw new Error(OFFLINE);
          }
        }
        const account = await signup();
        sync().catch(() => {});
        try { onJoined("signup"); } catch {}
        if (on) await fillBackupNow();
        return account;
      }).finally(() => { ensuring = null; });
    }
    return ensuring;
  }

  const backupChanged = (value) => serial(async () => {
    const b = validBackup(value);
    if (!b || !(await backupEnabled())) return;
    const account = await load();
    if (!account || account.origin !== "signup" || account.accountId === b.accountId) return;
    if (b.accountId === (await skippedAccount())) return;
    await joinBackup(b);
  });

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

  const fillBackup = () => serial(fillBackupNow);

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

  /** @type {Promise<void> | null} */
  let syncing = null;
  let syncAgain = false;
  function sync() {
    if (syncing) { syncAgain = true; return syncing; }
    syncing = (async () => {
      do {
        syncAgain = false;
        await doSync();
      } while (syncAgain);
    })().finally(() => { syncing = null; });
    return syncing;
  }

  async function doSync() {
    const account = await load();
    if (!account) return;
    const t = now(), from = dayKeyBefore(t, STATS_CONFIG.keepDays - 1);
    const prev = await loadSync();
    const sent = prev && prev.deviceId === account.deviceId ? { ...prev.sent } : {};
    const changed = Object.entries(await statsStore.days(t))
      .filter(([day, v]) => day >= from && (sent[day]?.[0] !== v.scans || sent[day]?.[1] !== v.opens))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, v]) => ({ day, scans: v.scans, opens: v.opens }));

    for (let i = 0; i < changed.length; i += ACCOUNT_CONFIG.maxDaysPerUpload) {
      if ((await load())?.deviceToken !== account.deviceToken) return;
      const chunk = changed.slice(i, i + ACCOUNT_CONFIG.maxDaysPerUpload);
      let r;
      try { r = await call("POST", "/v1/stats", { token: account.deviceToken, body: { days: chunk } }); }
      catch { return; }
      if (r.status === 401) { await forget(account.deviceToken); return; }
      if (r.status !== 200) return;
      for (const d of chunk) sent[d.day] = [d.scans, d.opens];
    }
    for (const day of Object.keys(sent)) if (day < from) delete sent[day];
    if ((await load())?.deviceToken !== account.deviceToken) return;
    try { await area.set({ [KEYS.accountSync]: { deviceId: account.deviceId, sent } }); } catch {}
  }

  async function current() {
    if (ensuring) try { return await ensuring; } catch { return null; }
    return load();
  }

  async function authFail(r, account) {
    if (r.status === 401) { await forget(account.deviceToken); return { ok: false, error: "unauthorized" }; }
    return { ok: false, error: r.status === 429 ? "rate_limited" : OFFLINE };
  }

  async function get() {
    let account;
    try { account = await ensure(); } catch { return { ok: true, status: "offline" }; }
    try {
      const me = await remember("me", account, async () => {
        const r = await call("GET", "/v1/me", { token: account.deviceToken });
        if (r.status === 200 && r.body) {
          const value = { plan: typeof r.body.plan === "string" && r.body.plan ? r.body.plan : "free", deviceId: r.body.deviceId || account.deviceId };
          saveSnap(account, { plan: value.plan });
          return { value, keep: true };
        }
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
        return { value: await authFail(r, account), keep: false };
      });
    } catch { return { ok: false, error: OFFLINE }; }
  }

  function serverStats(account) {
    return remember("stats", account, async () => {
      const r = await call("GET", "/v1/stats", { token: account.deviceToken, timeoutMs: ACCOUNT_CONFIG.statsTimeoutMs });
      if (r.status === 401) await forget(account.deviceToken);
      if (r.status !== 200 || !Array.isArray(r.body?.days)) return { value: null, keep: false };
      const s = await loadSync();
      const value = { days: r.body.days, from: r.body.from, sent: s && s.deviceId === account.deviceId ? s.sent : {} };
      saveSnap(account, { stats: value });
      return { value, keep: true };
    });
  }

  /** @param {string} period @param {any} body @param {Record<string, { scans: number, opens: number }> | null} [localDays] @param {number} [t] @param {{ scans: number, opens: number } | null} [localOlder] */
  async function accountStats(period, body, localDays = null, t = now(), localOlder = null) {
    const to = dayKey(t);
    const oldestKept = dayKeyBefore(t, STATS_CONFIG.keepDays - 1);
    const from = period === "all"
      ? (typeof body.from === "string" ? body.from : oldestKept)
      : dayKeyBefore(t, PERIOD_DAYS[period] - 1);

    const perDay = new Map();
    for (const d of body.days) {
      if (typeof d?.day === "string") perDay.set(d.day, { scans: nonNeg(d.scans), opens: nonNeg(d.opens) });
    }
    const sent = isObj(body.sent) ? body.sent : {};
    for (const [day, v] of Object.entries(localDays ?? await statsStore.days(t))) {
      const s = Array.isArray(sent[day]) ? sent[day] : [0, 0];
      const extraScans = Math.max(0, v.scans - nonNeg(s[0])), extraOpens = Math.max(0, v.opens - nonNeg(s[1]));
      if (!extraScans && !extraOpens) continue;
      const cur = perDay.get(day) || { scans: 0, opens: 0 };
      perDay.set(day, { scans: cur.scans + extraScans, opens: cur.opens + extraOpens });
    }
    let scans = 0, opens = 0, olderServerScans = 0, olderServerOpens = 0;
    for (const [day, v] of perDay) {
      if (day < from || day > to) continue;
      if (period === "all" && day < oldestKept) {
        olderServerScans += v.scans;
        olderServerOpens += v.opens;
      } else {
        scans += v.scans;
        opens += v.opens;
      }
    }
    if (period === "all") {
      const older = localOlder ?? (typeof statsStore.older === "function" ? await statsStore.older(t) : null);
      scans += Math.max(olderServerScans, nonNeg(older?.scans));
      opens += Math.max(olderServerOpens, nonNeg(older?.opens));
    }
    return { period, scans, poolOpens: opens, timeSavedSec: timeSavedSeconds(scans, opens), scope: "account" };
  }

  return {
    ensure, sync, current: load, forget, get, devices,
    backupStatus, setBackupEnabled, backupChanged, fillBackup,
    async warm() {
      const reply = await get();
      if (reply.status === "ready") {
        const account = await load();
        if (account) { devices().catch(() => {}); serverStats(account).catch(() => {}); }
      }
      return reply;
    },
    async cached() {
      const account = await load(), s = account ? await loadSnap(account) : null;
      if (!account || !s || typeof s.plan !== "string") return { ok: false };
      /** @type {Record<string, any> | null} */
      let byPeriod = null;
      if (isObj(s.stats) && Array.isArray(s.stats.days)) {
        const t = now(), localDays = await statsStore.days(t);
        const localOlder = typeof statsStore.older === "function" ? await statsStore.older(t) : null;
        byPeriod = {};
        for (const p of ["7d", "30d", "all"]) byPeriod[p] = await accountStats(p, s.stats, localDays, t, localOlder);
      }
      return { ok: true, status: "ready", plan: s.plan, deviceId: account.deviceId, devices: Array.isArray(s.devices) ? s.devices : null, stats: byPeriod };
    },
    async key() {
      const account = await load();
      return account ? { ok: true, accountKey: account.accountKey } : { ok: false };
    },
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
        return r.status === 404 ? { ok: false, error: "not_found" } : authFail(r, account);
      } catch { return { ok: false, error: OFFLINE }; }
    },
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
    async checkBackup() {
      let raw;
      try { raw = syncArea ? (await syncArea.get(KEYS.accountBackup))?.[KEYS.accountBackup] : undefined; } catch { return; }
      if (validBackup(raw)) await backupChanged(raw);
      await fillBackup();
    },
    async activity(kind) {
      const account = await load();
      if (!account) return;
      try {
        const r = await call("POST", "/v1/activity", { token: account.deviceToken, body: { kind } });
        if (r.status === 401) await forget(account.deviceToken);
      } catch {}
    },
    async readStats(period) {
      const local = await statsStore.read(period), account = await load();
      if (!account) return { ...local, scope: "local" };
      try {
        const body = await serverStats(account);
        return body ? await accountStats(local.period, body) : { ...local, scope: "local" };
      } catch { return { ...local, scope: "local" }; }
    },
  };
}

/** @type {ReturnType<typeof createAccountClient> | null} */
let shared = null;
export const account = () => shared || (shared = createAccountClient({
  area: extApi.storage.local, statsStore: stats(),
  getInstallId: installId, replaceInstallId: newInstallId,
  syncArea: extApi.storage?.sync || null,
  onJoined: (kind) => { settingsSync().joined(kind).catch(() => {}); },
}));

/** @type {ReturnType<typeof createSettingsSync> | null} */
let sharedSync = null;
export const settingsSync = () => sharedSync || (sharedSync = createSettingsSync({
  area: extApi.storage.local,
  currentAccount: () => account().current(),
  dropToken: (token) => account().forget(token),
}));
