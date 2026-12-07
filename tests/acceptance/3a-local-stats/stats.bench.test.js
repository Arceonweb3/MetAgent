// Hidden benchmark for task 3a-local-stats: src/bg/stats.js, protocol constants, isMeteoraPoolUrl.
// Run with TZ=America/New_York (see run.sh). Repo path comes from METAGENT_REPO.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

if (!process.env.TZ) process.env.TZ = "America/New_York";
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon/MetAgent");
const imp = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);

const stats = await imp("src/bg/stats.js");
const protocol = await imp("src/shared/protocol.js");
const pools = await imp("src/shared/pools.js");
const { STATS_CONFIG, STATS_PERIODS, timeSavedSeconds, createStatsStore } = stats;

const KEY = "metagent_stats";
const MIN = 60_000;
const DAY = 86_400_000;
const ADDR = (i) => `Addr${String(i).padStart(6, "0")}xxxxxxxxxxxxxxxxxxxxxxxxxx`;

// chrome.storage.local-like area. `latency` = random async delay in ms (0 = microtask).
function area(initial = {}, { latency = 0 } = {}) {
  const data = structuredClone(initial);
  const writes = [];
  const wait = () => (latency ? new Promise((r) => setTimeout(r, Math.random() * latency)) : Promise.resolve());
  return {
    data, writes,
    async get(keys) {
      await wait();
      const list = keys == null ? Object.keys(data) : typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = {};
      for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    async set(obj) {
      await wait();
      for (const k of Object.keys(obj)) writes.push(k);
      Object.assign(data, structuredClone(obj));
    },
    async remove(keys) {
      await wait();
      for (const k of [].concat(keys)) delete data[k];
    },
  };
}

const local = (y, mo, d, h = 12, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms).getTime();
const size = (a) => JSON.stringify(a.data[KEY] ?? null).length;

// ── Constants ──

test("STATS_CONFIG and STATS_PERIODS are frozen with the agreed values", () => {
  assert.ok(Object.isFrozen(STATS_CONFIG));
  assert.deepEqual({ ...STATS_CONFIG }, { scanSeconds: 30, poolOpenSeconds: 20, scanDedupeMs: 600000, keepDays: 400 });
  assert.ok(Object.isFrozen(STATS_PERIODS));
  assert.deepEqual([...STATS_PERIODS], ["7d", "30d", "all"]);
});

test("protocol exports the stats key and message types", () => {
  assert.equal(protocol.KEYS.stats, KEY);
  assert.equal(protocol.MSG.STATS_POOL_OPEN, "metagent_stats_pool_open");
  assert.equal(protocol.MSG.GET_STATS, "metagent_get_stats");
});

test("timeSavedSeconds: 30 s per scan, 20 s per pool open, bad inputs count as 0", () => {
  assert.equal(timeSavedSeconds(0, 0), 0);
  assert.equal(timeSavedSeconds(2, 3), 120);
  assert.equal(timeSavedSeconds(10, 0), 300);
  assert.equal(timeSavedSeconds(0, 7), 140);
  assert.equal(timeSavedSeconds(-1, 2), 40);
  assert.equal(timeSavedSeconds(3, -4), 90);
  assert.equal(timeSavedSeconds(NaN, 1), 20);
  assert.equal(timeSavedSeconds(1, Infinity), 30);
  assert.equal(timeSavedSeconds(-Infinity, NaN), 0);
  assert.equal(timeSavedSeconds(undefined, undefined), 0);
});

// ── recordScan ──

test("recordScan: dedupe window of 10 minutes per exact address, boundary included", async () => {
  const a = area();
  const s = createStatsStore(a);
  const t0 = local(2026, 12, 10, 9);
  const p = s.recordScan("TokenA", t0);
  assert.equal(typeof p?.then, "function", "returns a Promise");
  assert.equal(await p, true);
  assert.equal(await s.recordScan("TokenA", t0 + 1), false);
  assert.equal(await s.recordScan("TokenA", t0 + 599_999), false, "still inside the window");
  assert.equal(await s.recordScan("tokena", t0 + 1000), true, "exact string match: other case is another address");
  assert.equal(await s.recordScan("TokenB", t0 + 2000), true);
  assert.equal(await s.recordScan("TokenA", t0 + 600_000), true, "window has passed (not extended by the rejected tries)");
  assert.equal(await s.recordScan("TokenA", t0 + 600_001), false);
  const r = await s.read("all", t0 + 700_000);
  assert.equal(r.scans, 4);
  assert.equal(r.poolOpens, 0);
  assert.equal(r.timeSavedSec, 120);
});

test("recordScan: invalid addresses are not counted", async () => {
  const s = createStatsStore(area());
  const t = local(2026, 12, 10);
  for (const bad of ["", null, undefined, 42, {}, ["x"], true]) {
    assert.equal(await s.recordScan(bad, t), false, `address ${JSON.stringify(bad)}`);
  }
  assert.equal((await s.read("all", t)).scans, 0);
});

test("recordScan: dedupe survives a new store on the same storage (service worker restart)", async () => {
  const a = area();
  const t0 = local(2026, 12, 10, 9);
  assert.equal(await createStatsStore(a).recordScan("TokenA", t0), true);
  const s2 = createStatsStore(a);
  assert.equal(await s2.recordScan("TokenA", t0 + 5 * MIN), false);
  assert.equal(await s2.recordScan("TokenA", t0 + 11 * MIN), true);
  assert.equal((await s2.read("all", t0 + 12 * MIN)).scans, 2);
});

// ── recordPoolOpen / read ──

test("recordPoolOpen counts every call; read has the agreed shape", async () => {
  const s = createStatsStore(area());
  const t = local(2026, 12, 10);
  for (let i = 0; i < 3; i++) assert.equal(await s.recordPoolOpen(t + i), true);
  await s.recordScan("X", t);
  const r = await s.read("7d", t + 10);
  assert.deepEqual({ ...r }, { period: "7d", scans: 1, poolOpens: 3, timeSavedSec: 90 });
  const all = await s.read("all", t + 10);
  assert.deepEqual({ ...all }, { period: "all", scans: 1, poolOpens: 3, timeSavedSec: 90 });
  const m = await s.read("30d", t + 10);
  assert.equal(m.period, "30d");
});

test("read with no data is all zeros, for every period", async () => {
  const s = createStatsStore(area());
  for (const period of ["7d", "30d", "all"]) {
    assert.deepEqual({ ...(await s.read(period, local(2026, 12, 10))) }, { period, scans: 0, poolOpens: 0, timeSavedSec: 0 });
  }
});

test("7d / 30d / all follow local calendar days", async () => {
  const a = area();
  const s = createStatsStore(a);
  // pool opens on chosen local days, chronological
  const events = [
    local(2026, 8, 1, 12),        // ~131 days ago: only "all"
    local(2026, 11, 10, 23, 59),  // 30 days before Dec 10: outside 30d
    local(2026, 11, 11, 0, 5),    // 29 days before: inside 30d
    local(2026, 12, 3, 23, 55),   // 7 days before: outside 7d (and 21:00+ here is Dec 4 in UTC)
    local(2026, 12, 4, 0, 5),     // 6 days before: inside 7d
    local(2026, 12, 10, 0, 1),    // today
  ];
  for (const t of events) await s.recordPoolOpen(t);
  await s.recordScan("S1", local(2026, 12, 3, 21, 0));  // Dec 4 02:00 UTC, local Dec 3: not in 7d
  await s.recordScan("S2", local(2026, 12, 10, 20, 0)); // Dec 11 01:00 UTC, local today
  const now = local(2026, 12, 10, 21, 0);
  const w = await s.read("7d", now);
  assert.deepEqual([w.scans, w.poolOpens, w.timeSavedSec], [1, 2, 70], "7d");
  const m = await s.read("30d", now);
  assert.deepEqual([m.scans, m.poolOpens, m.timeSavedSec], [2, 4, 140], "30d");
  const all = await s.read("all", now);
  assert.deepEqual([all.scans, all.poolOpens, all.timeSavedSec], [2, 6, 180], "all");

  // A week later the late-evening scan of Dec 10 (Dec 11 in UTC) has left the 7d window
  const later = await s.read("7d", local(2026, 12, 17, 0, 30));
  assert.deepEqual([later.scans, later.poolOpens], [0, 0]);
});

test("7d window across a DST change still covers 7 whole local days", async () => {
  // US DST ends on 1 Nov 2026 (a 25-hour day). Now = 3 Nov 00:30 → window 28 Oct .. 3 Nov.
  const s = createStatsStore(area());
  await s.recordPoolOpen(local(2026, 10, 27, 23, 50)); // out
  await s.recordPoolOpen(local(2026, 10, 28, 0, 10));  // in
  await s.recordPoolOpen(local(2026, 11, 3, 0, 20));   // in
  const r = await s.read("7d", local(2026, 11, 3, 0, 30));
  assert.equal(r.poolOpens, 2);
});

test("unknown periods are read as 7d", async () => {
  const s = createStatsStore(area());
  const t = local(2026, 12, 10);
  await s.recordPoolOpen(t - 20 * DAY);
  await s.recordPoolOpen(t);
  for (const p of ["1y", "", undefined, null, 7, "ALL", "__proto__", "constructor", {}]) {
    const r = await s.read(p, t);
    assert.deepEqual({ ...r }, { period: "7d", scans: 0, poolOpens: 1, timeSavedSec: 20 }, `period ${String(p)}`);
  }
});

test("default `now` is Date.now()", async () => {
  const s = createStatsStore(area());
  assert.equal(await s.recordPoolOpen(), true);
  assert.equal(await s.recordScan("DefaultNowToken"), true);
  assert.equal(await s.recordScan("DefaultNowToken"), false);
  const r = await s.read("7d");
  assert.deepEqual([r.period, r.scans, r.poolOpens], ["7d", 1, 1]);
});

// ── keepDays ──

test("data older than keepDays still counts in 'all'; 7d/30d unaffected", async () => {
  const s = createStatsStore(area());
  const old = local(2025, 6, 1);
  await s.recordPoolOpen(old);
  await s.recordPoolOpen(old + MIN);
  await s.recordScan("OldToken", old);
  const now = local(2026, 12, 10); // > 400 days later
  await s.recordPoolOpen(now);
  await s.recordScan("NewToken", now);
  await s.recordPoolOpen(now + 1);
  for (const [p, scans, opens] of [["7d", 1, 2], ["30d", 1, 2], ["all", 2, 4]]) {
    const r = await s.read(p, now + 2);
    assert.deepEqual([r.scans, r.poolOpens, r.timeSavedSec], [scans, opens, scans * 30 + opens * 20], p);
  }
});

test("per-day storage stays bounded by keepDays", async () => {
  const a = area();
  const s = createStatsStore(a);
  const start = local(2023, 1, 1, 12);
  let at500 = 0;
  for (let d = 0; d < 1000; d++) {
    // local noon of day d (Date handles DST)
    const t = new Date(2023, 0, 1 + d, 12).getTime();
    await s.recordPoolOpen(t);
    if (d === 499) at500 = size(a);
  }
  const at1000 = size(a);
  assert.ok(at1000 <= at500 * 1.25 + 200, `stored size grew from ${at500} (500 days) to ${at1000} (1000 days)`);
  const end = new Date(2023, 0, 1 + 999, 12).getTime();
  assert.equal((await s.read("all", end)).poolOpens, 1000);
  assert.equal((await s.read("30d", end)).poolOpens, 30);
  assert.equal((await s.read("7d", end)).poolOpens, 7);
  assert.ok(start < end);
});

test("dedupe memory only keeps addresses inside the window", async () => {
  const a = area();
  const s = createStatsStore(a);
  let t = local(2026, 12, 1, 0, 0, 1);
  let counted = 0;
  for (let i = 0; i < 1000; i++) {
    if (await s.recordScan(ADDR(i), t)) counted++;
    t += 10 * MIN + 1; // each address is outside the window by the next scan
  }
  assert.equal(counted, 1000);
  assert.ok(size(a) < 8000, `stored stats are ${size(a)} chars after 1000 one-off scans over ~7 days`);
  assert.equal((await s.read("all", t)).scans, 1000);
});

// ── Concurrency ──

test("50 parallel recordPoolOpen on one store are all counted", async () => {
  const a = area({}, { latency: 5 });
  const s = createStatsStore(a);
  const t = local(2026, 12, 10);
  const res = await Promise.all(Array.from({ length: 50 }, (_, i) => s.recordPoolOpen(t + i)));
  assert.ok(res.every((r) => r === true));
  assert.equal((await s.read("all", t + 100)).poolOpens, 50);
  // a fresh store reads the same from storage
  assert.equal((await createStatsStore(a).read("7d", t + 100)).poolOpens, 50);
});

test("mixed parallel scans and pool opens lose no update; parallel duplicate scans count once", async () => {
  const a = area({}, { latency: 5 });
  const s = createStatsStore(a);
  const t = local(2026, 12, 10);
  const jobs = [];
  for (let i = 0; i < 20; i++) {
    jobs.push(s.recordScan(ADDR(i), t + i));
    jobs.push(s.recordPoolOpen(t + i));
  }
  const dup = Array.from({ length: 10 }, () => s.recordScan("SameToken", t + 50));
  const [, dupRes] = await Promise.all([Promise.all(jobs), Promise.all(dup)]);
  assert.equal(dupRes.filter((r) => r === true).length, 1, "exactly one of the duplicate scans counts");
  const r = await s.read("all", t + 100);
  assert.deepEqual([r.scans, r.poolOpens], [21, 20]);
});

test("reads interleaved with parallel writes see consistent final totals", async () => {
  const a = area({}, { latency: 5 });
  const s = createStatsStore(a);
  const t = local(2026, 12, 10);
  const jobs = [];
  for (let i = 0; i < 30; i++) {
    jobs.push(s.recordPoolOpen(t));
    if (i % 5 === 0) jobs.push(s.read("all", t));
  }
  await Promise.all(jobs);
  assert.equal((await s.read("all", t)).poolOpens, 30);
});

// ── Corrupt storage ──

const CORRUPT = [
  "garbage", 42, null, true, [], [1, 2, 3],
  { days: "x", total: -5, dedupe: 7 },
  { scans: -3, poolOpens: -9, total: { scans: -5, poolOpens: -5 }, days: { "2026-12-10": { scans: -3, poolOpens: "x" } }, recent: "x", seen: [1] },
  { days: { "2026-12-10": "nope" }, total: null, recent: { "Tok": "yesterday" } },
  { days: [ -1, -2 ], total: { scans: NaN, poolOpens: "7" } },
];

test("corrupt stored data never throws, reads as zero and is overwritten cleanly", async () => {
  for (const junk of CORRUPT) {
    const a = area({ [KEY]: junk });
    const s = createStatsStore(a);
    const t = local(2026, 12, 10);
    for (const p of ["7d", "30d", "all"]) {
      const r = await s.read(p, t);
      assert.deepEqual([r.scans, r.poolOpens, r.timeSavedSec], [0, 0, 0], `${JSON.stringify(junk)} ${p}`);
    }
    assert.equal(await s.recordPoolOpen(t), true);
    assert.equal(await s.recordScan("Tok", t), true, `${JSON.stringify(junk)}: scan counts`);
    const r = await s.read("all", t);
    assert.deepEqual([r.scans, r.poolOpens], [1, 1], `after writing over ${JSON.stringify(junk)}`);
    const stored = a.data[KEY];
    assert.ok(stored && typeof stored === "object" && !Array.isArray(stored), "a clean object is stored");
    // a fresh store agrees
    const r2 = await createStatsStore(a).read("7d", t);
    assert.deepEqual([r2.scans, r2.poolOpens], [1, 1]);
  }
});

test("missing storage reads as zero", async () => {
  const r = await createStatsStore(area({ other_key: 1 })).read("all", local(2026, 12, 10));
  assert.deepEqual([r.scans, r.poolOpens, r.timeSavedSec], [0, 0, 0]);
});

test("everything is stored under the single key metagent_stats", async () => {
  const a = area({ unrelated: "keep" });
  const s = createStatsStore(a);
  const t = local(2026, 12, 10);
  await s.recordScan("A", t);
  await s.recordPoolOpen(t);
  await s.read("all", t);
  assert.deepEqual(Object.keys(a.data).sort(), [KEY, "unrelated"].sort());
  assert.equal(a.data.unrelated, "keep");
  assert.ok(a.writes.length > 0 && a.writes.every((k) => k === KEY), `wrote keys ${[...new Set(a.writes)]}`);
});

// ── isMeteoraPoolUrl ──

const POOL = "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf";
test("isMeteoraPoolUrl accepts Meteora DLMM / DAMM v2 pool pages", () => {
  const { isMeteoraPoolUrl } = pools;
  for (const url of [
    `https://app.meteora.ag/dlmm/${POOL}`,
    `https://app.meteora.ag/dlmm/${POOL}?referral_code=9AY32DUVFD`,
    `https://app.meteora.ag/dammv2/${POOL}`,
    `https://app.meteora.ag/dammv2/${POOL}?a=1&b=2`,
  ]) assert.equal(isMeteoraPoolUrl(url), true, url);
  if (typeof pools.meteoraPoolUrl === "function") {
    assert.equal(isMeteoraPoolUrl(pools.meteoraPoolUrl("DLMM", POOL)), true);
    assert.equal(isMeteoraPoolUrl(pools.meteoraPoolUrl("DAMM v2", POOL)), true);
  }
});

test("isMeteoraPoolUrl rejects create links, other hosts, http and non-strings", () => {
  const { isMeteoraPoolUrl } = pools;
  for (const url of [
    "https://app.meteora.ag/create/dlmm/standard",
    "https://app.meteora.ag/create/dammv2/standard",
    `https://app.meteora.ag/create/dlmm/standard?metagent_mint=${POOL}`,
    `http://app.meteora.ag/dlmm/${POOL}`,
    `https://app.meteora.ag.evil.com/dlmm/${POOL}`,
    `https://evil.com/app.meteora.ag/dlmm/${POOL}`,
    `https://app.meteora.ag@evil.com/dlmm/${POOL}`,
    `https://evil.app.meteora.ag/dlmm/${POOL}`,
    `https://meteora.ag/dlmm/${POOL}`,
    "https://app.meteora.ag",
    "https://app.meteora.ag/",
    "https://app.meteora.ag/dlmm/",
    "https://app.meteora.ag/dlmm",
    `https://app.meteora.ag/pools/${POOL}`,
    `https://app.meteora.ag/damm/${POOL}`,
    `https://dexscreener.com/solana/${POOL}`,
    `javascript:alert(1)//https://app.meteora.ag/dlmm/${POOL}`,
    "",
  ]) assert.equal(isMeteoraPoolUrl(url), false, url);
  for (const v of [null, undefined, 42, {}, [`https://app.meteora.ag/dlmm/${POOL}`], new URL(`https://app.meteora.ag/dlmm/${POOL}`)]) {
    assert.equal(isMeteoraPoolUrl(v), false, `non-string ${String(v)}`);
  }
});
