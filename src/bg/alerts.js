/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: watchlist alerts and Telegram
   One path: every fresh scan result (a widget's poll, or the
   1-min watchlist check that scans each watched token) goes
   through alertFromPools. A watched token that gets a DLMM /
   DAMM v2 pool (matching its target) is alerted by Telegram and
   Discord (each if on; sending to Discord is in discord.js) and in
   the browser, and leaves the watchlist only once every channel
   delivered. A failed send is retried ~55s later (or after the
   service's retry_after), only to the channel that failed. A lock
   per mint and a watchlist re-read prevent duplicate alerts.
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, MSG, TELEGRAM_KEYS, DISCORD_KEYS,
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
import { newMeteoraPools } from "./coingecko.js";
import { createFeedTracker } from "./newpools.js";

// Mints (lowercased) whose alert is being delivered right now
const alertsInFlight = new Set();
// Mint (lowercased) -> time before which a failed alert is not retried (bounded)
const alertRetryAt = createCache({ max: 500 });
const ALERT_RETRY_MS = 55 * 1000; // just under the 1-min alarm, so every alarm run retries once

const waitingForRetry = (mint) => (alertRetryAt.get(mint.toLowerCase()) || 0) > Date.now();

async function readWatchlist() {
  const res = await extApi.storage.local.get([KEYS.watchlist]);
  const list = res?.[KEYS.watchlist];
  return Array.isArray(list) ? list.filter((item) => item && typeof item === "object" && typeof item.mint === "string") : [];
}

// Serializes every watchlist read-modify-write mutation (both background alert updates and
// content-script edits via WATCHLIST_MUTATE) so concurrent changes never overwrite each other.
let watchlistQueue = Promise.resolve();
function updateWatchlist(mutate) {
  const run = watchlistQueue.then(async () => {
    const list = await readWatchlist();
    const next = mutate(list);
    if (next === false) return list;
    const saved = next ?? list;
    await extApi.storage.local.set({ [KEYS.watchlist]: saved });
    return saved;
  });
  watchlistQueue = run.catch(() => {});
  return run;
}

/**
 * Single-writer entrypoint for content-script watchlist edits (MSG.WATCHLIST_MUTATE).
 * Serialized through `watchlistQueue` alongside alert deliveries and retry backoff state.
 * @param {any} msg
 * @param {number | null | undefined} [senderTabId]
 */
export async function mutateWatchlist(msg, senderTabId = null) {
  const op = msg?.op;
  try {
    if (op === "toggle") {
      const mint = typeof msg.mint === "string" ? msg.mint : "";
      if (!mint) return { ok: false, error: "Invalid mint" };
      let added = false;
      const list = await updateWatchlist((items) => {
        const idx = items.findIndex((item) => isSameMint(item.mint, mint));
        alertRetryAt.delete(mint.toLowerCase());
        if (idx !== -1) {
          items.splice(idx, 1);
          return items;
        }
        added = true;
        items.push({
          mint,
          symbol: typeof msg.symbol === "string" ? msg.symbol : "",
          name: typeof msg.name === "string" ? msg.name : "",
          poolType: normalizeAlertTarget(msg.poolType),
          addedAt: Date.now(),
          tabId: msg.tabId ?? senderTabId ?? null,
        });
        return items;
      });
      return { ok: true, list, added };
    }
    if (op === "setTarget") {
      const mint = typeof msg.mint === "string" ? msg.mint : "";
      if (!mint) return { ok: false, error: "Invalid mint" };
      const list = await updateWatchlist((items) => {
        const item = items.find((n) => isSameMint(n.mint, mint));
        if (!item) return false;
        const next = normalizeAlertTarget(msg.poolType);
        if (item.poolType === next) return false;
        item.poolType = next;
        delete item.sent;
        delete item.sentForType;
        alertRetryAt.delete(mint.toLowerCase());
        return items;
      });
      return { ok: true, list };
    }
    if (op === "fillMeta") {
      const mint = typeof msg.mint === "string" ? msg.mint : "";
      const symbol = typeof msg.symbol === "string" ? msg.symbol : "";
      const name = typeof msg.name === "string" ? msg.name : "";
      if (!mint) return { ok: false, error: "Invalid mint" };
      const list = await updateWatchlist((items) => {
        const item = items.find((n) => isSameMint(n.mint, mint));
        if (!item || !((!item.symbol && symbol) || (!item.name && name))) return false;
        item.symbol = item.symbol || symbol;
        item.name = item.name || name;
        return items;
      });
      return { ok: true, list };
    }
    if (op === "remove") {
      const mint = typeof msg.mint === "string" ? msg.mint : "";
      if (!mint) return { ok: false, error: "Invalid mint" };
      const list = await updateWatchlist((items) => {
        alertRetryAt.delete(mint.toLowerCase());
        return items.filter((item) => !isSameMint(item.mint, mint));
      });
      return { ok: true, list };
    }
    if (op === "clear") {
      const list = await updateWatchlist(() => {
        alertRetryAt.clear();
        return [];
      });
      return { ok: true, list };
    }
    return { ok: false, error: "Unknown watchlist operation" };
  } catch (e) {
    return { ok: false, error: e?.message || "Watchlist update failed" };
  }
}

// Older versions also wrote the Telegram settings to storage.sync (browser account sync).
// Delete that copy; keep its values locally first where this browser has none of its own.
// background.js runs it at start-up.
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

// ── Telegram ──

// Escapes the characters Telegram's HTML parse mode treats as markup (<, >, &)
function escapeTgHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Sends an HTML-formatted message. If Telegram rejects entity parsing, retries once as plain text.
 * Resolves Telegram's answer ({ ok, description, parameters }) or null.
 * @param {string} token
 * @param {string} chatId
 * @param {string} text
 * @param {Record<string, any> | null} [replyMarkup]
 * @param {string | null} [plainText]
 */
async function sendTelegram(token, chatId, text, replyMarkup = null, plainText = null) {
  if (!isTelegramBotToken(token)) return { ok: false, description: "Invalid Telegram bot token" };
  if (!isTelegramChatId(chatId)) return { ok: false, description: "Invalid Telegram chat ID" };
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  /** @type {Record<string, any>} */
  const payload = { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = await postJson(url, payload, { timeout: TIMEOUTS.telegram });
  if (res && !res.ok && /can't parse entities/i.test(String(res.description || ""))) {
    /** @type {Record<string, any>} */
    const fallback = { chat_id: chatId, text: plainText ?? text.replace(/<[^>]+>/g, ""), disable_web_page_preview: true };
    if (replyMarkup) fallback.reply_markup = replyMarkup;
    return postJson(url, fallback, { timeout: TIMEOUTS.telegram });
  }
  return res;
}

// The Test button in the alerts window. Resolves { ok: true } or { ok: false, error }.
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

// ── Alert content ──

// Whether a watchlist entry's target ("all" | "dlmm" | "damm") covers a pool type ("DLMM" | "DAMM v2")
const wantsType = (notif, type) => {
  const target = normalizeAlertTarget(notif.poolType);
  return target === "all" || type === (target === "dlmm" ? "DLMM" : "DAMM v2");
};

// The pool that should alert this watchlist entry, from a scan's pools, or null.
// Picks the highest-TVL matching pool (tie-breaking by 24h volume) so alerts don't link a dust pool.
// Only pools paired with a trusted quote (SOL, USDC, …) and not blacklisted by Meteora count: the
// window hides untrusted-quote pools by default ("Verified quotes only") and offers "Notify me" as if
// they didn't exist, and blacklisted pools are hidden/zeroed by Meteora's indexer.
export function findAlertPool(notif, pairs) {
  if (!notif?.mint) return null;
  /** @type {any} */
  let best = null;
  let bestTvl = -1;
  let bestVol = -1;
  /** @type {"DLMM" | "DAMM v2" | null} */
  let bestType = null;
  for (const p of pairs || []) {
    if (!isShownPool(p) || !isTrustedQuotePool(p, notif.mint) || p._meteoraData?.isBlacklisted === true) continue;
    const type = classifyPoolType(p);
    if (!wantsType(notif, type)) continue;
    const tvl = Math.max(num(p._meteoraData?.tvl) ?? 0, num(p.liquidity?.usd) ?? 0);
    const vol = Math.max(0, num(p.volume?.h24) ?? 0);
    if (!best || tvl > bestTvl || (tvl === bestTvl && vol > bestVol)) {
      best = p;
      bestTvl = tvl;
      bestVol = vol;
      bestType = type;
    }
  }
  if (!best || !bestType) return null;
  return {
    address: best.pairAddress,
    name: poolDisplayName(best, "Token", "SOL"),
    type: bestType,
    binStep: bestType === "DLMM" ? num(best._meteoraData?.binStep) : null,
    baseFeePct: num(best._meteoraData?.baseFeePct),
    url: meteoraPoolUrl(bestType, best.pairAddress),
  };
}

// "Bin Step: 80 · Base Fee: 1%" (DLMM) or "Base Fee: 0.25%"
export function formatAlertPoolParams(pool) {
  if (!pool) return "";
  const parts = [];
  const binStep = num(pool.binStep);
  if (pool.type === "DLMM" && binStep != null) {
    parts.push(`Bin Step: ${Math.round(binStep)}`);
  }
  const baseFee = roundBaseFee(pool.baseFeePct);
  if (baseFee != null) {
    parts.push(`Base Fee: ${baseFee}%`);
  }
  return parts.join(" · ");
}

// Fills a missing bin step / base fee from the pool's details (shown in the Telegram message)
async function fillPoolParams(pool) {
  const isDlmm = pool.type === "DLMM";
  const missing = pool.baseFeePct == null || (isDlmm && pool.binStep == null);
  if (!missing || !isPublicKey(pool.address)) return;
  const info = await datapiPool(pool.type, pool.address, { timeout: TIMEOUTS.alertPoolDetail }).catch(() => null);
  if (!info) return;
  const details = meteoraData(info, pool.type);
  if (isDlmm && pool.binStep == null) pool.binStep = details.binStep;
  if (pool.baseFeePct == null) pool.baseFeePct = details.baseFeePct;
}

// The alert's lines, with token-chosen text passed through `esc` (channel markup escaper)
// and the mint formatted with `formatCode`. rugInput: evaluateTokenRugRisk input without `mint`.
function alertLines(notif, pool, rugInput, esc, formatCode) {
  const rug = evaluateTokenRugRisk({ ...rugInput, mint: notif.mint });
  let rugLine = "🛡️ Rug Check: Safe";
  if (rug.status === "danger") {
    rugLine = `🚨 HIGH RISK: ${esc(rug.hardFlags.map((f) => f.short).join(" · "))}`;
  } else if (rug.status === "caution") {
    rugLine = `⚠️ Caution: ${esc(rug.cautionFlags.map((f) => f.short).join(" · "))}`;
  } else if (rug.status === "unknown") {
    rugLine = "❔ Rug Check: not run (on-chain data unavailable)";
  }

  const symbol = notif.symbol ? `$${esc(String(notif.symbol).toUpperCase())} · ` : "";
  const params = formatAlertPoolParams(pool);
  const lines = [`🚨 ${symbol}new ${pool.type} pool · ${esc(pool.name || "Meteora Pool")}`];
  if (params) lines.push(`⚙️ ${esc(params)}`);
  lines.push(rugLine);
  lines.push(formatCode(notif.mint)); // a checked public key
  return lines;
}

// The Telegram message (HTML parse mode, plus plain-text fallback on entity parse errors)
export function buildPoolAlertMessage(notif, pool, rugInput) {
  return {
    text: alertLines(notif, pool, rugInput, escapeTgHtml, (mint) => `<code>${escapeTgHtml(mint)}</code>`).join("\n"),
    plainText: alertLines(notif, pool, rugInput, (s) => String(s ?? ""), (mint) => String(mint ?? "")).join("\n"),
    replyMarkup: { inline_keyboard: [[{ text: "Trade on Meteora", url: pool.url }]] },
  };
}

// The Discord message: { content, button }
export function buildDiscordAlertMessage(notif, pool, rugInput) {
  return {
    content: alertLines(notif, pool, rugInput, escapeDiscordMarkdown, (mint) => `\`${mint}\``).join("\n"),
    button: { label: "Trade on Meteora", url: pool.url },
  };
}

// ── Channels ──

// The channels that can send right now: switch on and valid credentials set. Each `send` resolves
// { ok: true } or { ok: false, error, retryAfterMs } and never rejects.
async function getAlertChannels() {
  const local = await extApi.storage.local.get([...TELEGRAM_KEYS, ...DISCORD_KEYS]);
  const tg = readTelegramSettings(local);
  const dc = readDiscordSettings(local);
  const channels = [];
  if (tg.enabled && isTelegramBotToken(tg.token) && isTelegramChatId(tg.chatId)) {
    channels.push({
      id: "telegram",
      errorType: MSG.TG_ERROR,
      async send(notif, pool, rugInput) {
        const { text, plainText, replyMarkup } = buildPoolAlertMessage(notif, pool, rugInput);
        let res;
        try {
          res = await sendTelegram(tg.token, tg.chatId, text, replyMarkup, plainText);
        } catch (e) {
          res = { ok: false, description: e.message };
        }
        if (res?.ok) return { ok: true };
        return {
          ok: false,
          error: res?.description || "Unknown Telegram Error",
          retryAfterMs: (Number(res?.parameters?.retry_after) || 0) * 1000,
        };
      },
    });
  }
  if (dc.enabled && isDiscordBotToken(dc.token) && isDiscordSnowflake(dc.userId)) {
    channels.push({
      id: "discord",
      errorType: MSG.DC_ERROR,
      send(notif, pool, rugInput) {
        const { content, button } = buildDiscordAlertMessage(notif, pool, rugInput);
        return sendDiscord(dc.token, dc.userId, content, button);
      },
    });
  }
  return channels;
}

// ── Delivery ──

// Adds the channels that delivered to the entry's `sent` (serialized + re-read first)
function markSent(mint, channelIds, poolType) {
  return updateWatchlist((list) => {
    const entry = list.find((n) => isSameMint(n?.mint, mint));
    if (!entry) return false;
    const prev = entry.sentForType && entry.sentForType !== poolType ? [] : (Array.isArray(entry.sent) ? entry.sent : []);
    entry.sent = [...new Set([...prev, ...channelIds])];
    entry.sentForType = poolType;
    return list;
  });
}

/**
 * Alerts one watchlist entry, and removes it from the watchlist only once the alert was delivered:
 * every active channel (Telegram, Discord) confirmed it, or none is on and the browser alert is all
 * there is. A channel that delivered is kept in the entry's `sent`, so a retry only goes to the
 * channels that failed. Resolves true when it alerted.
 */
async function alertWatchlistEntry(notif, pool, channels, rugInput) {
  const key = notif.mint.toLowerCase();
  // Checked and set before any await, so a second call for the same mint stops here
  if (alertsInFlight.has(key) || waitingForRetry(key)) return false;
  alertsInFlight.add(key);
  try {
    // Another scan may have alerted it meanwhile, or the user removed it or changed its target
    const current = (await readWatchlist()).find((n) => isSameMint(n?.mint, notif.mint));
    if (!current || !wantsType(current, pool.type)) return false;

    const sent = current.sentForType && current.sentForType !== pool.type
      ? []
      : (Array.isArray(current.sent) ? current.sent : []);
    const pending = channels.filter((c) => !sent.includes(c.id));
    if (pending.length) {
      await fillPoolParams(pool);
      const results = await Promise.all(pending.map(async (channel) => ({ channel, res: await channel.send(current, pool, rugInput) })));
      const failed = results.filter((r) => !r.res.ok);
      if (failed.length) {
        const delivered = results.filter((r) => r.res.ok).map((r) => r.channel.id);
        if (delivered.length) await markSent(notif.mint, delivered, pool.type);
        alertRetryAt.set(key, Date.now() + Math.max(ALERT_RETRY_MS, ...failed.map((r) => r.res.retryAfterMs || 0)));
        // One tab hears about it (retries run every ~55s): the one that set the entry, if still open
        for (const { channel, res } of failed) {
          await sendToWatchTab(current.tabId, {
            type: channel.errorType,
            source: "alert",
            error: `${res.error} (alert kept, will retry)`,
          });
        }
        return false;
      }
    }
    alertRetryAt.delete(key);

    // The browser alert: one MetAgent tab blinks its title
    const shownIn = await sendToWatchTab(current.tabId, {
      type: MSG.POOL_CREATED,
      mint: current.mint,
      poolType: pool.type,
      poolUrl: pool.url,
    });
    // With no channel on that is the only alert: with no MetAgent tab open it wasn't delivered, so
    // the entry stays and the next check (1-min alarm) tries again
    if (!channels.length && shownIn == null) return false;

    // Re-read and serialize before writing: another mint may be alerting concurrently, or the user
    // may have edited the watchlist meanwhile. Only this entry goes.
    await updateWatchlist((list) => list.filter((n) => !isSameMint(n?.mint, notif.mint)));
    return true;
  } finally {
    alertsInFlight.delete(key);
  }
}

/**
 * Checks a fresh final scan result against the watchlist. Final (Phase 2) data only: unlabelled
 * pools are verified there, and DAMM v1 / rejected ones are gone. Resolves true when it alerted.
 */
export async function alertFromPools(data) {
  if (!data?.tokenMint || !Array.isArray(data.allPairs) || data.allPairs.length === 0) return false;
  const notif = (await readWatchlist()).find((n) => isSameMint(n?.mint, data.tokenMint));
  if (!notif || !isPublicKey(notif.mint)) return false;
  const pool = findAlertPool(notif, data.allPairs);
  if (!pool) return false;
  const channels = await getAlertChannels();
  return alertWatchlistEntry(notif, pool, channels, { ...(data.rugTelemetry || {}) });
}

let checking = false;
// Watched tokens scanned at the same time. One scan takes ~1–3s, so one at a time made a long
// watchlist (20+ tokens) take longer than the 1-min alarm. More at once means bigger request bursts
// (DexScreener, Meteora); a host answering 429 is paused anyway (src/bg/http.js).
const WATCH_SCANS_AT_ONCE = 3;

// Which watched tokens need their own scan this minute (src/bg/newpools.js)
const feedTracker = createFeedTracker();

/**
 * The 1-min alarm (and CHECK_NOW): checks every watched token, so a token nobody has open still
 * alerts. First reads CoinGecko's shared list of new Meteora pools; a token is scanned on its own
 * only when it is in that list, the list can't vouch for it, or its last full scan is 10 min old.
 * Without the list (CoinGecko down) every token is scanned. The scan's result reaches
 * alertFromPools through onFreshPools, like a widget's.
 */
export async function checkWatchlist() {
  if (checking) return; // the alarm and CHECK_NOW can fire together
  checking = true;
  try {
    // A failed alert waits for its retry time: no lookups until then. Deduplicate by mint
    // (merging targets if listed twice, e.g. dlmm + damm -> all) and scope single-type scans.
    /** @type {Map<string, { mint: string, target: "all" | "dlmm" | "damm" }>} */
    const byMint = new Map();
    for (const notif of await readWatchlist()) {
      const mint = notif?.mint;
      if (!isPublicKey(mint) || waitingForRetry(mint)) continue;
      const key = mint.toLowerCase();
      const target = normalizeAlertTarget(notif.poolType);
      const prev = byMint.get(key);
      if (!prev) byMint.set(key, { mint, target });
      else if (prev.target !== target) prev.target = "all";
    }
    if (byMint.size === 0) return;
    const feed = await newMeteoraPools().catch(() => null);
    const entries = [...byMint.values()];
    const { scan } = feedTracker.plan(feed, entries.map((e) => e.mint), Date.now());
    const toScan = new Set(scan);
    await mapLimit(entries.filter((e) => toScan.has(e.mint)), WATCH_SCANS_AT_ONCE, async ({ mint, target }) => {
      const startedAt = Date.now();
      try {
        const data = await scanForWatchlist(mint, target);
        if (!data?.partial) feedTracker.scanned(mint, startedAt); // a partial scan is checked again next minute
      } catch (e) {
        console.warn("[MetAgent Background] Watchlist check failed for", mint, e?.message);
      }
    });
  } finally {
    checking = false;
  }
}

onFreshPools(alertFromPools);
