import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, fakeStorage, CORE, wait, plain } from "./load.js";
import { parseNewPools, createFeedTracker, FULL_SCAN_EVERY_MS } from "../src/bg/newpools.js";

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const DLMM_POOL = "DLmmPooL11111111111111111111111111111111111";
const DAMM_POOL = "DammPooL11111111111111111111111111111111111";

const M = loadMetAgent(CORE);
const bg = loadBackground().bg;

const pair = (pairAddress, labels, meteora = {}) => ({
  chainId: "solana", dexId: "meteora", pairAddress, labels,
  baseToken: { address: MINT, symbol: "TKN" }, quoteToken: { address: SOL, symbol: "SOL" },
  _meteoraData: meteora,
});
const dlmm = (m) => pair(DLMM_POOL, ["DLMM"], m);
const damm = (m) => pair(DAMM_POOL, ["DYN2"], m);

// ── Pool Alert Matching & Telegram Formatting ──

test("findAlertPool matches target types, skips untrusted/blacklisted/DAMM v1, picks max TVL", () => {
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [damm()]), null);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [damm(), dlmm()]).address, DLMM_POOL);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "damm" }, [dlmm()]), null);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "damm" }, [dlmm(), damm()]).url, `https://app.meteora.ag/dammv2/${DAMM_POOL}`);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "all" }, [damm()]).type, "DAMM v2");
  assert.equal(bg.findAlertPool({ mint: MINT }, [dlmm()]).type, "DLMM");
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "damm_v2" }, [damm()]).type, "DAMM v2");

  const pro = { ...dlmm(), labels: ["DLMM Pro"], _meteoraData: { ...dlmm()._meteoraData, verifiedType: "DLMM Pro", isDlmm: false, isDlmmPro: true } };
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmmPro" }, [damm(), dlmm()]), null);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmmPro" }, [damm(), pro]).url, `https://app.meteora.ag/dlmm-pro/${DLMM_POOL}`);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [pro]), null);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "all" }, [pro]).type, "DLMM Pro");

  const notif = { mint: MINT, poolType: "all" };
  for (const skip of [pair(DAMM_POOL, ["DYN"]), dlmm({ isRejected: true }), pair(DLMM_POOL, []), { ...dlmm(), chainId: "ethereum" }]) {
    assert.equal(bg.findAlertPool(notif, [skip]), null);
  }
  const untrusted = { ...dlmm(), quoteToken: { address: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", symbol: "USDC" } };
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [untrusted]), null);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [untrusted, dlmm()]).address, DLMM_POOL);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [{ ...dlmm(), baseToken: { address: SOL, symbol: "SOL" }, quoteToken: { address: MINT, symbol: "TKN" } }]).address, DLMM_POOL);

  const blacklisted = { ...pair("B1ack1istedPooL1111111111111111111111111111", ["DLMM"], { isBlacklisted: true, tvl: 50_000 }), liquidity: { usd: 50_000 } };
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [blacklisted]), null);
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [blacklisted, { ...dlmm({ isBlacklisted: false, tvl: 1_000 }), liquidity: { usd: 1_000 } }]).address, DLMM_POOL);

  const dust = { ...pair("DustPooL11111111111111111111111111111111111", ["DLMM"], { tvl: 2 }), liquidity: { usd: 2 } };
  const deep = { ...pair(DLMM_POOL, ["DLMM"], { tvl: 85_000 }), liquidity: { usd: 85_000 } };
  assert.equal(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [dust, deep]).address, DLMM_POOL);
});

