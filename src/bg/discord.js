/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: Discord direct messages
   Alerts go to the user as a DM from their own bot: the bot token
   (Authorization header) and the user's id. Discord only lets a bot
   send after it logged in to the Gateway once, so the first send of
   a bot opens a WebSocket, identifies, and closes again
   (`metagent_dc_identified` remembers the bot's public id, never the
   token). The DM channel is opened once per bot + user and kept in
   memory. Messages never mention anyone (allowed_mentions empty):
   token names come from their creators.
   ────────────────────────────────────────────────────────────── */

import { extApi, KEYS, isDiscordSnowflake } from "../shared/protocol.js";
import { TIMEOUTS, postJsonResponse } from "./http.js";
import { createCache } from "./cache.js";

const API = "https://discord.com/api/v10";
const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";
const GATEWAY_TIMEOUT_MS = 10000;
const MAX_CONTENT = 2000;          // Discord's limit for a message's text
const MAX_IDENTIFIED = 5;          // bot ids remembered as logged in
const FLAG_SUPPRESS_EMBEDS = 1 << 2; // no link previews, like Telegram's disable_web_page_preview

// "<bot id>:<user id>" → DM channel id (bounded)
const dmChannels = createCache({ max: 200 });

// The token's first part is the bot's user id in base64: public, safe to store
const botIdOf = (token) => token.split(".")[0];

