/* ──────────────────────────────────────────────────────────────
   MetAgent — Account (background)
   An invisible account, made the first time the popup opens:
   POST /v1/auth/anonymous with this install's ID returns an
   account key (for restoring on another browser) and a device
   token (sent as Bearer on every call). Both live only in
   storage.local under KEYS.account; the server keeps only hashes.
   Also: per-day stats upload (POST /v1/stats), account-wide stats
   for the Stats tab, devices, restore with a key, activity.
   Every failure answers "offline" and touches nothing else: all
   free features work without the account server.
   ────────────────────────────────────────────────────────────── */

import { extApi, KEYS, ACCOUNT_API_URL } from "../shared/protocol.js";
import { installId, newInstallId } from "./coingecko.js";
import { stats, timeSavedSeconds, dayKey, dayKeyBefore, STATS_CONFIG } from "./stats.js";

export const ACCOUNT_CONFIG = Object.freeze({
  timeoutMs: 8000,
  statsTimeoutMs: 2500,  // the Stats tab's read; the popup gives GET_STATS 4 s
  syncMinutes: 15,       // the background's sync alarm
  maxDaysPerUpload: 400, // the server's limit per POST /v1/stats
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
 * }} deps
 */
export function createAccountClient(deps) {
  const {
    area, statsStore, getInstallId, replaceInstallId,
    fetchImpl = (...a) => fetch(...a),
    label = () => deviceLabel(),
    now = () => Date.now(),
    baseUrl = ACCOUNT_API_URL,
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
    try { await area.remove([KEYS.account, KEYS.accountSync]); } catch {}
  }

  async function loadSync() {
    try {
      const s = (await area.get(KEYS.accountSync))?.[KEYS.accountSync];
      if (isPlainObject(s) && typeof s.deviceId === "string" && isPlainObject(s.sent)) return s;
    } catch {}
    return null;
  }

  // ── Sign-up ──

  async function signup() {
    let id = await getInstallId();
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await call("POST", "/v1/auth/anonymous", { body: { installId: id, label: label().slice(0, 40) } });
      if (r.status === 201 && isAccount(r.body)) {
        const account = {
          accountId: r.body.accountId, deviceId: r.body.deviceId,
          deviceToken: r.body.deviceToken, accountKey: r.body.accountKey,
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

  /** @type {Promise<any> | null} */
  let ensuring = null;
  /** The stored account, or a new one from a silent sign-up. One sign-up at a time. */
  function ensure() {
    if (!ensuring) {
      ensuring = (async () => {
        const stored = await load();
        if (stored) return stored;
        const account = await signup();
        syncSoon(); // first upload: all local days
        return account;
      })().finally(() => { ensuring = null; });
    }
    return ensuring;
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

  // ── Public ──

  return {
    ensure,
    sync,

    /** ACCOUNT_GET: signs up if needed, then asks the server for the plan. */
    async get() {
      let account;
      try {
        account = await ensure();
      } catch {
        return { ok: true, status: "offline" };
      }
      try {
        const r = await call("GET", "/v1/me", { token: account.deviceToken });
        if (r.status === 200 && r.body) {
          return { ok: true, status: "ready", plan: r.body.plan || "free", deviceId: r.body.deviceId || account.deviceId };
        }
        // Device removed (from another browser) or account gone: the next call signs up fresh
        if (r.status === 401) await forget(account.deviceToken);
      } catch {}
      return { ok: true, status: "offline" };
    },

    /** ACCOUNT_KEY */
    async key() {
      const account = await load();
      return account ? { ok: true, accountKey: account.accountKey } : { ok: false };
    },

    /** ACCOUNT_DEVICES */
    async devices() {
      const account = await load();
      if (!account) return { ok: false, error: "no_account" };
      try {
        const r = await call("GET", "/v1/devices", { token: account.deviceToken });
        if (r.status === 200 && Array.isArray(r.body?.devices)) return { ok: true, devices: r.body.devices };
        if (r.status === 401) { await forget(account.deviceToken); return { ok: false, error: "unauthorized" }; }
        if (r.status === 429) return { ok: false, error: "rate_limited" };
      } catch {}
      return { ok: false, error: OFFLINE };
    },

    /** ACCOUNT_REMOVE_DEVICE */
    async removeDevice(deviceId) {
      if (typeof deviceId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(deviceId)) return { ok: false, error: "bad_request" };
      const account = await load();
      if (!account) return { ok: false, error: "no_account" };
      try {
        const r = await call("DELETE", `/v1/devices/${deviceId}`, { token: account.deviceToken });
        if (r.status === 204) {
          if (deviceId === account.deviceId) await forget(account.deviceToken);
          return { ok: true };
        }
        if (r.status === 404) return { ok: false, error: "not_found" };
        if (r.status === 401) { await forget(account.deviceToken); return { ok: false, error: "unauthorized" }; }
        if (r.status === 429) return { ok: false, error: "rate_limited" };
      } catch {}
      return { ok: false, error: OFFLINE };
    },

    /** ACCOUNT_RESTORE: this browser joins the account the key belongs to (replacing its current device). */
    async restore(input) {
      const accountKey = canonicalAccountKey(input);
      if (!accountKey) return { ok: false, error: "bad_key" };
      const current = await load();
      let id = await getInstallId();
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const r = await call("POST", "/v1/auth/restore", {
            token: current?.deviceToken || null,
            body: { accountKey, installId: id, label: label().slice(0, 40) },
          });
          if (r.status === 201 && r.body && typeof r.body.deviceToken === "string") {
            await save({ accountId: r.body.accountId, deviceId: r.body.deviceId, deviceToken: r.body.deviceToken, accountKey });
            try { await area.remove(KEYS.accountSync); } catch {}
            await sync().catch(() => {}); // full upload of this browser's days to the restored account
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
        // Short: the Stats tab waits for this answer (it falls back to local numbers)
        const r = await call("GET", "/v1/stats", { token: account.deviceToken, timeoutMs: ACCOUNT_CONFIG.statsTimeoutMs });
        if (r.status === 401) await forget(account.deviceToken);
        if (r.status !== 200 || !Array.isArray(r.body?.days)) return { ...local, scope: "local" };

        const t = now();
        const to = dayKey(t);
        const from = local.period === "all"
          ? (typeof r.body.from === "string" ? r.body.from : dayKeyBefore(t, STATS_CONFIG.keepDays - 1))
          : dayKeyBefore(t, PERIOD_DAYS[local.period] - 1);

        const perDay = new Map();
        for (const d of r.body.days) {
          if (typeof d?.day !== "string") continue;
          perDay.set(d.day, { scans: nonNeg(d.scans), opens: nonNeg(d.opens) });
        }
        // This device's counts not yet on the server
        const sync = await loadSync();
        const sent = sync && sync.deviceId === account.deviceId ? sync.sent : {};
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
    });
  }
  return shared;
}
