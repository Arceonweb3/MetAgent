// Fake MetAgent account API (S1–S3 behaviour) shared by the node and Playwright benchmarks.
import crypto from "node:crypto";

export const API = "https://metagent-api.metagent.workers.dev";
const CROCK = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const DAY = 86400000;

export function utcDay(offset = 0, base = Date.now()) {
  const n = new Date(base);
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) + offset * DAY).toISOString().slice(0, 10);
}
export function normalizeKey(input) {
  if (typeof input !== "string") return null;
  let s = input.toUpperCase().replace(/[\s-]/g, "");
  if (s.startsWith("MA")) s = s.slice(2);
  s = s.replace(/[IL]/g, "1").replace(/O/g, "0");
  return /^[0-9A-HJKMNP-TV-Z]{24}$/.test(s) ? s : null;
}
export const canonicalKey = (k) => "MA-" + normalizeKey(k).match(/.{4}/g).join("-");
const rid = (p) => p + "_" + crypto.randomBytes(12).toString("base64url");
function newKey() {
  const chars = [...crypto.randomBytes(24)].map((b) => CROCK[b & 31]);
  chars[3] = "0"; chars[9] = "1"; chars[15] = "1"; // always has look-alike candidates
  return "MA-" + chars.join("").match(/.{4}/g).join("-");
}

