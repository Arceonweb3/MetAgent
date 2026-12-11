#!/usr/bin/env node
// Measures how often CoinGecko and Jupiter have no usable picture for a Solana token.
//
// Samples tokens from Meteora DLMM pools (busiest by 24h volume, and newest), then for every token:
//   - CoinGecko: `image_url` from our proxy's /v1/tokens?mints= route (the same data the extension sees)
//   - Jupiter:   `icon` from the Tokens API v2 search (the source our new proxy route uses)
// and downloads each picture URL once to check it really is an image (HTTP 200 + image/* type).
//
// Usage: node scripts/measure-token-logos.mjs [--pools 200] [--json out.json]
// Sends no user data: only public token addresses and a random install id made for this run.

import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const PROXY = "https://metagent-proxy.metagent.workers.dev";
const JUPITER = "https://lite-api.jup.ag/tokens/v2/search?query=";
const METEORA = "https://dlmm.datapi.meteora.ag/pools";
const PLACEHOLDER = /\/missing(_[a-z0-9]+)?\.png$/i;

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const POOLS = Math.min(1000, Number(opt("--pools", "200")) || 200);
const JSON_OUT = opt("--json", null);
const install = randomUUID();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers = {}) {
  for (let tries = 0; tries < 3; tries++) {
    const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (res?.ok) return res.json();
    await sleep(1000 * (tries + 1));
  }
  throw new Error(`failed: ${url.split("?")[0]}`);
}

// ── 1. Token sample from Meteora ──
async function sampleTokens() {
  const groups = { busiest: new Set(), newest: new Set() };
  const sorts = { busiest: "volume_24h:desc", newest: "pool_created_at:desc" };
  for (const [group, sort] of Object.entries(sorts)) {
    for (let page = 1; groups[group].size < POOLS * 2 && page <= Math.ceil(POOLS / 100); page++) {
      const size = Math.min(100, POOLS);
      const res = await getJson(`${METEORA}?page=${page}&page_size=${size}&sort_by=${sort}`);
      for (const p of res.data || []) for (const t of [p.token_x, p.token_y]) if (t?.address) groups[group].add(t.address);
    }
  }
  return groups;
}

// ── 2. CoinGecko (through our proxy, 50 per call) ──
async function coingeckoImages(mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 50) {
    const chunk = mints.slice(i, i + 50);
    let res = null;
    try {
      res = await getJson(`${PROXY}/v1/tokens?mints=${chunk.join(",")}`, { "x-metagent-install": install });
    } catch { /* counted as "no answer" below */ }
    for (const t of res?.data || []) out.set(t.attributes?.address, t.attributes?.image_url ?? null);
    for (const m of chunk) if (!out.has(m)) out.set(m, res ? undefined : "ERROR");
    await sleep(300);
  }
  return out;
}

// ── 3. Jupiter (100 per call) ──
async function jupiterIcons(mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    let res = null;
    try {
      res = await getJson(JUPITER + chunk.join(","));
    } catch { /* counted below */ }
    for (const t of res || []) if (chunk.includes(t.id)) out.set(t.id, t.icon ?? null);
    for (const m of chunk) if (!out.has(m)) out.set(m, res ? undefined : "ERROR");
    await sleep(300);
  }
  return out;
}

// ── 4. Does the URL really give an image? ──
async function loads(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "follow" });
    const type = res.headers.get("content-type") || "";
    await res.arrayBuffer().catch(() => null);
    return res.ok && type.startsWith("image/");
  } catch {
    return false;
  }
}

async function checkAll(urls) {
  const result = new Map();
  const list = [...urls];
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < list.length) {
      const u = list[next++];
      result.set(u, await loads(u));
    }
  }));
  return result;
}

const host = (u) => {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "(not a URL)";
  }
};

// A picture source's verdict for one token
function verdict(raw, works) {
  if (raw === "ERROR") return "request failed";
  if (raw === undefined) return "token unknown";
  if (raw == null || String(raw).trim() === "") return "no picture";
  if (PLACEHOLDER.test(raw)) return "placeholder";
  if (!/^https:/i.test(raw.trim())) return "not https";
  return works.get(raw.trim()) ? "ok" : "broken URL";
}

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "—");

(async () => {
  console.log(`Sampling ${POOLS} busiest + ${POOLS} newest Meteora DLMM pools…`);
  const groups = await sampleTokens();
  const all = [...new Set([...groups.busiest, ...groups.newest])];
  console.log(`${all.length} distinct tokens (busiest ${groups.busiest.size}, newest ${groups.newest.size})`);

  const [cg, jup] = await Promise.all([coingeckoImages(all), jupiterIcons(all)]);
  const urls = new Set();
  for (const m of [cg, jup]) for (const v of m.values()) if (typeof v === "string" && /^https:/i.test(v.trim()) && !PLACEHOLDER.test(v)) urls.add(v.trim());
  console.log(`Checking ${urls.size} picture URLs…`);
  const works = await checkAll(urls);

  const rows = all.map((mint) => ({
    mint,
    group: groups.busiest.has(mint) ? (groups.newest.has(mint) ? "both" : "busiest") : "newest",
    coingecko: verdict(cg.get(mint), works),
    jupiter: verdict(jup.get(mint), works),
    coingeckoUrl: cg.get(mint) ?? null,
    jupiterUrl: jup.get(mint) ?? null,
  }));

  const report = (label, list) => {
    const n = list.length;
    const cgOk = list.filter((r) => r.coingecko === "ok").length;
    const jupOk = list.filter((r) => r.jupiter === "ok").length;
    const either = list.filter((r) => r.coingecko === "ok" || r.jupiter === "ok").length;
    const jupSaves = list.filter((r) => r.coingecko !== "ok" && r.jupiter === "ok").length;
    console.log(`\n── ${label}: ${n} tokens ──`);
    console.log(`CoinGecko fails:            ${n - cgOk} (${pct(n - cgOk, n)})`);
    console.log(`Jupiter fails:              ${n - jupOk} (${pct(n - jupOk, n)})`);
    console.log(`Both fail (monogram shown): ${n - either} (${pct(n - either, n)})`);
    console.log(`CoinGecko fails, Jupiter has it: ${jupSaves} (${pct(jupSaves, n)})`);
    for (const src of ["coingecko", "jupiter"]) {
      const reasons = {};
      for (const r of list) if (r[src] !== "ok") reasons[r[src]] = (reasons[r[src]] || 0) + 1;
      console.log(`  ${src} reasons: ${JSON.stringify(reasons)}`);
    }
  };
  report("All", rows);
  report("Busiest pools", rows.filter((r) => r.group !== "newest"));
  report("Newest pools", rows.filter((r) => r.group !== "busiest"));

  const hosts = {};
  for (const r of rows) if (r.jupiter === "ok" || r.jupiter === "broken URL") {
    const h = host(r.jupiterUrl);
    hosts[h] = hosts[h] || { ok: 0, broken: 0 };
    hosts[h][r.jupiter === "ok" ? "ok" : "broken"]++;
  }
  console.log("\nJupiter icon hosts:", JSON.stringify(hosts, null, 1));

  if (JSON_OUT) {
    writeFileSync(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), rows }, null, 1));
    console.log(`\nDetails written to ${JSON_OUT}`);
  }
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