test("getMissingPoolTypes, formatAlertPoolParams, and Telegram HTML/rug formatting work", () => {
  assert.deepEqual([...M.getMissingPoolTypes([])], ["dlmm", "damm"]);
  assert.deepEqual([...M.getMissingPoolTypes([{ type: "DAMM v2" }])], ["dlmm"]);
  assert.deepEqual([...M.getMissingPoolTypes([{ type: "DLMM" }])], ["damm"]);
  assert.deepEqual([...M.getMissingPoolTypes([{ type: "DLMM" }, { type: "DAMM v2" }])], []);
  assert.deepEqual(["all", "dlmm", "dlmmPro", "damm", "damm_v2", "nonsense", null].map(M.normalizeAlertTarget), ["all", "dlmm", "dlmmPro", "damm", "damm", "all", "all"]);
  // /create/dlmm-pro/standard is a 404 on Meteora
  assert.deepEqual(["DLMM", "DLMM Pro", "DAMM v2"].map((t) => M.meteoraCreatePoolUrl(t, "Mint1")), ["/dlmm/standard", "", "/dammv2/standard"].map((p) => `https://app.meteora.ag/create${p}?metagent_mint=Mint1`));

  assert.equal(bg.formatAlertPoolParams(bg.findAlertPool({ mint: MINT, poolType: "dlmm" }, [dlmm({ binStep: 80, baseFeePct: 1.0 })])), "Bin Step: 80 · Base Fee: 1%");
  const foundDamm = bg.findAlertPool({ mint: MINT, poolType: "damm" }, [damm({ baseFeePct: 0.25, binStep: 7 })]);
  assert.equal(foundDamm.binStep, null);
  assert.equal(bg.formatAlertPoolParams(foundDamm), "Base Fee: 0.25%");
  assert.equal(bg.formatAlertPoolParams({ type: "DLMM", binStep: null, baseFeePct: null }), "");

  const pool = bg.findAlertPool({ mint: MINT }, [dlmm({ binStep: 80, baseFeePct: 1, tokenXSymbol: "T_K*N\\<[&>", tokenYSymbol: "SOL" })]);
  const msg = bg.buildPoolAlertMessage({ mint: MINT, symbol: "t_k\\<a&b>" }, pool, {});
  assert.equal(msg.text.split("\n")[0], "🚨 $T_K\\&lt;A&amp;B&gt; · new DLMM pool · T_K*N\\&lt;[&amp;&gt; / SOL");
  assert.equal(msg.text.split("\n")[1], "⚙️ Bin Step: 80 · Base Fee: 1%");
  assert.equal(msg.text.split("\n").at(-1), `<code>${MINT}</code>`);
  assert.equal(msg.plainText.split("\n")[0], "🚨 $T_K\\<A&B> · new DLMM pool · T_K*N\\<[&> / SOL");
  assert.equal(msg.replyMarkup.inline_keyboard[0][0].url, `https://app.meteora.ag/dlmm/${DLMM_POOL}?referral_code=9AY32DUVFD`);

  const rugLine = (rugInput) => bg.buildPoolAlertMessage({ mint: MINT }, pool, rugInput).text.split("\n").find((l) => /Rug Check|HIGH RISK|Caution/.test(l));
  assert.equal(rugLine({}), "❔ Rug Check: not run (on-chain data unavailable)");
  assert.equal(rugLine({ mintMeta: { exists: false, rpcFailed: true } }), "❔ Rug Check: not run (on-chain data unavailable)");
  assert.equal(rugLine({ mintMeta: { exists: true, freezeAuthority: null, mintAuthority: null, transferFeePct: 0, isToken2022: false }, holders: 5000, fdvUsd: 1e6, createdAtMs: Date.now() - 48 * 3600e3 }), "🛡️ Rug Check: Safe");
});

// ── Discord DMs & Gateway ──

const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const BOT_ID = "MTIzNDU2Nzg5MDEyMzQ1Njc4";
const DC_USER = "123456789012345678";
const DC_CH = "111111111111111111";

