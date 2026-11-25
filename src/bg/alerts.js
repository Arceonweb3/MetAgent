/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: multi-chain watchlist alerts & Telegram
   One path: every fresh scan result across Meteora (Solana) and
   Delta Liquidity (Robinhood, Base, BNB Chain, Arc, Elysium) goes
   through alertFromPools. Watched entries are keyed by
   (chain, address); legacy `{ mint }` entries normalize to Solana
   on read. Disabled chains are paused without removing their entries.
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, MSG, TELEGRAM_KEYS, DISCORD_KEYS,
  readTelegramSettings, readDiscordSettings, isSameTokenEntry,
  isTelegramBotToken, isTelegramChatId, isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import {
  getChain, normalizeChainSlug, isEvmChain,
  sanitizeEnabledChains, isChainEnabled,
  METEORA_APP_ORIGIN, DELTA_APP_ORIGIN, meteoraPoolUrl, deltaPoolUrl,
} from "../shared/chains.js";
import { isEvmAddress } from "../shared/evm.js";
import {
  isValidTokenAddr, isShownPool, isTrustedQuotePool, classifyPoolType,
  normalizeAlertTarget, poolDisplayName,
} from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";
import { TIMEOUTS, postJson, mapLimit } from "./http.js";
import { createCache } from "./cache.js";
import { sendToWatchTab } from "./tabs.js";
import { num, meteoraData } from "./parse.js";
import { datapiPool, getPools, onFreshPools } from "./pools.js";
import { escapeDiscordMarkdown, sendDiscord } from "./discord.js";

// `(chain:address)` keys whose alert is being delivered right now
const alertsInFlight = new Set();
// `(chain:address)` -> time before which a failed alert is not retried (bounded)
const alertRetryAt = createCache({ max: 500 });
const ALERT_RETRY_MS = 55 * 1000; // just under the 1-min alarm, so every alarm run retries once

const entryAddr = (n) => (typeof n?.address === "string" && n.address ? n.address : (typeof n?.mint === "string" ? n.mint : ""));
const entryChain = (n) => {
  if (!n) return null;
  if (n.chain != null && n.chain !== "") return normalizeChainSlug(n.chain);
  const addr = entryAddr(n);
  return addr && !isEvmAddress(addr) ? "solana" : null;
};
const entryKey = (chain, addr) => `${String(chain || "solana").toLowerCase()}:${String(addr || "").toLowerCase()}`;
const waitingForRetry = (key) => (alertRetryAt.get(key) || 0) > Date.now();

async function readWatchlist() {
  const res = await extApi.storage.local.get([KEYS.watchlist]);
  const list = res?.[KEYS.watchlist];
  return Array.isArray(list) ? list : [];
}

async function readEnabledChains() {
  try {
    const res = await extApi.storage.local.get([KEYS.enabledChains]);
    return sanitizeEnabledChains(res?.[KEYS.enabledChains]);
  } catch {
    return sanitizeEnabledChains(null);
  }
}

