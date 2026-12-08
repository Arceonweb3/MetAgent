// Hidden benchmark P1 (remove the LP Planner): source, dist, README and background messages.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon/MetAgent");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(HERE, "dist");
const { loadBackground } = await import(pathToFileURL(path.join(REPO, "tests/load.js")).href);
const exists = (p) => fs.existsSync(path.join(REPO, p));
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

test("planner source files are gone", () => {
  for (const p of ["styles/planner.css", "src/planner", "src/bg/lpplanner.js", "src/shared/lpmath.js"]) assert.equal(exists(p), false, `${p} still exists`);
});

test("nothing in src/ imports the planner modules or references planner.css", () => {
  const bad = [];
  for (const f of walk(path.join(REPO, "src"))) {
    if (!/\.(js|mjs|json|html|css)$/.test(f)) continue;
    const t = fs.readFileSync(f, "utf8");
    if (/from\s+["'][^"']*(planner\/|lpplanner|lpmath)[^"']*["']|import\s*\(\s*["'][^"']*(planner\/|lpplanner|lpmath)|import\s+["'][^"']*(planner\/|lpplanner|lpmath)/.test(t)) bad.push(`${path.relative(REPO, f)}: imports planner module`);
    if (t.includes("planner.css")) bad.push(`${path.relative(REPO, f)}: references planner.css`);
  }
  assert.deepEqual(bad, []);
});

test("manifest and shadow-root style list have no planner.css", async () => {
  const manifest = fs.readFileSync(path.join(REPO, "src/manifest.json"), "utf8");
  assert.ok(!manifest.includes("planner.css"), "manifest lists planner.css");
  const { UI_STYLES } = await import(pathToFileURL(path.join(REPO, "src/ui/style-list.js")).href + `?t=${Date.now()}`);
  assert.ok(!JSON.stringify(UI_STYLES).includes("planner"), "style list includes a planner stylesheet");
});

test("built dist/ ships no planner file or code", () => {
  assert.ok(fs.existsSync(DIST), "run build.mjs first");
  const files = walk(DIST);
  assert.deepEqual(files.filter((f) => /planner/i.test(path.relative(DIST, f))), [], "planner files in dist");
  const hits = [];
  for (const f of files) {
    if (!/\.(js|json|html|css)$/.test(f)) continue;
    const t = fs.readFileSync(f, "utf8");
    for (const needle of ["planner.css", "metagent-planner-overlay", "data-plan-pool", "METAGENT_FETCH_LP_PLAN", "/ohlcv/"]) {
      if (t.includes(needle)) hits.push(`${path.relative(DIST, f)}: ${needle}`);
    }
    // the proxy's trades route: /v1/pool/<address>/trades
    if (/\/v1\/pool\/[^\n]{0,80}?\/trades/.test(t)) hits.push(`${path.relative(DIST, f)}: proxy /v1/pool/<address>/trades`);
  }
  assert.deepEqual(hits, []);
});

test("MSG.FETCH_LP_PLAN is gone from src/shared/protocol.js", () => {
  const M = loadBackground({});
  assert.ok(!("FETCH_LP_PLAN" in M.MSG), "MSG.FETCH_LP_PLAN still defined");
  assert.ok(!Object.values(M.MSG).includes("METAGENT_FETCH_LP_PLAN"), "message name still in MSG");
  assert.ok(!fs.readFileSync(path.join(REPO, "src/shared/protocol.js"), "utf8").includes("FETCH_LP_PLAN"));
});

test("METAGENT_FETCH_LP_PLAN to the background is handled like an unknown message, no network", async () => {
  const calls = [];
  const fetch = async (url) => { calls.push(String(url?.url ?? url)); return new Response("{}", { status: 404 }); };
  let onMessage = null;
  const event = { addListener() {} };
  const store = { async get() { return {}; }, async set() {}, async remove() {} };
  const api = {
    storage: { local: store, sync: store, session: store, onChanged: event },
    tabs: { query: async () => [], sendMessage: async () => ({}) },
    runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } }, onInstalled: event, id: "bench", getURL: (p) => `chrome-extension://bench/${p}` },
    action: { onClicked: event },
    alarms: { get: async () => ({}), create() {}, onAlarm: event },
    declarativeNetRequest: { updateSessionRules: async () => {}, getSessionRules: async () => [] },
  };
  loadBackground({ fetch, extApi: api, router: true });
  await new Promise((r) => setTimeout(r, 300));
  const before = calls.length;
  const run = (msg) => {
    const replies = [];
    const ret = onMessage(msg, { id: "bench", url: "chrome-extension://bench/popup.html" }, (r) => replies.push(r));
    return { ret, replies };
  };
  const pool = "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf";
  const plan = run({ type: "METAGENT_FETCH_LP_PLAN", kind: "dlmm", pool });
  const unknown = run({ type: "METAGENT_BENCH_UNKNOWN_TYPE", kind: "dlmm", pool });
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual({ ret: plan.ret, replies: plan.replies }, { ret: unknown.ret, replies: unknown.replies }, "same handling as an unknown type");
  assert.deepEqual(calls.slice(before), [], "no network request");
});

test("README no longer describes the LP Planner; 'Built from 1 Dec 2026' covers only faster pool alerts", () => {
  const md = fs.readFileSync(path.join(REPO, "README.md"), "utf8");
  assert.ok(!/^#{1,6} .*Planner/im.test(md), "a README heading mentions the Planner");
  assert.ok(!/lp-planner\.(png|jpe?g|gif|webp)/i.test(md), "planner screenshot still referenced");
  assert.ok(!/Send to Quick Fill/i.test(md), "'Send to Quick Fill' planner text still present");
  const m = md.match(/^## [^\n]*Built from 1 Dec 2026[^\n]*\n([\s\S]*?)(?=^## )/m);
  assert.ok(m, "the 'Built from 1 Dec 2026' section exists");
  const section = m[1];
  assert.ok(!/planner/i.test(section), "the section still mentions the planner");
  assert.ok(/alert/i.test(section) && /feed|new\b[^.\n]*pools?/i.test(section) && /CoinGecko/i.test(section), "the section describes faster pool alerts from CoinGecko's new-pools feed");
});