export function createFakeApi() {
  const accounts = new Map();   // id -> { id, key, plan }
  const devices = new Map();    // id -> { id, accountId, installId, label, token, removed, firstSeen, lastSeen, country }
  const stats = new Map();      // `${accountId}|${deviceId}|${day}` -> { scans, opens }
  const calls = [];
  const takenInstalls = new Set();
  const fake = {
    accounts, devices, stats, calls, takenInstalls,
    mode: {},                   // route name or "*" -> "down" | "hang" | status number
    createAccount(installId = crypto.randomUUID(), label = "Firefox · Linux") {
      const acc = { id: rid("acc"), key: newKey(), plan: "free" };
      accounts.set(acc.id, acc);
      const dev = fake.addDevice(acc.id, installId, label);
      return { accountId: acc.id, accountKey: acc.key, deviceId: dev.id, deviceToken: dev.token };
    },
    addDevice(accountId, installId = crypto.randomUUID(), label = null, country = "DE") {
      const now = Date.now();
      const dev = { id: rid("dev"), accountId, installId, label, token: crypto.randomBytes(32).toString("base64url"), removed: false, firstSeen: now - 5 * DAY, lastSeen: now - 2 * 3600e3, country };
      devices.set(dev.id, dev);
      return dev;
    },
    putStats(accountId, deviceId, day, scans, opens) { stats.set(`${accountId}|${deviceId}|${day}`, { scans, opens }); },
    deviceByToken(tok) { for (const d of devices.values()) if (!d.removed && d.token === tok) return d; return null; },
    activeInstall(iid) { for (const d of devices.values()) if (!d.removed && d.installId === iid) return d; return null; },
    route(method, path) {
      if (path === "/v1/auth/anonymous") return "signup";
      if (path === "/v1/auth/restore") return "restore";
      if (path === "/v1/me") return "me";
      if (path === "/v1/stats") return method === "GET" ? "stats_get" : "stats_post";
      if (path === "/v1/activity") return "activity";
      if (path === "/v1/devices") return "devices";
      if (path.startsWith("/v1/devices/")) return "delete";
      return "other";
    },
    // -> { status, json } | { down: true } | { hang: true }
    handle({ method, url, headers = {}, body = null }) {
      const u = new URL(url);
      const path = u.pathname;
      let parsed = null;
      try { parsed = body ? JSON.parse(body) : null; } catch { parsed = undefined; }
      const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
      const name = fake.route(method, path);
      calls.push({ method, path, url, route: name, auth: h.authorization || "", headers: h, body: parsed, at: Date.now() });
      const m = fake.mode[name] ?? fake.mode["*"];
      if (m === "down") return { down: true };
      if (m === "hang") return { hang: true };
      if (typeof m === "number") return { status: m, json: { error: m === 429 ? "rate_limited" : m === 401 ? "unauthorized" : "internal" } };
      const err = (status, error) => ({ status, json: { error } });
      const bearer = /^Bearer (\S+)$/.exec(h.authorization || "");
      const caller = bearer ? fake.deviceByToken(bearer[1]) : null;
      const iidOk = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v);
      const labelOk = (v) => v === undefined || v === null || (typeof v === "string" && v.trim().length <= 40);
      switch (name) {
        case "signup": {
          if (method !== "POST") return err(405, "method_not_allowed");
          if (!parsed || !iidOk(parsed.installId) || !labelOk(parsed.label)) return err(400, "bad_request");
          if (fake.activeInstall(parsed.installId) || takenInstalls.has(parsed.installId)) return err(409, "install_exists");
          const acc = { id: rid("acc"), key: newKey(), plan: "free" };
          accounts.set(acc.id, acc);
          const dev = fake.addDevice(acc.id, parsed.installId, typeof parsed.label === "string" ? parsed.label.trim() || null : null, null);
          dev.firstSeen = dev.lastSeen = Date.now();
          return { status: 201, json: { accountId: acc.id, accountKey: acc.key, deviceId: dev.id, deviceToken: dev.token } };
        }
        case "restore": {
          if (!parsed || !iidOk(parsed.installId) || !labelOk(parsed.label)) return err(400, "bad_request");
          const core = normalizeKey(parsed.accountKey);
          if (!core) return err(400, "bad_request");
          const acc = [...accounts.values()].find((a) => normalizeKey(a.key) === core);
          if (!acc) return err(401, "invalid_key");
          const existing = fake.activeInstall(parsed.installId);
          if (existing) {
            if (!caller || caller.id !== existing.id) return err(409, "install_exists");
            existing.removed = true;
          }
          const dev = fake.addDevice(acc.id, parsed.installId, typeof parsed.label === "string" ? parsed.label.trim() || null : null, null);
          dev.firstSeen = dev.lastSeen = Date.now();
          return { status: 201, json: { accountId: acc.id, deviceId: dev.id, deviceToken: dev.token } };
        }
        default: break;
      }
      if (name === "other") return err(404, "not_found");
      if (!caller) return err(401, "unauthorized");
      caller.lastSeen = Date.now();
      const acc = accounts.get(caller.accountId);
      const from = utcDay(-364), to = utcDay(0), latest = utcDay(1);
      switch (name) {
        case "me": return { status: 200, json: { accountId: acc.id, deviceId: caller.id, plan: acc.plan, planExpiresAt: null } };
        case "activity":
          if (!parsed || parsed.kind !== "alert_setup") return err(400, "bad_request");
          return { status: 204, json: null };
        case "stats_post": {
          const days = parsed?.days;
          if (!Array.isArray(days) || days.length > 400) return err(400, "bad_request");
          const seen = new Set();
          for (const e of days) {
            const okN = (n) => Number.isInteger(n) && n >= 0 && n <= 100000;
            if (!e || typeof e.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.day) || !okN(e.scans) || !okN(e.opens) || seen.has(e.day)) return err(400, "bad_request");
            seen.add(e.day);
          }
          let stored = 0;
          for (const e of days) {
            if (e.day < from || e.day > latest) continue;
            stored++;
            const k = `${acc.id}|${caller.id}|${e.day}`;
            const old = stats.get(k) || { scans: 0, opens: 0 };
            stats.set(k, { scans: Math.max(old.scans, e.scans), opens: Math.max(old.opens, e.opens) });
          }
          return { status: 200, json: { stored, ignored: days.length - stored } };
        }
        case "stats_get": {
          const sums = new Map();
          for (const [k, v] of stats) {
            const [a, , d] = k.split("|");
            if (a !== acc.id || d < from || d > to) continue;
            const s = sums.get(d) || { scans: 0, opens: 0 };
            s.scans += v.scans; s.opens += v.opens; sums.set(d, s);
          }
          const days = [...sums].filter(([, s]) => s.scans + s.opens > 0).sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, s]) => ({ day, ...s }));
          const total = days.reduce((t, d) => ({ scans: t.scans + d.scans, opens: t.opens + d.opens }), { scans: 0, opens: 0 });
          return { status: 200, json: { from, to, days, total } };
        }
        case "devices": {
          if (method !== "GET") return err(405, "method_not_allowed");
          const list = [...devices.values()].filter((d) => d.accountId === acc.id && !d.removed)
            .sort((a, b) => b.lastSeen - a.lastSeen)
            .map((d) => ({ id: d.id, label: d.label, firstSeen: d.firstSeen, lastSeen: d.lastSeen, country: d.country, current: d.id === caller.id }));
          return { status: 200, json: { devices: list } };
        }
        case "delete": {
          if (method !== "DELETE") return err(405, "method_not_allowed");
          const id = decodeURIComponent(path.slice("/v1/devices/".length));
          const d = devices.get(id);
          if (!d || d.removed || d.accountId !== acc.id) return err(404, "not_found");
          d.removed = true;
          return { status: 204, json: null };
        }
        default: return err(404, "not_found");
      }
    },
    // fetch() for a node sandbox
    fetchFor(otherFetch) {
      return async (input, init = {}) => {
        const url = typeof input === "string" ? input : input?.url ?? String(input);
        if (!url.startsWith(API + "/")) return otherFetch(input, init);
        const headers = Object.fromEntries(new Headers(init.headers || (typeof input === "object" && input?.headers) || {}).entries());
        const method = (init.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
        const body = typeof init.body === "string" ? init.body : init.body == null ? null : String(init.body);
        const r = fake.handle({ method, url, headers, body });
        if (r.down) throw new TypeError("fetch failed");
        if (r.hang) {
          const signal = init.signal;
          return new Promise((_, reject) => {
            if (signal) {
              if (signal.aborted) reject(signal.reason ?? new DOMException("aborted", "AbortError"));
              signal.addEventListener("abort", () => reject(signal.reason ?? new DOMException("aborted", "AbortError")));
            }
          });
        }
        return new Response(r.json === null ? null : JSON.stringify(r.json), { status: r.status, headers: r.json === null ? {} : { "content-type": "application/json" } });
      };
    },
  };
  return fake;
}
