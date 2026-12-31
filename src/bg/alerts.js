// Watchlist storage mutations & Telegram / Discord / browser pool alerts
import { DATA, dataAllowed } from "../shared/consent.js";
import {
  extApi, KEYS, MSG, TELEGRAM_KEYS, DISCORD_KEYS, POOL_TYPE_BY_KEY, isObj,
  readTelegramSettings, readDiscordSettings, roundBaseFee,
  isSameMint, isTelegramBotToken, isTelegramChatId, isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import {
  isShownPool, isTrustedQuotePool, classifyPoolType, normalizeAlertTarget,
  poolDisplayName, meteoraPoolUrl,
} from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";
import { TIMEOUTS, postJson, mapLimit } from "./http.js";
import { createCache } from "./cache.js";
import { sendToWatchTab } from "./tabs.js";
import { num, meteoraData } from "./parse.js";
import { datapiPool, scanForWatchlist, onFreshPools } from "./pools.js";
import { escapeDiscordMarkdown, sendDiscord } from "./discord.js";
import { newMeteoraPools } from "./token-data.js";
import { createFeedTracker } from "./newpools.js";

const alertsInFlight = new Set();
const alertRetryAt = createCache({ max: 500 });
const feedTracker = createFeedTracker();
const ALERT_RETRY_MS = 55 * 1000;
const waitingForRetry = (mint) => (alertRetryAt.get(mint.toLowerCase()) || 0) > Date.now();

async function readWatchlist() {
  const list = (await extApi.storage.local.get([KEYS.watchlist]))?.[KEYS.watchlist];
  return Array.isArray(list) ? list.filter((item) => isObj(item) && typeof item.mint === "string") : [];
}

let watchlistQueue = Promise.resolve();
function updateWatchlist(mutate) {
  const run = watchlistQueue.then(async () => {
    const list = await readWatchlist(), next = mutate(list);
    if (next === false) return list;
    const saved = next ?? list;
    await extApi.storage.local.set({ [KEYS.watchlist]: saved });
    return saved;
  });
  watchlistQueue = run.catch(() => {});
  return run;
}

/** @param {any} msg @param {number | null | undefined} [senderTabId] */
export async function mutateWatchlist(msg, senderTabId = null) {
  const op = msg?.op, str = (v) => (typeof v === "string" ? v : ""), mint = str(msg?.mint);
  try {
    if (op === "clear") {
      const list = await updateWatchlist(() => { alertRetryAt.clear(); return []; });
      return { ok: true, list };
    }
    if (!mint && ["toggle", "setTarget", "fillMeta", "remove"].includes(op)) return { ok: false, error: "Invalid mint" };
    if (op === "toggle") {
      let added = false;
      const list = await updateWatchlist((items) => {
        const idx = items.findIndex((i) => isSameMint(i.mint, mint));
        alertRetryAt.delete(mint.toLowerCase());
        if (idx !== -1) { items.splice(idx, 1); return items; }
        added = true;
        feedTracker.forget(mint);
        items.push({ mint, symbol: str(msg.symbol), name: str(msg.name), poolType: normalizeAlertTarget(msg.poolType), addedAt: Date.now(), tabId: msg.tabId ?? senderTabId ?? null });
        return items;
      });
      return { ok: true, list, added };
    }
    if (op === "setTarget") {
      const list = await updateWatchlist((items) => {
        const item = items.find((n) => isSameMint(n.mint, mint)), next = normalizeAlertTarget(msg.poolType);
        if (!item || item.poolType === next) return false;
        item.poolType = next;
        delete item.sent;
        delete item.sentForType;
        alertRetryAt.delete(mint.toLowerCase());
        feedTracker.forget(mint);
        return items;
      });
      return { ok: true, list };
    }
    if (op === "fillMeta") {
      const symbol = str(msg.symbol), name = str(msg.name);
      const list = await updateWatchlist((items) => {
        const item = items.find((n) => isSameMint(n.mint, mint));
        if (!item || !((!item.symbol && symbol) || (!item.name && name))) return false;
        item.symbol ||= symbol;
        item.name ||= name;
        return items;
      });
      return { ok: true, list };
    }
    if (op === "remove") {
      const list = await updateWatchlist((items) => {
        alertRetryAt.delete(mint.toLowerCase());
        return items.filter((item) => !isSameMint(item.mint, mint));
      });
      return { ok: true, list };
    }
    return { ok: false, error: "Unknown watchlist operation" };
  } catch (e) {
    return { ok: false, error: e?.message || "Watchlist update failed" };
  }
}

export async function dropSyncedTelegramSettings() {
  const keys = [...TELEGRAM_KEYS];
  try {
    const synced = await extApi.storage.sync.get(keys);
    if (!keys.some((k) => k in synced)) return;
    const local = await extApi.storage.local.get(keys);
    const missing = Object.fromEntries(keys.filter((k) => k in synced && !(k in local)).map((k) => [k, synced[k]]));
    if (Object.keys(missing).length) await extApi.storage.local.set(missing);
    await extApi.storage.sync.remove(keys);
  } catch (e) {
    console.warn("[MetAgent] Could not remove the old synced Telegram settings:", e?.message || e);
  }
}

const escapeTgHtml = (text) => String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** @param {string} token @param {string} chatId @param {string} text @param {Record<string, any> | null} [replyMarkup] @param {string | null} [plainText] */
async function sendTelegram(token, chatId, text, replyMarkup = null, plainText = null) {
  if (!isTelegramBotToken(token)) return { ok: false, description: "Invalid Telegram bot token" };
  if (!isTelegramChatId(chatId)) return { ok: false, description: "Invalid Telegram chat ID" };
  if (!(await dataAllowed(DATA.auth))) return { ok: false, description: "Not allowed yet: press Test Telegram in Alerts" };
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  /** @type {Record<string, any>} */
  const payload = { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) };
  const res = await postJson(url, payload, { timeout: TIMEOUTS.telegram });
  if (res && !res.ok && /can't parse entities/i.test(String(res.description || ""))) {
    return postJson(url, { ...payload, parse_mode: undefined, text: plainText ?? text.replace(/<[^>]+>/g, "") }, { timeout: TIMEOUTS.telegram });
  }
  return res;
}