// Escapes Discord Markdown: a backslash before any of these shows it as text.
// `@` and `<` too, so a token name can't even look like a mention.
export function escapeDiscordMarkdown(text) {
  return String(text ?? "").replace(/([\\*_~`|>#\-[\]()<@])/g, "\\$1");
}

// Discord's error answer as one line, with a hint for the setup mistakes people make
const HINTS = {
  50007: "Discord won't deliver a DM: share a server with the bot and allow DMs from its members",
  10013: "Unknown user: check the user ID",
  50035: "Discord refused the user ID",
};

function describeError(res) {
  if (res.status === 401) return "Invalid bot token";
  const code = res.json?.code;
  if (HINTS[code]) return HINTS[code];
  if (typeof res.json?.message === "string" && res.json.message) return res.json.message;
  return `Discord answered HTTP ${res.status}`;
}

// POST to the REST API as the bot. Resolves { ok, status, json }; a timeout or network error
// resolves { ok: false, status: 0, json: { message } } instead of rejecting.
async function post(path, payload, token) {
  try {
    return await postJsonResponse(`${API}${path}`, payload, {
      timeout: TIMEOUTS.discord,
      headers: { Authorization: `Bot ${token}` },
    });
  } catch (e) {
    return { ok: false, status: 0, json: { message: e?.message || "Network error" } };
  }
}

// { ok: false, error, retryAfterMs } from a failed answer (429 carries retry_after in seconds)
const failure = (res) => ({
  ok: false,
  error: describeError(res),
  retryAfterMs: res.status === 429 ? Math.max(0, Number(res.json?.retry_after) || 0) * 1000 : 0,
});

function discordGatewayLoginImpl(token) {
  return new Promise((resolve) => {
    if (typeof WebSocket !== "function") return resolve({ ok: false, error: "No WebSocket here" });
    /** @type {WebSocket | null} */
    let ws = null;
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws?.close(1000); } catch {}
      resolve(res);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "Discord's Gateway didn't answer in time" }), GATEWAY_TIMEOUT_MS);
    try {
      ws = new WebSocket(GATEWAY);
    } catch {
      return finish({ ok: false, error: "Couldn't reach Discord's Gateway" });
    }
    const socket = ws;
    socket.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg?.op === 10) {
        // HELLO → IDENTIFY with no intents: the bot only needs to have logged in once
        socket.send(JSON.stringify({ op: 2, d: { token, intents: 0, properties: { os: "browser", browser: "MetAgent", device: "MetAgent" } } }));
      } else if (msg?.op === 0 && msg.t === "READY") {
        finish({ ok: true });
      } else if (msg?.op === 9) {
        finish({ ok: false, error: "Discord refused the bot's login" });
      }
    };
    socket.onclose = (event) => finish(event.code === 4004
      ? { ok: false, error: "Invalid bot token", fatal: true }
      : { ok: false, error: `Discord closed the Gateway connection (${event.code})` });
  });
}

// Replaceable in tests: there is no WebSocket in Node's sandbox
export const discordHooks = { gatewayLogin: discordGatewayLoginImpl };

/**
 * Logs the bot in to the Gateway and closes again. Resolves { ok } or { ok: false, error, fatal }
 * (fatal: the token was refused).
 */
export function discordGatewayLogin(token) {
  return discordHooks.gatewayLogin(token);
}

const identifying = new Map(); // botId -> in-flight Gateway identify promise

// The Gateway login, once per bot. A failure that isn't a refused token still lets the send try:
// a bot that logged in elsewhere before can send anyway.
async function discordIdentifyOnce(token) {
  const key = KEYS.dcIdentified;
  const id = botIdOf(token);
  if (identifying.has(id)) return identifying.get(id);
  const run = (async () => {
    let list = [];
    try {
      const stored = (await extApi.storage.local.get([key]))?.[key];
      if (Array.isArray(stored)) list = stored.filter((v) => typeof v === "string");
    } catch {}
    if (list.includes(id)) return { ok: true };
    const res = await discordGatewayLogin(token);
    if (res.ok) {
      await extApi.storage.local.set({ [key]: [id, ...list].slice(0, MAX_IDENTIFIED) }).catch(() => {});
    } else {
      console.warn("[MetAgent Background] Discord Gateway login:", res.error);
    }
    return res;
  })().finally(() => {
    if (identifying.get(id) === run) identifying.delete(id);
  });
  identifying.set(id, run);
  return run;
}

// The DM channel with the user: { id } or a failure
async function dmChannel(token, userId) {
  const cacheKey = `${botIdOf(token)}:${userId}`;
  const cached = dmChannels.get(cacheKey);
  if (cached) return { ok: true, id: cached };
  const res = await post("/users/@me/channels", { recipient_id: userId }, token);
  if (!res.ok) return failure(res);
  const id = res.json?.id;
  // The id goes into the next URL: only a snowflake
  if (!isDiscordSnowflake(id)) return { ok: false, error: "Discord gave no DM channel", retryAfterMs: 0 };
  dmChannels.set(cacheKey, id);
  return { ok: true, id };
}

/**
 * The message body: text (cut to Discord's limit), no mentions, no previews, an optional link button
 * @param {string} content
 * @param {{ label: string, url: string } | null} [button]
 */
export function discordMessagePayload(content, button = null) {
  /** @type {Record<string, any>} */
  const payload = {
    content: String(content).slice(0, MAX_CONTENT),
    allowed_mentions: { parse: [] },
    flags: FLAG_SUPPRESS_EMBEDS,
  };
  if (button?.url) {
    payload.components = [{ type: 1, components: [{ type: 2, style: 5, label: button.label, url: button.url }] }];
  }
  return payload;
}

/**
 * Sends a DM. Resolves { ok: true } or { ok: false, error, retryAfterMs }. Never rejects.
 * The caller checked the token and user id (isDiscordBotToken / isDiscordSnowflake).
 * @param {string} token
 * @param {string} userId
 * @param {string} content
 * @param {{ label: string, url: string } | null} [button]
 */
export async function sendDiscord(token, userId, content, button = null) {
  const login = await discordIdentifyOnce(token);
  if (login.fatal) return { ok: false, error: login.error, retryAfterMs: 0 };
  const channel = await dmChannel(token, userId);
  if (!channel.ok) return channel;
  const res = await post(`/channels/${channel.id}/messages`, discordMessagePayload(content, button), token);
  if (res.ok) return { ok: true };
  // A channel id that stopped working is asked for again next time
  if (res.status === 404) dmChannels.delete(`${botIdOf(token)}:${userId}`);
  return failure(res);
}

// The Test button in the alerts window. Resolves { ok: true } or { ok: false, error }.
export async function sendDiscordTest(token, userId) {
  const text = "✅ **MetAgent test alert**\nDiscord alerts are working. You'll get a message here when a watched token gets a Meteora or Delta pool.";
  const res = await sendDiscord(token, userId, text, { label: "Trade on Meteora", url: "https://app.meteora.ag" });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
