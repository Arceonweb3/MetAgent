import test from "node:test";
import assert from "node:assert/strict";
import { parseNewPools, createFeedTracker, FULL_SCAN_EVERY_MS } from "../src/bg/newpools.js";

const A = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const B = "So11111111111111111111111111111111111111112";
const pool = (address, base, quote = B) => ({ address, mints: [base, quote] });
const feed = (...pools) => ({ pools });
const MIN = 60_000;

test("parseNewPools reads pool addresses and both token mints from the megafilter answer", () => {
  const parsed = parseNewPools({
    data: [
      { attributes: { address: "P1" }, relationships: { base_token: { data: { id: `solana_${A}` } }, quote_token: { data: { id: `solana_${B}` } } } },
      { attributes: {} },
    ],
  });
  assert.deepEqual(parsed, { pools: [{ address: "P1", mints: [A, B] }] });
  assert.equal(parseNewPools({ error: "x" }), null);
  assert.equal(parseNewPools(null), null);
});

test("first check scans every watched token; the next one skips tokens the feed vouches for", () => {
  const t = createFeedTracker();
  const now = 1_000 * MIN;
  assert.deepEqual(t.plan(feed(pool("P1", "X")), [A], now).scan, [A]);
  t.scanned(A, now);
  const next = t.plan(feed(pool("P2", "Y"), pool("P1", "X")), [A], now + MIN);
  assert.deepEqual(next.scan, []);
  assert.equal(next.skipped, 1);
});

test("a watched token that shows up in the feed is scanned at once", () => {
  const t = createFeedTracker();
  const now = 1_000 * MIN;
  t.plan(feed(pool("P1", "X")), [A], now);
  t.scanned(A, now);
  const next = t.plan(feed(pool("P2", B, A.toLowerCase()), pool("P1", "X")), [A], now + MIN);
  assert.deepEqual(next.scan, [A]);
  assert.equal(next.feedHits, 1);
});

test("a failed feed, or a page that no longer overlaps the last one, scans everything again", () => {
  const t = createFeedTracker();
  const now = 1_000 * MIN;
  t.plan(feed(pool("P1", "X")), [A], now);
  t.scanned(A, now);
  assert.deepEqual(t.plan(null, [A], now + MIN).scan, [A], "feed failed");

  const u = createFeedTracker();
  u.plan(feed(pool("P1", "X")), [A], now);
  u.scanned(A, now);
  assert.deepEqual(u.plan(feed(pool("P9", "Z")), [A], now + MIN).scan, [A], "gap between pages");
});

test("every watched token still gets a full scan every 10 minutes (fallback)", () => {
  const t = createFeedTracker();
  const now = 1_000 * MIN;
  t.plan(feed(pool("P1", "X")), [A], now);
  t.scanned(A, now);
  assert.deepEqual(t.plan(feed(pool("P1", "X")), [A], now + FULL_SCAN_EVERY_MS - 10_000).scan, []);
  assert.deepEqual(t.plan(feed(pool("P1", "X")), [A], now + FULL_SCAN_EVERY_MS).scan, [A]);
});

test("a token that was never scanned successfully is scanned every time", () => {
  const t = createFeedTracker();
  const now = 1_000 * MIN;
  t.plan(feed(pool("P1", "X")), [A], now);
  assert.deepEqual(t.plan(feed(pool("P1", "X")), [A], now + MIN).scan, [A]);
});