export async function sendTestAlert(token, chatId) {
  const text = "✅ <b>MetAgent test alert</b>\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
  const plain = "✅ MetAgent test alert\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
  const markup = { inline_keyboard: [[{ text: "Trade on Meteora", url: "https://app.meteora.ag" }]] };
  try {
    const res = await sendTelegram(token, chatId, text, markup, plain);
    return res?.ok ? { ok: true } : { ok: false, error: res?.description || "Unknown Telegram Error" };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

const wantsType = (notif, type) => {
  const target = normalizeAlertTarget(notif.poolType);
  return target === "all" || type === POOL_TYPE_BY_KEY[target];
};

export function findAlertPool(notif, pairs) {
  if (!notif?.mint) return null;
  let best = /** @type {any} */ (null), bestTvl = -1, bestVol = -1, bestType = /** @type {"DLMM" | "DLMM Pro" | "DAMM v2" | null} */ (null);
  for (const p of pairs || []) {
    if (!isShownPool(p) || !isTrustedQuotePool(p, notif.mint) || p._meteoraData?.isBlacklisted === true) continue;
    const type = classifyPoolType(p);
    if (!type || !wantsType(notif, type)) continue;
    const tvl = Math.max(num(p._meteoraData?.tvl) ?? 0, num(p.liquidity?.usd) ?? 0), vol = Math.max(0, num(p.volume?.h24) ?? 0);
    if (!best || tvl > bestTvl || (tvl === bestTvl && vol > bestVol)) { best = p; bestTvl = tvl; bestVol = vol; bestType = type; }
  }
  return best && bestType ? {
    address: best.pairAddress, name: poolDisplayName(best, "Token", "SOL"), type: bestType,
    binStep: bestType === "DLMM" || bestType === "DLMM Pro" ? num(best._meteoraData?.binStep) : null,
    baseFeePct: num(best._meteoraData?.baseFeePct), url: meteoraPoolUrl(bestType, best.pairAddress),
  } : null;
}

export function formatAlertPoolParams(pool) {
  if (!pool) return "";
  const parts = [], binStep = num(pool.binStep), baseFee = roundBaseFee(pool.baseFeePct);
  if (pool.type === "DLMM" && binStep != null) parts.push(`Bin Step: ${Math.round(binStep)}`);
  else if (pool.type === "DLMM Pro" && binStep != null) parts.push(`Tick Spacing: ${Math.round(binStep)}`);
  if (baseFee != null) parts.push(`Base Fee: ${baseFee}%`);
  return parts.join(" · ");
}

async function fillPoolParams(pool) {
  const hasStep = pool.type === "DLMM" || pool.type === "DLMM Pro";
  if ((pool.baseFeePct != null && (!hasStep || pool.binStep != null)) || !isPublicKey(pool.address)) return;
  const info = await datapiPool(pool.type, pool.address, { timeout: TIMEOUTS.alertPoolDetail }).catch(() => null);
  if (!info) return;
  const details = meteoraData(info, pool.type);
  if (hasStep && pool.binStep == null) pool.binStep = details.binStep;
  if (pool.baseFeePct == null) pool.baseFeePct = details.baseFeePct;
}

const clipText = (s, max) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

function alertLines(notif, pool, rugInput, esc, formatCode) {
  const rug = evaluateTokenRugRisk({ ...rugInput, mint: notif.mint });
  const rugLine = rug.status === "danger" ? `🚨 HIGH RISK: ${esc(rug.hardFlags.map((f) => f.short).join(" · "))}`
    : rug.status === "caution" ? `⚠️ Caution: ${esc(rug.cautionFlags.map((f) => f.short).join(" · "))}`
    : rug.status === "unknown" ? "❔ Rug Check: not run (on-chain data unavailable)"
    : "🛡️ Rug Check: Safe";
  const symText = clipText(String(notif.symbol || "").toUpperCase(), 32);
  const symbol = symText ? `$${esc(symText)} · ` : "";
  const poolName = clipText(pool.name || "Meteora Pool", 64);
  const params = formatAlertPoolParams(pool);
  return [
    `🚨 ${symbol}new ${pool.type} pool · ${esc(poolName)}`,
    ...(params ? [`⚙️ ${esc(params)}`] : []),
    rugLine,
    formatCode(notif.mint),
  ];
}

export const buildPoolAlertMessage = (notif, pool, rugInput) => ({
  text: alertLines(notif, pool, rugInput, escapeTgHtml, (mint) => `<code>${escapeTgHtml(mint)}</code>`).join("\n"),
  plainText: alertLines(notif, pool, rugInput, (s) => String(s ?? ""), (mint) => String(mint ?? "")).join("\n"),
  replyMarkup: { inline_keyboard: [[{ text: "Trade on Meteora", url: pool.url }]] },
});

export const buildDiscordAlertMessage = (notif, pool, rugInput) => ({
  content: alertLines(notif, pool, rugInput, escapeDiscordMarkdown, (mint) => `\`${mint}\``).join("\n"),
  button: { label: "Trade on Meteora", url: pool.url },
});

async function getAlertChannels() {
  const local = await extApi.storage.local.get([...TELEGRAM_KEYS, ...DISCORD_KEYS]);
  const tg = readTelegramSettings(local), dc = readDiscordSettings(local), channels = [];
  if (tg.enabled && isTelegramBotToken(tg.token) && isTelegramChatId(tg.chatId)) {
    channels.push({
      id: "telegram", errorType: MSG.TG_ERROR,
      async send(notif, pool, rugInput) {
        const { text, plainText, replyMarkup } = buildPoolAlertMessage(notif, pool, rugInput);
        let res;
        try { res = await sendTelegram(tg.token, tg.chatId, text, replyMarkup, plainText); }
        catch (e) { res = { ok: false, description: e.message }; }
        return res?.ok ? { ok: true }
          : { ok: false, error: res?.description || "Unknown Telegram Error", retryAfterMs: (Number(res?.parameters?.retry_after) || 0) * 1000 };
      },
    });
  }
  if (dc.enabled && isDiscordBotToken(dc.token) && isDiscordSnowflake(dc.userId)) {
    channels.push({
      id: "discord", errorType: MSG.DC_ERROR,
      send: (notif, pool, rugInput) => {
        const { content, button } = buildDiscordAlertMessage(notif, pool, rugInput);
        return sendDiscord(dc.token, dc.userId, content, button);
      },
    });
  }
  return channels;
}

const sentFor = (entry, poolType) => {
  const sent = Array.isArray(entry.sent) ? entry.sent : [];
  if (normalizeAlertTarget(entry.poolType) === "all") return sent;
  return entry.sentForType && entry.sentForType !== poolType ? [] : sent;
};

function markSent(mint, channelIds, poolType) {
  return updateWatchlist((list) => {
    const entry = list.find((n) => isSameMint(n?.mint, mint));
    if (!entry) return false;
    entry.sent = [...new Set([...sentFor(entry, poolType), ...channelIds])];
    entry.sentForType = poolType;
    return list;
  });
}

async function alertWatchlistEntry(notif, pool, channels, rugInput) {
  const key = notif.mint.toLowerCase();
  if (alertsInFlight.has(key) || waitingForRetry(key)) return false;
  alertsInFlight.add(key);
  try {
    const current = (await readWatchlist()).find((n) => isSameMint(n?.mint, notif.mint));
    if (!current || !wantsType(current, pool.type)) return false;
    const sent = sentFor(current, pool.type);
    const pending = channels.filter((c) => !sent.includes(c.id));
    if (pending.length) {
      await fillPoolParams(pool);
      const results = await Promise.all(pending.map(async (channel) => ({ channel, res: await channel.send(current, pool, rugInput) })));
      const failed = results.filter((r) => !r.res.ok);
      if (failed.length) {
        const delivered = results.filter((r) => r.res.ok).map((r) => r.channel.id);
        if (delivered.length) await markSent(notif.mint, delivered, pool.type);
        alertRetryAt.set(key, Date.now() + Math.max(ALERT_RETRY_MS, ...failed.map((r) => r.res.retryAfterMs || 0)));
        for (const { channel, res } of failed) {
          await sendToWatchTab(current.tabId, { type: channel.errorType, source: "alert", error: `${res.error} (alert kept, will retry)` });
        }
        return false;
      }
    }
    alertRetryAt.delete(key);
    const shownIn = await sendToWatchTab(current.tabId, { type: MSG.POOL_CREATED, mint: current.mint, poolType: pool.type, poolUrl: pool.url });
    if (!channels.length && shownIn == null) return false;
    await updateWatchlist((list) => list.filter((n) => !isSameMint(n?.mint, notif.mint)));
    return true;
  } finally { alertsInFlight.delete(key); }
}

export async function alertFromPools(data) {
  if (!data?.tokenMint || !data.allPairs?.length) return false;
  const notif = (await readWatchlist()).find((n) => isSameMint(n?.mint, data.tokenMint));
  if (!notif || !isPublicKey(notif.mint)) return false;
  const pool = findAlertPool(notif, data.allPairs);
  if (!pool) return false;
  return alertWatchlistEntry(notif, pool, await getAlertChannels(), { ...(data.rugTelemetry || {}) });
}

let checking = false;
const WATCH_SCANS_AT_ONCE = 3;

export async function checkWatchlist() {
  if (checking) return;
  checking = true;
  try {
    /** @type {Map<string, { mint: string, target: import("../shared/pools.js").AlertTarget }>} */
    const byMint = new Map();
    for (const notif of await readWatchlist()) {
      const mint = notif?.mint;
      if (!isPublicKey(mint) || waitingForRetry(mint)) continue;
      const key = mint.toLowerCase(), target = normalizeAlertTarget(notif.poolType), prev = byMint.get(key);
      if (!prev) byMint.set(key, { mint, target });
      else if (prev.target !== target) prev.target = "all";
    }
    if (!byMint.size) return;
    const feed = await newMeteoraPools().catch(() => null), entries = [...byMint.values()];
    const toScan = new Set(feedTracker.plan(feed, entries.map((e) => e.mint), Date.now()).scan);
    await mapLimit(entries.filter((e) => toScan.has(e.mint)), WATCH_SCANS_AT_ONCE, async ({ mint, target }) => {
      const startedAt = Date.now();
      try {
        const data = await scanForWatchlist(mint, target);
        if (!data?.partial) feedTracker.scanned(mint, startedAt);
      } catch (e) { console.warn("[MetAgent Background] Watchlist check failed for", mint, e?.message); }
    });
  } finally { checking = false; }
}

onFreshPools(alertFromPools);
