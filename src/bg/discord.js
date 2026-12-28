// Discord DM alerts via user's bot (Gateway IDENTIFY once + REST /messages, no mentions/embeds)
import { extApi, KEYS, isDiscordSnowflake } from "../shared/protocol.js";
import { DATA, dataAllowed } from "../shared/consent.js";
import { TIMEOUTS, postJsonResponse } from "./http.js";
import { createCache } from "./cache.js";

const API = "https://discord.com/api/v10";
const GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";
const GATEWAY_TIMEOUT_MS = 10000, MAX_CONTENT = 2000, MAX_IDENTIFIED = 5, FLAG_SUPPRESS_EMBEDS = 1 << 2;

const dmChannels = createCache({ max: 200 });
const botIdOf = (token) => token.split(".")[0];

export const escapeDiscordMarkdown = (text) => String(text ?? "").replace(/([\\*_~`|>#\-[\]()<@])/g, "\\$1");

const HINTS = {
  50007: "Discord won't deliver a DM: share a server with the bot and allow DMs from its members",
  10013: "Unknown user: check the user ID",
  50035: "Discord refused the user ID",
};

function describeError(res) {
  if (res.status === 401) return "Invalid bot token";
  return HINTS[res.json?.code] || (typeof res.json?.message === "string" && res.json.message) || `Discord answered HTTP ${res.status}`;
}

async function post(path, payload, token) {
  try {
    return await postJsonResponse(`${API}${path}`, payload, { timeout: TIMEOUTS.discord, headers: { Authorization: `Bot ${token}` } });
  } catch (e) {
    return { ok: false, status: 0, json: { message: e?.message || "Network error" } };
  }
}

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
    try { ws = new WebSocket(GATEWAY); } catch { return finish({ ok: false, error: "Couldn't reach Discord's Gateway" }); }
    ws.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg?.op === 10) {
        ws?.send(JSON.stringify({ op: 2, d: { token, intents: 0, properties: { os: "browser", browser: "MetAgent", device: "MetAgent" } } }));
      } else if (msg?.op === 0 && msg.t === "READY") finish({ ok: true });
      else if (msg?.op === 9) finish({ ok: false, error: "Discord refused the bot's login" });
    };
    ws.onclose = (event) => finish(event.code === 4004
      ? { ok: false, error: "Invalid bot token", fatal: true }
      : { ok: false, error: `Discord closed the Gateway connection (${event.code})` });
  });
}

export const discordHooks = { gatewayLogin: discordGatewayLoginImpl };
export const discordGatewayLogin = (token) => discordHooks.gatewayLogin(token);

const identifying = new Map();

async function discordIdentifyOnce(token) {
  const key = KEYS.dcIdentified, id = botIdOf(token);
  if (identifying.has(id)) return identifying.get(id);
  const run = (async () => {
    let list = [];
    try {
      const stored = (await extApi.storage.local.get([key]))?.[key];
      if (Array.isArray(stored)) list = stored.filter((v) => typeof v === "string");
    } catch {}
    if (list.includes(id)) return { ok: true };
    const res = await discordGatewayLogin(token);
    if (res.ok) await extApi.storage.local.set({ [key]: [id, ...list].slice(0, MAX_IDENTIFIED) }).catch(() => {});
    else console.warn("[MetAgent Background] Discord Gateway login:", res.error);
    return res;
  })().finally(() => { if (identifying.get(id) === run) identifying.delete(id); });
  identifying.set(id, run);
  return run;
}

async function dmChannel(token, userId) {
  const cacheKey = `${botIdOf(token)}:${userId}`, cached = dmChannels.get(cacheKey);
  if (cached) return { ok: true, id: cached };
  const res = await post("/users/@me/channels", { recipient_id: userId }, token);
  if (!res.ok) return failure(res);
  const id = res.json?.id;
  if (!isDiscordSnowflake(id)) return { ok: false, error: "Discord gave no DM channel", retryAfterMs: 0 };
  dmChannels.set(cacheKey, id);
  return { ok: true, id };
}

/** @param {string} content @param {{ label: string, url: string } | null} [button] */
export function discordMessagePayload(content, button = null) {
  /** @type {Record<string, any>} */
  const payload = { content: String(content).slice(0, MAX_CONTENT), allowed_mentions: { parse: [] }, flags: FLAG_SUPPRESS_EMBEDS };
  if (button?.url) payload.components = [{ type: 1, components: [{ type: 2, style: 5, label: button.label, url: button.url }] }];
  return payload;
}

/** @param {string} token @param {string} userId @param {string} content @param {{ label: string, url: string } | null} [button] */
export async function sendDiscord(token, userId, content, button = null) {
  if (!(await dataAllowed(DATA.auth))) return { ok: false, error: "Not allowed yet: press Test Discord in Alerts", retryAfterMs: 0 };
  const login = await discordIdentifyOnce(token);
  if (login.fatal) return { ok: false, error: login.error, retryAfterMs: 0 };
  const channel = await dmChannel(token, userId);
  if (!channel.ok) return channel;
  const res = await post(`/channels/${channel.id}/messages`, discordMessagePayload(content, button), token);
  if (res.ok) return { ok: true };
  if (res.status === 404) dmChannels.delete(`${botIdOf(token)}:${userId}`);
  return failure(res);
}

export async function sendDiscordTest(token, userId) {
  const text = "✅ **MetAgent test alert**\nDiscord alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
  const res = await sendDiscord(token, userId, text, { label: "Trade on Meteora", url: "https://app.meteora.ag" });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}