// Serializes background watchlist read-modify-write mutations so concurrent alert deliveries
// (WATCH_SCANS_AT_ONCE = 3) never overwrite each other's removals or `sent` updates.
let watchlistQueue = Promise.resolve();
function updateWatchlist(mutate) {
  const run = watchlistQueue.then(async () => {
    const list = await readWatchlist();
    const next = mutate(list);
    if (next === false) return;
    await extApi.storage.local.set({ [KEYS.watchlist]: next ?? list });
  });
  watchlistQueue = run.catch(() => {});
  return run;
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

// Escapes the characters Telegram's legacy Markdown treats as formatting
function escapeTgMarkdown(text) {
  return String(text ?? "").replace(/([_*`\[])/g, "\\$1");
}

/**
 * Sends a legacy-Markdown message. Resolves Telegram's answer ({ ok, description, parameters }) or null.
 * @param {string} token
 * @param {string} chatId
 * @param {string} text
 * @param {Record<string, any> | null} [replyMarkup]
 */
function sendTelegram(token, chatId, text, replyMarkup = null) {
  if (!isTelegramBotToken(token)) return Promise.resolve({ ok: false, description: "Invalid Telegram bot token" });
  if (!isTelegramChatId(chatId)) return Promise.resolve({ ok: false, description: "Invalid Telegram chat ID" });
  /** @type {Record<string, any>} */
  const payload = { chat_id: chatId, text, parse_mode: "Markdown", disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return postJson(`https://api.telegram.org/bot${token}/sendMessage`, payload, { timeout: TIMEOUTS.telegram });
}

// The Test button in the alerts window. Resolves { ok: true } or { ok: false, error }.
export async function sendTestAlert(token, chatId) {
  const text = "✅ *MetAgent test alert*\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora or Delta pool.";
  const markup = {
    inline_keyboard: [[
      { text: "Trade on Meteora", url: METEORA_APP_ORIGIN },
      { text: "Open on Delta", url: `${DELTA_APP_ORIGIN}/pools` },
    ]],
  };
  try {
    const res = await sendTelegram(token, chatId, text, markup);
    return res?.ok ? { ok: true } : { ok: false, error: res?.description || "Unknown Telegram Error" };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ── Alert content ──

const TARGET_TO_TYPE = Object.freeze({
  dlmm: "DLMM",
  damm: "DAMM v2",
  v4: "Uniswap V4",
  v3: "Uniswap V3",
});

// Whether a watchlist entry's target ("all" | "dlmm" | "damm" | "v4" | "v3") covers a pool type
const wantsType = (notif, type) => {
  const target = normalizeAlertTarget(notif.poolType);
  return target === "all" || type === TARGET_TO_TYPE[target];
};

/**
 * The pool that should alert this watchlist entry, from a scan's pools, or null.
 * Only pools paired with a trusted quote on the entry's chain count.
 * @param {any} notif
 * @param {any[]} pairs
 * @param {string | null} [chainSlug]
 */
export function findAlertPool(notif, pairs, chainSlug = null) {
  const addr = entryAddr(notif);
  if (!addr) return null;
  const notifChain = normalizeChainSlug(chainSlug || notif?.chain) || (isEvmAddress(addr) ? null : "solana");
  for (const p of pairs || []) {
    if (!isShownPool(p)) continue;
    const pairChain = normalizeChainSlug(p.chainId || p.chain);
    if (notifChain && pairChain && pairChain !== notifChain) continue;
    if (!isTrustedQuotePool(p, addr)) continue;
    const type = classifyPoolType(p);
    if (!type || !wantsType(notif, type)) continue;
    const chain = pairChain || notifChain || "solana";
    const chainObj = getChain(chain);
    if (chainObj?.venue === "delta") {
      const delta = p._deltaData || p._venueData;
      return {
        chain,
        venue: "delta",
        address: p.pairAddress,
        name: poolDisplayName(p, "Token", chainObj.nativeSymbol || "ETH"),
        type,
        feeTierPct: num(delta?.feeTierPct),
        tickSpacing: num(delta?.tickSpacing),
        awaitingDexListing: !!(p.awaitingDexListing || delta?.awaitingDexListing),
        url: deltaPoolUrl(chain, addr, p.pairAddress, type),
      };
    }
    return {
      chain: "solana",
      venue: "meteora",
      address: p.pairAddress,
      name: poolDisplayName(p, "Token", "SOL"),
      type,
      binStep: type === "DLMM" ? num(p._meteoraData?.binStep) : null,
      baseFeePct: num(p._meteoraData?.baseFeePct),
      url: meteoraPoolUrl(type, p.pairAddress),
    };
  }
  return null;
}

// Meteora: "Bin Step: 80 · Base Fee: 1%" (DLMM) or "Base Fee: 0.25%" (DAMM v2)
// Delta:   "Fee Tier: 1% · Tick Spacing: 200"
export function formatAlertPoolParams(pool) {
  if (!pool) return "";
  const parts = [];
  const isDelta = pool.venue === "delta" || pool.type === "Uniswap V4" || pool.type === "Uniswap V3";
  if (isDelta) {
    const fee = num(pool.feeTierPct);
    if (fee != null) parts.push(`Fee Tier: ${Number(fee.toFixed(4))}%`);
    const ts = num(pool.tickSpacing);
    if (ts != null) parts.push(`Tick Spacing: ${Math.round(ts)}`);
    return parts.join(" · ");
  }
  const binStep = num(pool.binStep);
  if (pool.type === "DLMM" && binStep != null) {
    parts.push(`Bin Step: ${Math.round(binStep)}`);
  }
  const baseFee = num(pool.baseFeePct);
  if (baseFee != null) {
    parts.push(`Base Fee: ${Number(baseFee.toFixed(4))}%`);
  }
  return parts.join(" · ");
}

// Fills a missing Meteora bin step / base fee from the pool's details
async function fillPoolParams(pool) {
  if (pool.venue === "delta" || (pool.type !== "DLMM" && pool.type !== "DAMM v2")) return;
  const isDlmm = pool.type === "DLMM";
  const missing = pool.baseFeePct == null || (isDlmm && pool.binStep == null);
  if (!missing || !isPublicKey(pool.address)) return;
  const info = await datapiPool(pool.type, pool.address, { timeout: TIMEOUTS.alertPoolDetail }).catch(() => null);
  if (!info) return;
  const details = meteoraData(info, pool.type);
  if (isDlmm && pool.binStep == null) pool.binStep = details.binStep;
  if (pool.baseFeePct == null) pool.baseFeePct = details.baseFeePct;
}

// The alert's lines, with token-chosen text passed through `esc` (each channel's own Markdown).
function alertLines(notif, pool, rugInput, esc) {
  const addr = entryAddr(notif);
  const chain = normalizeChainSlug(pool?.chain || entryChain(notif)) || (isEvmAddress(addr) ? "base" : "solana");
  const chainObj = getChain(chain);
  const isDelta = chainObj?.venue === "delta" || isEvmChain(chain);

  const rug = evaluateTokenRugRisk({ ...rugInput, chain, address: addr, mint: addr });
  let rugLine = rug.metrics?.source === "onchain-fallback"
    ? "🛡️ Rug Check: Basic RPC OK (GoPlus unavailable)"
    : "🛡️ Rug Check: Safe";
  if (rug.status === "danger") {
    rugLine = `🚨 HIGH RISK: ${esc(rug.hardFlags.map((f) => f.short).join(" · "))}`;
  } else if (rug.status === "caution") {
    rugLine = `⚠️ Caution: ${esc(rug.cautionFlags.map((f) => f.short).join(" · "))}`;
  } else if (rug.status === "unknown") {
    rugLine = isDelta
      ? "❔ Rug Check: not run (contract audit unavailable)"
      : "❔ Rug Check: not run (on-chain data unavailable)";
  }

  // Not bold: legacy Markdown ignores escapes inside *…*, so token-chosen text stays outside entities
  const chainLabel = chainObj?.name || (isDelta ? "EVM" : "Solana");
  const symbol = notif.symbol ? `$${esc(String(notif.symbol).toUpperCase())} · ` : "";
  const preDex = pool.awaitingDexListing ? " (on-chain, pre-DexScreener)" : "";
  const params = formatAlertPoolParams(pool);
  const lines = [`🚨 [${esc(chainLabel)}] ${symbol}new ${pool.type} pool · ${esc(pool.name || (isDelta ? "Delta Pool" : "Meteora Pool"))}${preDex}`];
  if (params) lines.push(`⚙️ ${esc(params)}`);
  lines.push(rugLine);
  lines.push(`\`${addr}\``); // a checked public address: safe inside code
  return lines;
}

function actionLabelFor(pool) {
  return (pool?.venue === "delta" || isEvmChain(pool?.chain) || pool?.type === "Uniswap V4" || pool?.type === "Uniswap V3")
    ? "Open on Delta"
    : "Trade on Meteora";
}

// The Telegram message (legacy Markdown)
export function buildPoolAlertMessage(notif, pool, rugInput) {
  return {
    text: alertLines(notif, pool, rugInput, escapeTgMarkdown).join("\n"),
    replyMarkup: { inline_keyboard: [[{ text: actionLabelFor(pool), url: pool.url }]] },
  };
}

// The Discord message: { content, button }
export function buildDiscordAlertMessage(notif, pool, rugInput) {
  return {
    content: alertLines(notif, pool, rugInput, escapeDiscordMarkdown).join("\n"),
    button: { label: actionLabelFor(pool), url: pool.url },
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
        const { text, replyMarkup } = buildPoolAlertMessage(notif, pool, rugInput);
        let res;
        try {
          res = await sendTelegram(tg.token, tg.chatId, text, replyMarkup);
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
function markSent(chain, address, channelIds) {
  return updateWatchlist((list) => {
    const entry = list.find((n) => isSameTokenEntry(n, address, chain));
    if (!entry) return false;
    entry.sent = [...new Set([...(Array.isArray(entry.sent) ? entry.sent : []), ...channelIds])];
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
  const addr = entryAddr(notif);
  const chain = entryChain(notif) || normalizeChainSlug(pool.chain) || "solana";
  const key = entryKey(chain, addr);
  // Checked and set before any await, so a second call for the same (chain, address) stops here
  if (alertsInFlight.has(key) || waitingForRetry(key)) return false;
  alertsInFlight.add(key);
  try {
    // Another scan may have alerted it meanwhile, or the user removed it or changed its target
    const current = (await readWatchlist()).find((n) => isSameTokenEntry(n, addr, chain));
    if (!current || !wantsType(current, pool.type)) return false;

    const sent = Array.isArray(current.sent) ? current.sent : [];
    const pending = channels.filter((c) => !sent.includes(c.id));
    if (pending.length) {
      await fillPoolParams(pool);
      const results = await Promise.all(pending.map(async (channel) => ({ channel, res: await channel.send(current, pool, rugInput) })));
      const failed = results.filter((r) => !r.res.ok);
      if (failed.length) {
        const delivered = results.filter((r) => r.res.ok).map((r) => r.channel.id);
        if (delivered.length) await markSent(chain, addr, delivered);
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
      chain,
      address: addr,
      mint: addr,
      poolType: pool.type,
      poolUrl: pool.url,
    });
    // With no channel on that is the only alert: with no MetAgent tab open it wasn't delivered, so
    // the entry stays and the next check (1-min alarm) tries again
    if (!channels.length && shownIn == null) return false;

    // Re-read and serialize before writing: another entry may be alerting concurrently, or the user
    // may have edited the watchlist meanwhile. Only this (chain, address) entry goes.
    await updateWatchlist((list) => list.filter((n) => !isSameTokenEntry(n, addr, chain)));
    return true;
  } finally {
    alertsInFlight.delete(key);
  }
}

/**
 * Checks a fresh final scan result (Meteora or Delta) against the watchlist.
 * Final (Phase 2) data only. Respects the chain allowlist. Resolves true when it alerted.
 */
export async function alertFromPools(data) {
  const addr = data?.tokenAddress || data?.tokenMint;
  const chain = normalizeChainSlug(data?.chain) || (addr && !isEvmAddress(addr) ? "solana" : null);
  if (!addr || !chain || !Array.isArray(data.allPairs) || data.allPairs.length === 0) return false;
  const enabledChains = await readEnabledChains();
  if (!isChainEnabled(chain, enabledChains)) return false;

  const notif = (await readWatchlist()).find((n) => isSameTokenEntry(n, addr, chain));
  if (!notif || !isValidTokenAddr(entryAddr(notif), chain)) return false;
  const pool = findAlertPool(notif, data.allPairs, chain);
  if (!pool) return false;
  const channels = await getAlertChannels();
  return alertWatchlistEntry(notif, pool, channels, { ...(data.rugTelemetry || {}) });
}

let checking = false;
// Watched tokens scanned at the same time across all enabled chains.
const WATCH_SCANS_AT_ONCE = 3;

// Round-robin interleave items by chain so multi-chain watchlists stagger RPC bursts across chains.
function interleaveByChain(items) {
  /** @type {Map<string, Array<{ chain: string, address: string }>>} */
  const buckets = new Map();
  for (const item of items) {
    let bucket = buckets.get(item.chain);
    if (!bucket) {
      bucket = [];
      buckets.set(item.chain, bucket);
    }
    bucket.push(item);
  }
  const ordered = [];
  const lists = [...buckets.values()];
  let depth = 0;
  while (ordered.length < items.length) {
    for (const list of lists) {
      if (depth < list.length) ordered.push(list[depth]);
    }
    depth++;
  }
  return ordered;
}

/**
 * The 1-min alarm (and CHECK_NOW): scans every watched token on enabled chains, batched and
 * staggered per chain. Watchlist entries for disabled chains are skipped without being removed.
 * Results reach alertFromPools through onFreshPools, like a widget's scan.
 */
export async function checkWatchlist() {
  if (checking) return; // the alarm and CHECK_NOW can fire together
  checking = true;
  try {
    const [rawList, enabledChains] = await Promise.all([readWatchlist(), readEnabledChains()]);
    const seen = new Set();
    /** @type {Array<{ chain: string, address: string }>} */
    const eligible = [];
    for (const notif of rawList) {
      const address = entryAddr(notif);
      const chain = entryChain(notif);
      if (!address || !chain || !isChainEnabled(chain, enabledChains) || !isValidTokenAddr(address, chain)) continue;
      const key = entryKey(chain, address);
      if (seen.has(key) || waitingForRetry(key)) continue;
      seen.add(key);
      eligible.push({ chain, address });
    }
    const queue = interleaveByChain(eligible);
    await mapLimit(queue, WATCH_SCANS_AT_ONCE, (item) =>
      getPools(item.address, {
        chain: item.chain,
        addressKind: item.chain === "solana" ? "mint" : "token",
        enabledChains,
      }).catch((e) =>
        console.warn("[MetAgent Background] Watchlist check failed for", item.chain, item.address, e?.message))
    );
  } finally {
    checking = false;
  }
}

onFreshPools(alertFromPools);
