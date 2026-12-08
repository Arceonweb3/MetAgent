/* ──────────────────────────────────────────────────────────────
   MetAgent — Local usage stats (background)
   Counts tokens scanned and Meteora pools opened through MetAgent,
   per UTC calendar day (the same day boundary for every user and
   the account server), in storage.local under KEYS.stats. The
   popup's Stats tab reads them (MSG.GET_STATS). With an account,
   src/bg/account.js uploads the per-day totals (days()). The
   background is the only writer.
   ────────────────────────────────────────────────────────────── */

import { extApi, KEYS } from "../shared/protocol.js";

// Time-saved estimate per action, and how long one token counts as one scan
export const STATS_CONFIG = Object.freeze({
  scanSeconds: 30,
  poolOpenSeconds: 20,
  scanDedupeMs: 10 * 60 * 1000, // auto-refresh and re-renders of the same token count once
  keepDays: 365,                // older days fold into the all-time total (same window as the server)
});

export const STATS_PERIODS = Object.freeze(["7d", "30d", "all"]);
const PERIOD_DAYS = { "7d": 7, "30d": 30 };

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function timeSavedSeconds(scans, poolOpens) {
  return count(scans) * STATS_CONFIG.scanSeconds + count(poolOpens) * STATS_CONFIG.poolOpenSeconds;
}

// UTC calendar day as "YYYY-MM-DD"
export function dayKey(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// The UTC day `offset` days before `ms` (UTC has no DST; Date handles month ends)
export function dayKeyBefore(ms, offset) {
  return dayKey(ms - offset * 86_400_000);
}

const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Stored shape: { days: { "YYYY-MM-DD": { scans, opens } }, older: { scans, opens }, recent: { address: lastCountedMs } }
 * Anything malformed reads as empty.
 */
function normalize(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const days = {};
  if (isPlainObject(src.days)) {
    for (const [k, v] of Object.entries(src.days)) {
      if (!DAY_RE.test(k) || !isPlainObject(v)) continue;
      const scans = count(v.scans);
      const opens = count(v.opens);
      if (scans || opens) days[k] = { scans, opens };
    }
  }
  const older = isPlainObject(src.older) ? { scans: count(src.older.scans), opens: count(src.older.opens) } : { scans: 0, opens: 0 };
  const recent = {};
  if (isPlainObject(src.recent)) {
    for (const [k, v] of Object.entries(src.recent)) if (k && Number.isFinite(v)) recent[k] = v;
  }
  return { days, older, recent };
}

// Drops day buckets past keepDays (into `older`) and dedupe entries past their window
function prune(data, now) {
  const oldest = dayKeyBefore(now, STATS_CONFIG.keepDays - 1);
  for (const [k, v] of Object.entries(data.days)) {
    if (k < oldest) {
      data.older.scans += v.scans;
      data.older.opens += v.opens;
      delete data.days[k];
    }
  }
  for (const [addr, t] of Object.entries(data.recent)) {
    if (now - t >= STATS_CONFIG.scanDedupeMs || t > now) delete data.recent[addr];
  }
}

/**
 * @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} area
 */
export function createStatsStore(area) {
  // Writes run one after another, so parallel calls never overwrite each other
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  const serial = (fn) => {
    const run = queue.then(() => fn());
    queue = run.catch(() => {});
    return run;
  };

  async function load() {
    try {
      const got = await area.get(KEYS.stats);
      return normalize(got?.[KEYS.stats]);
    } catch {
      return normalize(null);
    }
  }

  async function update(now, change) {
    const data = await load();
    prune(data, now);
    const counted = change(data);
    await area.set({ [KEYS.stats]: data });
    return counted;
  }

  const bump = (data, now, field) => {
    const k = dayKey(now);
    const day = data.days[k] || (data.days[k] = { scans: 0, opens: 0 });
    day[field] += 1;
  };

  return {
    recordScan(address, now = Date.now()) {
      if (typeof address !== "string" || !address) return Promise.resolve(false);
      return serial(() => update(now, (data) => {
        const last = data.recent[address];
        if (Number.isFinite(last) && now - last < STATS_CONFIG.scanDedupeMs && last <= now) return false;
        data.recent[address] = now;
        bump(data, now, "scans");
        return true;
      }));
    },

    recordPoolOpen(now = Date.now()) {
      return serial(() => update(now, (data) => {
        bump(data, now, "opens");
        return true;
      }));
    },

    /** This device's per-day counts inside the kept window: { "YYYY-MM-DD": { scans, opens } } */
    days(now = Date.now()) {
      return serial(async () => {
        const data = await load();
        prune(data, now);
        return data.days;
      });
    },

    read(period, now = Date.now()) {
      const p = STATS_PERIODS.includes(period) ? period : "7d";
      return serial(async () => {
        const data = await load();
        let scans = 0;
        let opens = 0;
        if (p === "all") {
          scans = data.older.scans;
          opens = data.older.opens;
          for (const v of Object.values(data.days)) { scans += v.scans; opens += v.opens; }
        } else {
          const from = dayKeyBefore(now, PERIOD_DAYS[p] - 1);
          const to = dayKey(now);
          for (const [k, v] of Object.entries(data.days)) {
            if (k >= from && k <= to) { scans += v.scans; opens += v.opens; }
          }
        }
        return { period: p, scans, poolOpens: opens, timeSavedSec: timeSavedSeconds(scans, opens) };
      });
    },
  };
}

// The background's store; created on first use so importing this file needs no browser
/** @type {ReturnType<typeof createStatsStore> | null} */
let shared = null;
export function stats() {
  if (!shared) shared = createStatsStore(extApi.storage.local);
  return shared;
}