function dcSetup({ routes = {}, local = {}, closeCode = null } = {}) {
  const gwLog = { opened: 0, sent: [] };
  class FakeWS {
    constructor(url) {
      gwLog.opened++; gwLog.url = url;
      setTimeout(() => this.onmessage?.({ data: JSON.stringify({ op: 10, d: { heartbeat_interval: 41250 } }) }), 1);
    }
    send(text) {
      const msg = JSON.parse(text);
      gwLog.sent.push(msg);
      if (msg.op === 2) setTimeout(() => (closeCode ? this.onclose?.({ code: closeCode }) : this.onmessage?.({ data: JSON.stringify({ op: 0, t: "READY", d: {} }) })), 1);
    }
    close() {}
  }
  const calls = [];
  const fetch = async (url, init = {}) => {
    const p = new URL(url).pathname.replace(/^\/api\/v10/, "");
    calls.push({ url, path: p, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    const r = routes[p];
    const { status = 200, json = {} } = typeof r === "function" ? r() : r || { status: 404, json: { message: "404: Not Found", code: 0 } };
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => structuredClone(json) };
  };
  const data = structuredClone(local);
  const extApi = { storage: { local: {
    get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
    set: async (obj) => { Object.assign(data, structuredClone(obj)); },
  } } };
  const Mb = loadBackground({ fetch, extApi, globals: { WebSocket: FakeWS } });
  return { bg: Mb.bg, calls, data, gwLog };
}
const DC_OK = { "/users/@me/channels": { json: { id: DC_CH, type: 1 } }, [`/channels/${DC_CH}/messages`]: { json: { id: "222222222222222222" } } };

test("Discord markdown escaping, message payload, Gateway login, REST errors, and dedupe work", async () => {
  assert.equal(bg.escapeDiscordMarkdown("**a**_b_~~c~~`d`|e>#f-[x](y)<@1>"), "\\*\\*a\\*\\*\\_b\\_\\~\\~c\\~\\~\\`d\\`\\|e\\>\\#f\\-\\[x\\]\\(y\\)\\<\\@1\\>");
  assert.equal(bg.escapeDiscordMarkdown("@everyone"), "\\@everyone");
  assert.equal(bg.escapeDiscordMarkdown("a\\b"), "a\\\\b");
  assert.equal(bg.escapeDiscordMarkdown(null), "");

  const payload = bg.discordMessagePayload("x".repeat(2500), { label: "Trade on Meteora", url: "https://app.meteora.ag/dlmm/abc" });
  assert.equal(payload.content.length, 2000);
  assert.deepEqual(plain(payload.allowed_mentions), { parse: [] });
  assert.equal(payload.flags, 4);
  assert.equal("components" in bg.discordMessagePayload("x"), false);

  const dcAlert = bg.buildDiscordAlertMessage({ mint: MINT, symbol: "@everyone" }, { type: "DLMM", name: "T_K*N / SOL", binStep: 80, baseFeePct: 1, url: "https://app.meteora.ag/dlmm/POOL" }, {});
  assert.equal(dcAlert.content.split("\n")[0], "🚨 $\\@EVERYONE · new DLMM pool · T\\_K\\*N / SOL");
  assert.equal(dcAlert.content.split("\n").at(-1), `\`${MINT}\``);
  assert.deepEqual(plain(dcAlert.button), { label: "Trade on Meteora", url: "https://app.meteora.ag/dlmm/POOL" });

  // Gateway login once + concurrent DM dedupe + REST headers
  const d1 = dcSetup({ routes: DC_OK });
  const res = await Promise.all([d1.bg.sendDiscord(DC_TOKEN, DC_USER, "1"), d1.bg.sendDiscord(DC_TOKEN, DC_USER, "2"), d1.bg.sendDiscord(DC_TOKEN, DC_USER, "3")]);
  assert.ok(res.every((r) => r.ok));
  assert.equal(d1.gwLog.opened, 1);
  assert.equal(d1.gwLog.sent[0].d.intents, 0);
  assert.deepEqual(plain(d1.data.metagent_dc_identified), [BOT_ID]);
  assert.ok(d1.calls.every((c) => c.headers.Authorization === `Bot ${DC_TOKEN}` && !c.url.includes(DC_TOKEN)));

  assert.equal(dcSetup({ routes: DC_OK, local: { metagent_dc_identified: [BOT_ID] } }).gwLog.opened, 0);
  const dCached = dcSetup({ routes: DC_OK, local: { metagent_dc_identified: [BOT_ID] } });
  await dCached.bg.sendDiscord(DC_TOKEN, DC_USER, "hi");
  assert.equal(dCached.gwLog.opened, 0);

  const badGw = dcSetup({ routes: DC_OK, closeCode: 4004 });
  assert.deepEqual(plain(await badGw.bg.sendDiscord(DC_TOKEN, DC_USER, "hi")), { ok: false, error: "Invalid bot token", retryAfterMs: 0 });
  assert.equal(badGw.calls.length, 0);

  const errCall = (status, json) => dcSetup({ routes: { ...DC_OK, [`/channels/${DC_CH}/messages`]: { status, json } }, local: { metagent_dc_identified: [BOT_ID] } }).bg.sendDiscord(DC_TOKEN, DC_USER, "hi");
  assert.match((await errCall(403, { code: 50007 })).error, /share a server/);
  assert.equal((await errCall(401, { code: 0 })).error, "Invalid bot token");
  assert.deepEqual(plain(await errCall(429, { message: "Rate limited", retry_after: 1.5 })), { ok: false, error: "Rate limited", retryAfterMs: 1500 });
  assert.equal((await errCall(500, null)).error, "Discord answered HTTP 500");

  const badCh = dcSetup({ routes: { "/users/@me/channels": { json: { id: "../../webhooks/x" } } }, local: { metagent_dc_identified: [BOT_ID] } });
  assert.equal((await badCh.bg.sendDiscord(DC_TOKEN, DC_USER, "hi")).ok, false);
  assert.deepEqual(badCh.calls.map((c) => c.path), ["/users/@me/channels"]);
});

// ── New Pools Feed Tracker & Watchlist Storage ──

test("newpools feed tracker parses megafilter, skips vouched tokens, rescans hits/gaps/10m fallback", () => {
  const A = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", MIN = 60_000, now = 1_000 * MIN;
  assert.deepEqual(parseNewPools({ data: [{ attributes: { address: "P1" }, relationships: { base_token: { data: { id: `solana_${A}` } }, quote_token: { data: { id: `solana_${SOL}` } } } }, { attributes: {} }] }),
    { pools: [{ address: "P1", mints: [A, SOL] }] });
  assert.equal(parseNewPools({ error: "x" }), null);

  const pool = (addr, base, quote = SOL) => ({ address: addr, mints: [base, quote] });
  const t = createFeedTracker();
  assert.deepEqual(t.plan({ pools: [pool("P1", "X")] }, [A], now).scan, [A]);
  t.scanned(A, now);
  const skip = t.plan({ pools: [pool("P2", "Y"), pool("P1", "X")] }, [A], now + MIN);
  assert.deepEqual([skip.scan, skip.skipped], [[], 1]);
  assert.equal(t.plan({ pools: [pool("P3", SOL, A.toLowerCase()), pool("P2", "Y")] }, [A], now + 2 * MIN).feedHits, 1);
  assert.deepEqual(t.plan(null, [A], now + 3 * MIN).scan, [A]);

  const u = createFeedTracker();
  u.plan({ pools: [pool("P1", "X")] }, [A], now); u.scanned(A, now);
  assert.deepEqual(u.plan({ pools: [pool("P9", "Z")] }, [A], now + MIN).scan, [A]);
  u.plan({ pools: [pool("P9", "Z")] }, [A], now + 2 * MIN); u.scanned(A, now + 2 * MIN);
  assert.deepEqual(u.plan({ pools: [pool("P9", "Z")] }, [A], now + 2 * MIN + FULL_SCAN_EVERY_MS - 10_000).scan, []);
  assert.deepEqual(u.plan({ pools: [pool("P9", "Z")] }, [A], now + 2 * MIN + FULL_SCAN_EVERY_MS).scan, [A]);

  // Token scanned 20s before a feed gap is rescanned on the gap poll (and skipped again after rescanning)
  const g = createFeedTracker();
  g.plan({ pools: [pool("P1", "X")] }, [A], now);
  g.scanned(A, now + 40_000);
  assert.deepEqual(g.plan({ pools: [pool("P9", "Z")] }, [A], now + MIN).scan, [A]);
  g.scanned(A, now + MIN);
  assert.deepEqual(g.plan({ pools: [pool("P9", "Z")] }, [A], now + 2 * MIN).scan, []);
});

test("watchlist storage handles concurrent toggles, targets/sent resets, corrupt rows, and TG settings", async () => {
  const FILES = [...CORE, "src/notifications/storage.js"];
  const KEY = "metagent_pending_notifs";
  const fakeWatch = (initial = {}) => {
    const fake = fakeStorage(initial);
    let onMessage = null;
    const ev = { addListener() {} };
    loadBackground({ extApi: {
      storage: { local: fake.storage.local, sync: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}), set: async () => {}, remove: async () => {} }, onChanged: fake.storage.onChanged },
      runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } } },
      action: { onClicked: ev }, alarms: { get: async () => ({}), create() {}, onAlarm: ev }, tabs: { query: async () => [], sendMessage: async () => ({}) },
    }, router: true });
    fake.runtime = { id: "test", sendMessage: (msg) => new Promise((res) => {
      let done = false;
      const kept = onMessage(msg, { tab: { id: 1 } }, (r) => { if (!done) { done = true; res(r); } });
      if (kept !== true && !done) res(undefined);
    }) };
    return fake;
  };

  const wRace = fakeWatch({ [KEY]: [] });
  const M1 = loadMetAgent(FILES, { extApi: wRace });
  const mints = Array.from({ length: 20 }, (_, i) => `mint${i}`);
  await Promise.all(mints.map((mint) => M1.watchlist.toggle({ mint })));
  assert.deepEqual(wRace.data[KEY].map((n) => n.mint).sort(), [...mints].sort());
  assert.equal(M1.findWatchlistItem([{ mint: "AbC" }], "abc").mint, "AbC");

  const w2 = fakeWatch({ [KEY]: [] });
  const M2 = loadMetAgent(FILES, { extApi: w2 });
  assert.equal((await M2.watchlist.toggle({ mint: "MintA", symbol: "AAA", poolType: "damm_v2", tabId: 3 })).added, true);
  assert.equal(w2.data[KEY][0].poolType, "damm");
  assert.equal((await M2.watchlist.toggle({ mint: "minta" })).added, false);
  assert.deepEqual(w2.data[KEY], []);

  const w3 = fakeWatch({ [KEY]: [{ mint: "A", symbol: "", name: "Kept", poolType: "dlmm", sent: ["telegram"], sentForType: "DLMM" }, { mint: "B", symbol: "BBB", name: "", poolType: "dlmm" }, null, { mint: 5 }] });
  const M3 = loadMetAgent(FILES, { extApi: w3 });
  assert.deepEqual((await M3.watchlist.load()).map((n) => n.mint), ["A", "B"]);
  await M3.watchlist.setTarget("A", "dlmm");
  assert.deepEqual(w3.data[KEY][0].sent, ["telegram"]);
  await Promise.all([M3.watchlist.setTarget("A", "damm"), M3.watchlist.fillMeta("A", { symbol: "AAA", name: "X" })]);
  assert.equal(w3.data[KEY][0].poolType, "damm");
  assert.equal(w3.data[KEY][0].sent, undefined);
  assert.equal(w3.data[KEY][0].name, "Kept");
  await M3.watchlist.remove("a");
  assert.deepEqual(w3.data[KEY].map((n) => n.mint), ["B"]);
  await M3.watchlist.clear();
  assert.deepEqual(w3.data[KEY], []);

  const offline = loadMetAgent(FILES, { extApi: { storage: { local: { get() { throw new Error("context invalidated"); } } }, runtime: { sendMessage() { throw new Error("context invalidated"); } } } });
  assert.deepEqual([...await offline.watchlist.load()], []);
  assert.equal(await offline.watchlist.remove("A"), null);

  // Long symbol & pool name truncation keeps TG <= 4096 and Discord <= 2000 while preserving rug line and mint
  const hugePool = { type: "DLMM", name: "X".repeat(5000), binStep: 80, baseFeePct: 1, url: `https://app.meteora.ag/dlmm/${DLMM_POOL}` };
  const longTg = bg.buildPoolAlertMessage({ mint: MINT, symbol: "S".repeat(5000) }, hugePool, {});
  const longDc = bg.buildDiscordAlertMessage({ mint: MINT, symbol: "S".repeat(5000) }, hugePool, {});
  assert.ok(longTg.text.length <= 4096 && longTg.text.includes(`<code>${MINT}</code>`) && longTg.text.includes("Rug Check"));
  assert.ok(longDc.content.length <= 2000 && longDc.content.includes(`\`${MINT}\``) && longDc.content.includes("Rug Check"));

  // Telegram settings no-op & cross-tab save & failed write must not poison cache
  const tgFake = fakeStorage({ metagent_tg_token: "1:a", metagent_tg_chat_id: "42", metagent_tg_enabled: true });
  const Mtg = loadMetAgent(FILES, { extApi: tgFake });
  const cur = await Mtg.getNotificationSettings();
  let writes = 0, failSet = false;
  const origSet = tgFake.storage.local.set;
  tgFake.storage.local.set = (o) => (failSet ? Promise.reject(new Error("quota")) : (writes++, origSet(o)));
  await Mtg.saveNotificationSettings(cur);
  assert.equal(writes, 0);
  await tgFake.storage.local.set({ metagent_tg_chat_id: "other" });
  await wait(15);
  await Mtg.saveNotificationSettings(cur);
  assert.equal(tgFake.data.metagent_tg_chat_id, "42");
  failSet = true;
  assert.equal(await Mtg.saveNotificationSettings({ ...cur, chatId: "99" }), false);
  failSet = false;
  assert.equal(await Mtg.saveNotificationSettings(cur), true);
  assert.equal(tgFake.data.metagent_tg_chat_id, "42");
});
