// Local per-UTC-day usage stats in storage.local (KEYS.stats)
import { extApi, KEYS, isObj } from "../shared/protocol.js";

export const STATS_CONFIG = Object.freeze({
  scanSeconds: 30,
  poolOpenSeconds: 20,
  scanDedupeMs: 10 * 60 * 1000,
  keepDays: 365,
});

export const STATS_PERIODS = Object.freeze(["7d", "30d", "all"]);
const PERIOD_DAYS = { "7d": 7, "30d": 30 };
const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export const timeSavedSeconds = (scans, poolOpens) =>
  count(scans) * STATS_CONFIG.scanSeconds + count(poolOpens) * STATS_CONFIG.poolOpenSeconds;

export const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
export const dayKeyBefore = (ms, offset) => dayKey(ms - offset * 86_400_000);

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalize(raw) {
  const src = isObj(raw) ? raw : {};
  const days = {};
  if (isObj(src.days)) {
    for (const [k, v] of Object.entries(src.days)) {
      if (!DAY_RE.test(k) || !isObj(v)) continue;
      const scans = count(v.scans), opens = count(v.opens);
      if (scans || opens) days[k] = { scans, opens };
    }
  }
  const older = isObj(src.older) ? { scans: count(src.older.scans), opens: count(src.older.opens) } : { scans: 0, opens: 0 };
  const recent = {};
  if (isObj(src.recent)) {
    for (const [k, v] of Object.entries(src.recent)) if (k && Number.isFinite(v)) recent[k] = v;
  }
  return { days, older, recent };
}

function prune(data, now) {
  let changed = false;
  const oldest = dayKeyBefore(now, STATS_CONFIG.keepDays - 1);
  for (const [k, v] of Object.entries(data.days)) {
    if (k < oldest) {
      data.older.scans += v.scans;
      data.older.opens += v.opens;
      delete data.days[k];
      changed = true;
    }
  }
  for (const [addr, t] of Object.entries(data.recent)) {
    if (now - t >= STATS_CONFIG.scanDedupeMs || t > now) {
      delete data.recent[addr];
      changed = true;
    }
  }
  return changed;
}

/** @param {{ get(key: string): Promise<Record<string, any>>, set(items: Record<string, any>): Promise<void> }} area */
export function createStatsStore(area) {
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  const serial = (fn) => { const run = queue.then(() => fn()); queue = run.catch(() => {}); return run; };

  async function load() {
    try { return normalize((await area.get(KEYS.stats))?.[KEYS.stats]); }
    catch { return normalize(null); }
  }

  async function update(now, change) {
    const data = await load();
    const pruned = prune(data, now), counted = change(data);
    if (counted || pruned) await area.set({ [KEYS.stats]: data });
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
    recordPoolOpen: (now = Date.now()) => serial(() => update(now, (data) => { bump(data, now, "opens"); return true; })),
    days: (now = Date.now()) => serial(async () => { const data = await load(); prune(data, now); return data.days; }),
    older: (now = Date.now()) => serial(async () => { const data = await load(); prune(data, now); return { ...data.older }; }),
    read(period, now = Date.now()) {
      const p = STATS_PERIODS.includes(period) ? period : "7d";
      return serial(async () => {
        const data = await load();
        let scans = 0, opens = 0;
        if (p === "all") {
          scans = data.older.scans;
          opens = data.older.opens;
          for (const v of Object.values(data.days)) { scans += v.scans; opens += v.opens; }
        } else {
          const from = dayKeyBefore(now, PERIOD_DAYS[p] - 1), to = dayKey(now);
          for (const [k, v] of Object.entries(data.days)) {
            if (k >= from && k <= to) { scans += v.scans; opens += v.opens; }
          }
        }
        return { period: p, scans, poolOpens: opens, timeSavedSec: timeSavedSeconds(scans, opens) };
      });
    },
  };
}

/** @type {ReturnType<typeof createStatsStore> | null} */
let shared = null;
export const stats = () => shared || (shared = createStatsStore(extApi.storage.local));
