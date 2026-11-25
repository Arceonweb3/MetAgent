// Discord DMs (src/bg/discord.js): escaping, the message body, the REST calls, the one-time Gateway login.
// Fake fetch, fake storage and a fake WebSocket; nothing leaves the test.
import test from "node:test";
import assert from "node:assert/strict";
import { loadBackground } from "./load.js";

// Fake credentials in the valid shapes (not a real bot); the bot id is the token's first part
const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const BOT_ID = "MTIzNDU2Nzg5MDEyMzQ1Njc4";
const USER = "123456789012345678";
const CHANNEL = "111111111111111111";
// Objects from the sandbox have its own prototypes: compare them as plain JSON
const plain = (v) => JSON.parse(JSON.stringify(v));

// A WebSocket that plays the Gateway: HELLO on open, READY after IDENTIFY (or closes with `closeCode`)
function fakeGateway({ closeCode = null } = {}) {
  const log = { opened: 0, sent: [] };
  class FakeWebSocket {
    constructor(url) {
      log.opened++;
      log.url = url;
      setTimeout(() => this.onmessage?.({ data: JSON.stringify({ op: 10, d: { heartbeat_interval: 41250 } }) }), 1);
    }
    send(text) {
      const msg = JSON.parse(text);
      log.sent.push(msg);
      if (msg.op !== 2) return;
      setTimeout(() => {
        if (closeCode) this.onclose?.({ code: closeCode });
        else this.onmessage?.({ data: JSON.stringify({ op: 0, t: "READY", d: {} }) });
      }, 1);
    }
    close() {}
  }
  return { WebSocket: FakeWebSocket, log };
}

// routes: path → { status, json } or a function returning one
function setup({ routes = {}, local = {}, gateway = fakeGateway() } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname.replace(/^\/api\/v10/, "");
    calls.push({ url, path, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    const route = routes[path];
    const { status = 200, json = {} } = typeof route === "function" ? route() : route || { status: 404, json: { message: "404: Not Found", code: 0 } };
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => structuredClone(json) };
  };
  const data = structuredClone(local);
  const extApi = { storage: { local: {
    async get(keys) { return Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])); },
    async set(obj) { Object.assign(data, structuredClone(obj)); },
  } } };
  const M = loadBackground({ fetch, extApi, globals: { WebSocket: gateway.WebSocket } });
  return { M, bg: M.bg, calls, data, gateway };
}

const OK_ROUTES = {
  "/users/@me/channels": { json: { id: CHANNEL, type: 1 } },
  [`/channels/${CHANNEL}/messages`]: { json: { id: "222222222222222222" } },
};

test("escapeDiscordMarkdown escapes formatting, links and mentions", () => {
  const { bg } = setup();
  assert.equal(bg.escapeDiscordMarkdown("**a**_b_~~c~~`d`|e>#f-[x](y)<@1>"), "\\*\\*a\\*\\*\\_b\\_\\~\\~c\\~\\~\\`d\\`\\|e\\>\\#f\\-\\[x\\]\\(y\\)\\<\\@1\\>");
  assert.equal(bg.escapeDiscordMarkdown("@everyone"), "\\@everyone");
  assert.equal(bg.escapeDiscordMarkdown("a\\b"), "a\\\\b");
  assert.equal(bg.escapeDiscordMarkdown(null), "");
});

test("the message body mentions nobody, has no previews and is cut to Discord's limit", () => {
  const { bg } = setup();
  const payload = bg.discordMessagePayload("x".repeat(2500), { label: "Trade on Meteora", url: "https://app.meteora.ag/dlmm/abc" });
  assert.equal(payload.content.length, 2000);
  assert.deepEqual(plain(payload.allowed_mentions), { parse: [] });
  assert.equal(payload.flags, 4);
  assert.deepEqual(plain(payload.components), [{ type: 1, components: [{ type: 2, style: 5, label: "Trade on Meteora", url: "https://app.meteora.ag/dlmm/abc" }] }]);
  assert.equal("components" in bg.discordMessagePayload("x"), false);
});

