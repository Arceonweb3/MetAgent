import test from "node:test";
import assert from "node:assert/strict";
import { createStatsStore, timeSavedSeconds, STATS_CONFIG, STATS_PERIODS } from "../src/bg/stats.js";
import { isMeteoraPoolUrl } from "../src/shared/pools.js";
import { KEYS } from "../src/shared/protocol.js";

const DAY = 86_400_000;
const NOON = new Date(2026, 11, 7, 12, 0, 0).getTime(); // local noon, 7 Dec 2026

function memoryArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: async (items) => { Object.assign(data, structuredClone(items)); },
  };
}

test("time saved: 30 s per scan, 20 s per pool open; bad input counts as 0", () => {
  assert.equal(timeSavedSeconds(2, 3), 2 * STATS_CONFIG.scanSeconds + 3 * STATS_CONFIG.poolOpenSeconds);
  assert.equal(timeSavedSeconds(-1, NaN), 0);
  assert.deepEqual([...STATS_PERIODS], ["7d", "30d", "all"]);
});

test("a token counts once per dedupe window, then again", async () => {
  const s = createStatsStore(memoryArea());
  assert.equal(await s.recordScan("MintA", NOON), true);
  assert.equal(await s.recordScan("MintA", NOON + STATS_CONFIG.scanDedupeMs - 1), false);
  assert.equal(await s.recordScan("MintB", NOON + 1), true);
  assert.equal(await s.recordScan("MintA", NOON + STATS_CONFIG.scanDedupeMs), true);
  assert.equal(await s.recordScan("", NOON), false);
  assert.equal(await s.recordScan(/** @type {any} */ (42), NOON), false);
  assert.equal((await s.read("7d", NOON + STATS_CONFIG.scanDedupeMs)).scans, 3);
});

test("7 days, 30 days and all time sum the right local days", async () => {
  const s = createStatsStore(memoryArea());
  for (const daysAgo of [0, 6, 7, 29, 30, 500]) await s.recordPoolOpen(NOON - daysAgo * DAY);
  assert.deepEqual(await s.read("7d", NOON), { period: "7d", scans: 0, poolOpens: 2, timeSavedSec: 40 });
  assert.equal((await s.read("30d", NOON)).poolOpens, 4);
  assert.equal((await s.read("all", NOON)).poolOpens, 6);
  assert.equal((await s.read("bogus", NOON)).period, "7d");
});

test("old days fold into the all-time total; storage stays bounded", async () => {
  const area = memoryArea();
  const s = createStatsStore(area);
  await s.recordPoolOpen(NOON - (STATS_CONFIG.keepDays + 10) * DAY);
  await s.recordScan("MintA", NOON);
  const stored = area.data[KEYS.stats];
  assert.equal(Object.keys(stored.days).length, 1);
  assert.equal(stored.older.opens, 1);
  assert.equal((await s.read("all", NOON)).poolOpens, 1);
  await s.recordPoolOpen(NOON + STATS_CONFIG.scanDedupeMs);
  assert.deepEqual(Object.keys(area.data[KEYS.stats].recent), [], "expired dedupe entries are dropped");
});

test("parallel writes are all counted", async () => {
  const s = createStatsStore(memoryArea());
  await Promise.all(Array.from({ length: 50 }, () => s.recordPoolOpen(NOON)));
  assert.equal((await s.read("7d", NOON)).poolOpens, 50);
});

test("corrupt or unreadable storage reads as zero and is overwritten cleanly", async () => {
  for (const bad of ["x", [], { days: { "2026-12-07": { scans: -5, opens: "7" }, nope: 1 }, older: null, recent: [] }]) {
    const area = memoryArea({ [KEYS.stats]: bad });
    const s = createStatsStore(area);
    assert.deepEqual(await s.read("all", NOON), { period: "all", scans: 0, poolOpens: 0, timeSavedSec: 0 });
    await s.recordPoolOpen(NOON);
    assert.equal((await s.read("all", NOON)).poolOpens, 1);
  }
  const broken = createStatsStore({ get: async () => { throw new Error("gone"); }, set: async () => {} });
  assert.equal((await broken.read("7d", NOON)).scans, 0);
});

test("isMeteoraPoolUrl accepts pool pages only", () => {
  const addr = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
  assert.equal(isMeteoraPoolUrl(`https://app.meteora.ag/dlmm/${addr}?referral_code=X`), true);
  assert.equal(isMeteoraPoolUrl(`https://app.meteora.ag/dammv2/${addr}`), true);
  for (const bad of [
    "https://app.meteora.ag/create/dlmm/standard",
    `http://app.meteora.ag/dlmm/${addr}`,
    `https://app.meteora.ag.evil.com/dlmm/${addr}`,
    `https://app.meteora.ag/dlmm/not-an-address`,
    null,
  ]) assert.equal(isMeteoraPoolUrl(bad), false, String(bad));
});

test("popup time format: seconds, minutes, then hours and minutes", async () => {
  const { formatDuration } = await import("../src/popup/stats-view.js");
  assert.equal(formatDuration(0), "0 s");
  assert.equal(formatDuration(NaN), "0 s");
  assert.equal(formatDuration(59), "59 s");
  assert.equal(formatDuration(60), "1 min");
  assert.equal(formatDuration(3599), "59 min");
  assert.equal(formatDuration(3660), "1 h 1 min");
  assert.equal(formatDuration(7200), "2 h 0 min");
  assert.equal(formatDuration(38_814_000), "10,781 h 40 min");
});
