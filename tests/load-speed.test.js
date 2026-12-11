// Discovery and token-logo speed: the shared Discovery loader, the logo memory kept in storage.local,
// and the checks on everything read back from storage (src/bg/discovery.js, src/bg/logos.js,
// src/shared/logos.js, src/popup/discovery-view.js savedDiscovery).
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

// A storage.local stand-in, installed before the modules load (src/shared/protocol.js reads `chrome` once)
const stored = {};
globalThis.chrome = {
  runtime: { id: "test", getURL: (p) => `chrome-extension://test/${p}`, sendMessage: async () => undefined },
  storage: {
    local: {
      get: async (k) => (typeof k === "string" ? (k in stored ? { [k]: stored[k] } : {}) : {}),
      set: async (v) => { Object.assign(stored, structuredClone(v)); },
      remove: async () => {},
    },
    session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    onChanged: { addListener() {}, removeListener() {} },
  },
};
const { createDiscoveryLoader } = await import("../src/bg/discovery.js");
const { tokenLogos, resetTokenLogos } = await import("../src/bg/logos.js");
const { jupiterLogoUrl, shownLogoUrl, savedLogos } = await import("../src/shared/logos.js");
const { savedDiscovery } = await import("../src/popup/discovery-view.js");

const LOGOS_KEY = "metagent_token_logos";
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const icon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pool = (n, extra = {}) => ({
  address: `Pool${n}`.padEnd(32, "1"), type: "DLMM", baseSymbol: `T${n}`, quoteSymbol: "SOL", baseMint: `M${n}`, quoteMint: SOL,
  baseLogo: null, quoteLogo: "https://coin-images.coingecko.com/coins/images/4128/small/solana.png",
  volume24h: 1000, tvl: null, volTvl: null, priceChange24h: null, createdAt: null,
  meteoraUrl: `https://app.meteora.ag/dlmm/Pool${n}`, fdvUsd: null, tvlSource: null, risk: null, riskReasons: [], ...extra,
});

let proxyCalls;
beforeEach(() => {
  for (const k of Object.keys(stored)) delete stored[k];
  resetTokenLogos();
  proxyCalls = [];
  globalThis.fetch = async (url) => {
    const mints = new URL(String(url)).searchParams.get("mints").split(",");
    proxyCalls.push(mints);
    return Response.json({ logos: Object.fromEntries(mints.map((m) => [m, m === USDC ? null : icon(m)])) });
  };
});

// ── Discovery loader ──

function loaderWith({ poolDelay = 0, logoDelay = 0, top = async () => [pool(1)], now } = {}) {
  const counts = { top: 0, details: 0, logos: 0 };
  const load = createDiscoveryLoader({
    topPools: async () => { counts.top++; return top(); },
    fetchPool: async () => { counts.details++; await sleep(poolDelay); return { tvl: 5000 }; },
    fillLogos: async (pools) => { counts.logos++; await sleep(logoDelay); return pools.map((p) => ({ ...p, baseLogo: icon(p.baseMint) })); },
    ...(now ? { now } : {}),
  });
  return { load, counts };
}

test("Discovery loader: messages at the same time share one load", async () => {
  const { load, counts } = loaderWith({ poolDelay: 20 });
  const [a, b] = await Promise.all([load(), load()]);
  assert.equal(a, b);
  assert.deepEqual(counts, { top: 1, details: 1, logos: 1 });
  assert.equal(a.success, true);
  assert.equal(a.pools[0].baseLogo, icon("M1")); // Jupiter filled the side CoinGecko had no logo for
  assert.equal(a.pools[0].tvl, 5000);
});

test("Discovery loader: a success is reused for 15 s, then loaded again", async () => {
  let t = 1_000_000;
  const { load, counts } = loaderWith({ now: () => t });
  await load();
  t += 14_000;
  await load();
  assert.equal(counts.top, 1);
  t += 2_000;
  await load();
  assert.equal(counts.top, 2);
});

test("Discovery loader: a failure answers success false and is not reused", async () => {
  let fail = true;
  const { load, counts } = loaderWith({ top: async () => { if (fail) throw new Error("down"); return [pool(1)]; } });
  assert.equal((await load()).success, false);
  fail = false;
  assert.equal((await load()).success, true);
  assert.equal(counts.top, 2);
});

test("Discovery loader: Meteora details and Jupiter logos are asked at the same time", async () => {
  const { load } = loaderWith({ poolDelay: 150, logoDelay: 150 });
  const t0 = Date.now();
  await load();
  assert.ok(Date.now() - t0 < 280, `took ${Date.now() - t0} ms: details and logos ran one after the other`);
});

test("Discovery loader: a CoinGecko logo is never replaced; a failing logo fill keeps the list", async () => {
  const cg = "https://coin-images.coingecko.com/coins/images/1/small/a.png";
  const load = createDiscoveryLoader({
    topPools: async () => [pool(1, { baseLogo: cg })],
    fetchPool: async () => ({ tvl: 5000 }),
    fillLogos: async () => { throw new Error("jupiter down"); },
  });
  const r = await load();
  assert.equal(r.success, true);
  assert.equal(r.pools[0].baseLogo, cg);
});

// ── Logo memory in storage.local ──