test("a DM: logs the bot in once, opens the DM channel once, sends as the bot", async () => {
  const { bg, calls, data, gateway } = setup({ routes: OK_ROUTES });
  assert.deepEqual(plain(await bg.sendDiscord(TOKEN, USER, "hi")), { ok: true });
  assert.deepEqual(plain(await bg.sendDiscord(TOKEN, USER, "again")), { ok: true });

  // Gateway: one login, IDENTIFY with the token and no intents; only the bot's public id is stored
  assert.equal(gateway.log.opened, 1);
  assert.match(gateway.log.url, /^wss:\/\/gateway\.discord\.gg\//);
  assert.equal(gateway.log.sent[0].op, 2);
  assert.equal(gateway.log.sent[0].d.token, TOKEN);
  assert.equal(gateway.log.sent[0].d.intents, 0);
  assert.deepEqual(plain(data.metagent_dc_identified), [BOT_ID]);

  // REST: the DM channel is asked for once, then two messages; the token is only in the header
  assert.deepEqual(calls.map((c) => c.path), ["/users/@me/channels", `/channels/${CHANNEL}/messages`, `/channels/${CHANNEL}/messages`]);
  assert.ok(calls.every((c) => c.headers.Authorization === `Bot ${TOKEN}` && !c.url.includes(TOKEN)));
  assert.deepEqual(calls[0].body, { recipient_id: USER });
  assert.equal(calls[1].body.content, "hi");
});

test("a bot that logged in before isn't logged in again", async () => {
  const { bg, gateway } = setup({ routes: OK_ROUTES, local: { metagent_dc_identified: [BOT_ID] } });
  assert.deepEqual(plain(await bg.sendDiscord(TOKEN, USER, "hi")), { ok: true });
  assert.equal(gateway.log.opened, 0);
});

test("a token the Gateway refuses stops before any REST call", async () => {
  const { bg, calls, data } = setup({ routes: OK_ROUTES, gateway: fakeGateway({ closeCode: 4004 }) });
  assert.deepEqual(plain(await bg.sendDiscord(TOKEN, USER, "hi")), { ok: false, error: "Invalid bot token", retryAfterMs: 0 });
  assert.equal(calls.length, 0);
  assert.equal(data.metagent_dc_identified, undefined);
});

test("Discord's refusals come back as readable errors; 429 carries the retry time", async () => {
  const answer = (status, json) => setup({
    routes: { ...OK_ROUTES, [`/channels/${CHANNEL}/messages`]: { status, json } },
    local: { metagent_dc_identified: [BOT_ID] },
  }).bg.sendDiscord(TOKEN, USER, "hi");

  assert.deepEqual(plain(await answer(403, { code: 50007, message: "Cannot send messages to this user" })), {
    ok: false, error: "Discord won't deliver a DM: share a server with the bot and allow DMs from its members", retryAfterMs: 0,
  });
  assert.equal((await answer(401, { code: 0, message: "401: Unauthorized" })).error, "Invalid bot token");
  assert.deepEqual(plain(await answer(429, { message: "You are being rate limited.", retry_after: 1.5, global: false })), {
    ok: false, error: "You are being rate limited.", retryAfterMs: 1500,
  });
  assert.equal((await answer(500, null)).error, "Discord answered HTTP 500");
});

test("a DM channel id that isn't a snowflake never goes into a URL", async () => {
  const { bg, calls } = setup({
    routes: { "/users/@me/channels": { json: { id: "../../webhooks/x" } } },
    local: { metagent_dc_identified: [BOT_ID] },
  });
  assert.equal((await bg.sendDiscord(TOKEN, USER, "hi")).ok, false);
  assert.deepEqual(calls.map((c) => c.path), ["/users/@me/channels"]);
});

test("the Discord alert escapes token-chosen text and links the pool", () => {
  const { bg } = setup();
  const pool = { type: "DLMM", name: "T_K*N / SOL", binStep: 80, baseFeePct: 1, url: "https://app.meteora.ag/dlmm/POOL" };
  const mint = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
  const { content, button } = bg.buildDiscordAlertMessage({ mint, symbol: "@everyone" }, pool, {});
  const lines = content.split("\n");
  assert.equal(lines[0], "🚨 [Solana] $\\@EVERYONE · new DLMM pool · T\\_K\\*N / SOL");
  assert.equal(lines[1], "⚙️ Bin Step: 80 · Base Fee: 1%");
  assert.equal(lines.at(-1), `\`${mint}\``);
  assert.deepEqual(plain(button), { label: "Trade on Meteora", url: pool.url });
});

test("concurrent sendDiscord calls for a new bot deduplicate the Gateway identify", async () => {
  const { bg, gateway } = setup({ routes: OK_ROUTES });
  const [r1, r2, r3] = await Promise.all([
    bg.sendDiscord(TOKEN, USER, "one"),
    bg.sendDiscord(TOKEN, USER, "two"),
    bg.sendDiscord(TOKEN, USER, "three"),
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.equal(gateway.log.opened, 1);
});