test("tokenLogos saves its answers, and a fresh memory (restarted worker) answers from them without the proxy", async () => {
  await tokenLogos([SOL, USDC]);
  assert.equal(proxyCalls.length, 1);
  await sleep(300); // the batched write
  assert.equal(stored[LOGOS_KEY][SOL].logo, icon(SOL));
  assert.equal(stored[LOGOS_KEY][USDC].logo, null);
  assert.ok(stored[LOGOS_KEY][SOL].expires - Date.now() > 23 * 3600e3);
  assert.ok(stored[LOGOS_KEY][USDC].expires - Date.now() <= 3600e3);
  resetTokenLogos(); // as after a service worker restart: memory gone, storage kept
  assert.deepEqual(await tokenLogos([SOL, USDC]), { [SOL]: icon(SOL), [USDC]: null });
  assert.equal(proxyCalls.length, 1);
});

test("tokenLogos asks again for expired saved entries and ignores saved URLs from other hosts", async () => {
  stored[LOGOS_KEY] = {
    [SOL]: { logo: icon(SOL), expires: Date.now() - 1 },
    [USDC]: { logo: "https://evil.example/x.png", expires: Date.now() + 3600e3 },
  };
  const out = await tokenLogos([SOL, USDC]);
  assert.deepEqual(proxyCalls, [[SOL]]); // USDC: saved as "none" (bad URL) and still valid, not asked
  assert.equal(out[SOL], icon(SOL));
  assert.equal(out[USDC], null);
});

test("tokenLogos: a failed proxy request is neither remembered nor saved", async () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.deepEqual(await tokenLogos([SOL]), { [SOL]: null });
  await sleep(300);
  assert.equal(stored[LOGOS_KEY], undefined);
});

test("savedLogos keeps only valid, unexpired entries; bad URLs count as none", () => {
  const now = 1000;
  const m = savedLogos({ a: { logo: icon("a"), expires: 2000 }, b: { logo: "http://static.datapi.jup.ag/x", expires: 2000 }, c: { logo: icon("c"), expires: 999 }, d: null, e: "x" }, now);
  assert.deepEqual([...m.keys()], ["a", "b"]);
  assert.equal(m.get("b").logo, null);
  for (const junk of [null, "x", [], 5]) assert.equal(savedLogos(junk, now).size, 0);
});

test("shownLogoUrl allows only CoinGecko and Jupiter image hosts over https", () => {
  assert.equal(shownLogoUrl("https://coin-images.coingecko.com/a.png"), "https://coin-images.coingecko.com/a.png");
  assert.equal(shownLogoUrl("https://assets.geckoterminal.com/a.png"), "https://assets.geckoterminal.com/a.png");
  assert.equal(shownLogoUrl(icon("a")), icon("a"));
  for (const bad of ["http://coin-images.coingecko.com/a.png", "https://evil.example/a.png", "javascript:alert(1)", null, 5]) assert.equal(shownLogoUrl(bad), null);
  assert.equal(jupiterLogoUrl("https://coin-images.coingecko.com/a.png"), null);
});

// ── The saved Discovery list, read back in the popup ──

test("savedDiscovery: a fresh saved list is drawn; older than 24 h or from the future, not", () => {
  const now = Date.now();
  assert.equal(savedDiscovery({ at: now - 60_000, pools: [pool(1)], hiddenEmpty: 2 }, now).pools.length, 1);
  assert.equal(savedDiscovery({ at: now - 60_000, pools: [pool(1)], hiddenEmpty: 2 }, now).hiddenEmpty, 2);
  assert.equal(savedDiscovery({ at: now - 25 * 3600e3, pools: [pool(1)] }, now), null);
  assert.equal(savedDiscovery({ at: now + 3600e3, pools: [pool(1)] }, now), null);
  for (const junk of [null, "x", [], { at: now }, { at: "x", pools: [] }, { at: now, pools: {} }]) assert.equal(savedDiscovery(junk, now), null);
});

test("savedDiscovery drops pools with unsafe links or bad shapes, checks logos, keeps at most 20", () => {
  const now = Date.now();
  const pools = [
    pool(1, { meteoraUrl: "javascript:alert(1)" }),
    pool(2, { meteoraUrl: "https://evil.example/dlmm/x" }),
    pool(3, { type: "DAMM v1" }),
    null, "x", { address: 5 },
    pool(4, { baseLogo: "https://evil.example/a.png", volume24h: "lots", risk: "boom", riskReasons: ["Few holders", 7] }),
    ...Array.from({ length: 25 }, (_, i) => pool(10 + i)),
  ];
  const out = savedDiscovery({ at: now, pools }, now).pools;
  assert.equal(out.length, 20);
  assert.equal(out[0].address, pool(4).address);
  assert.equal(out[0].baseLogo, null);
  assert.equal(out[0].quoteLogo, pool(4).quoteLogo);
  assert.equal(out[0].volume24h, 0);
  assert.equal(out[0].risk, null);
  assert.deepEqual(out[0].riskReasons, ["Few holders"]);
});

test("saved Portfolio snapshots keep valid token mints (for their logos) and drop anything else in those fields", async () => {
  const { sanitizeSnapshots } = await import("../src/popup/portfolio-store.js");
  const W = "6WSMC4SkHfYEM3HVaDUuuwyg8t9YUusDupWHP96mvgt2";
  const pos = (mintX, mintY) => ({ address: W, pool: "p", type: "DLMM", name: "A / SOL", status: "open", mintX, mintY });
  const snap = sanitizeSnapshots({ [W]: { at: Date.now(), positions: [pos(SOL, USDC), pos("<img onerror=x>", 5)] } }, [{ address: W, name: "W" }]);
  const [good, bad] = snap.get(W).positions;
  assert.equal(good.mintX, SOL);
  assert.equal(good.mintY, USDC);
  assert.equal("mintX" in bad, false);
  assert.equal("mintY" in bad, false);
});
