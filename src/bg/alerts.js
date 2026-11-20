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

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};

  // Mints (lowercased) whose alert is being delivered right now
  const alertsInFlight = new Set();
  // Mint (lowercased) -> time before which a failed Telegram alert is not retried
  const alertRetryAt = new Map();
  const ALERT_RETRY_MS = 55 * 1000; // just under the 1-min alarm, so every alarm run retries once

  const sameMint = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
  const waitingForRetry = (mint) => (alertRetryAt.get(mint.toLowerCase()) || 0) > Date.now();

  async function readWatchlist() {
    const res = await M.extApi.storage.local.get([M.KEYS.watchlist]);
    const list = res?.[M.KEYS.watchlist];
    return Array.isArray(list) ? list : [];
  }

  // Older versions also wrote the Telegram settings to storage.sync (browser account sync).
  // Delete that copy; keep its values locally first where this browser has none of its own.
  // background.js runs it at start-up.
  bg.dropSyncedTelegramSettings = async function() {
    const api = M.extApi;
    const keys = [...M.TELEGRAM_KEYS];
    try {
      const synced = await api.storage.sync.get(keys);
      if (!keys.some((k) => k in synced)) return;
      const local = await api.storage.local.get(keys);
      const missing = Object.fromEntries(keys.filter((k) => k in synced && !(k in local)).map((k) => [k, synced[k]]));
      if (Object.keys(missing).length) await api.storage.local.set(missing);
      await api.storage.sync.remove(keys);
    } catch (e) {
      console.warn("[MetAgent] Could not remove the old synced Telegram settings:", e?.message || e);
    }
  };

  // ── Telegram ──

  // Escapes the characters Telegram's legacy Markdown treats as formatting
  bg.escapeTgMarkdown = function(text) {
    return String(text ?? "").replace(/([_*`\[])/g, "\\$1");
  };

  // Sends a legacy-Markdown message. Resolves Telegram's answer ({ ok, description, parameters }) or null.
  bg.sendTelegram = function(token, chatId, text, replyMarkup = null) {
    const payload = { chat_id: chatId, text, parse_mode: "Markdown", disable_web_page_preview: true };
    if (replyMarkup) payload.reply_markup = replyMarkup;
    return bg.postJson(`https://api.telegram.org/bot${token}/sendMessage`, payload, { timeout: bg.TIMEOUTS.telegram });
  };

  // The Test button in the alerts window. Resolves { ok: true } or { ok: false, error }.
  bg.sendTestAlert = async function(token, chatId) {
    const text = "✅ *MetAgent test alert*\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
    const markup = { inline_keyboard: [[{ text: "Trade on Meteora", url: "https://app.meteora.ag" }]] };
    try {
      const res = await bg.sendTelegram(token, chatId, text, markup);
      return res?.ok ? { ok: true } : { ok: false, error: res?.description || "Unknown Telegram Error" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  };

  // ── Alert content ──

  // Whether a watchlist entry's target ("all" | "dlmm" | "damm") covers a pool type ("DLMM" | "DAMM v2")
  const wantsType = (notif, type) => {
    const target = M.normalizeAlertTarget(notif.poolType);
    return target === "all" || type === (target === "dlmm" ? "DLMM" : "DAMM v2");
  };

  // The pool that should alert this watchlist entry, from a scan's pools, or null.
  // Only pools paired with a trusted quote (SOL, USDC, …) count: the window hides the others by default
  // ("Verified quotes only") and offers "Notify me" as if they didn't exist, so they must not alert either.
  bg.findAlertPool = function(notif, pairs) {
    if (!notif?.mint) return null;
    for (const p of pairs || []) {
      if (!M.isShownPool(p) || !M.isTrustedQuotePool(p, notif.mint)) continue;
      const type = M.classifyPoolType(p);
      if (!wantsType(notif, type)) continue;
      return {
        address: p.pairAddress,
        name: M.poolDisplayName(p, "Token", "SOL"),
        type,
        binStep: type === "DLMM" ? bg.num(p._meteoraData?.binStep) : null,
        baseFeePct: bg.num(p._meteoraData?.baseFeePct),
        url: M.meteoraPoolUrl(type, p.pairAddress),
      };
    }
    return null;
  };

  // "Bin Step: 80 · Base Fee: 1%" (DLMM) or "Base Fee: 0.25%"
  bg.formatAlertPoolParams = function(pool) {
    if (!pool) return "";
    const parts = [];
    if (pool.type === "DLMM" && Number.isFinite(bg.num(pool.binStep))) {
      parts.push(`Bin Step: ${Math.round(bg.num(pool.binStep))}`);
    }
    if (Number.isFinite(bg.num(pool.baseFeePct))) {
      parts.push(`Base Fee: ${Number(bg.num(pool.baseFeePct).toFixed(4))}%`);
    }
    return parts.join(" · ");
  };

  // Fills a missing bin step / base fee from the pool's details (shown in the Telegram message)
  async function fillPoolParams(pool) {
    const isDlmm = pool.type === "DLMM";
    const missing = pool.baseFeePct == null || (isDlmm && pool.binStep == null);
    if (!missing || !M.solana.isPublicKey(pool.address)) return;
    const info = await bg.datapiPool(pool.type, pool.address, { timeout: bg.TIMEOUTS.alertPoolDetail }).catch(() => null);
    if (!info) return;
    const details = bg.meteoraData(info, pool.type);
    if (isDlmm && pool.binStep == null) pool.binStep = details.binStep;
    if (pool.baseFeePct == null) pool.baseFeePct = details.baseFeePct;
  }

  // The alert's lines, with token-chosen text passed through `esc` (each channel's own Markdown).
  // rugInput: MetAgent.evaluateTokenRugRisk input without `mint`.
  function alertLines(notif, pool, rugInput, esc) {
    const rug = M.evaluateTokenRugRisk({ ...rugInput, mint: notif.mint });
    let rugLine = "🛡️ Rug Check: Safe";
    if (rug.status === "danger") {
      rugLine = `🚨 HIGH RISK: ${esc(rug.hardFlags.map((f) => f.short).join(" · "))}`;
    } else if (rug.status === "caution") {
      rugLine = `⚠️ Caution: ${esc(rug.cautionFlags.map((f) => f.short).join(" · "))}`;
    } else if (rug.status === "unknown") {
      rugLine = "❔ Rug Check: not run (on-chain data unavailable)";
    }

    // Not bold: legacy Markdown ignores escapes inside *…*, so token-chosen text stays outside entities
    const symbol = notif.symbol ? `$${esc(String(notif.symbol).toUpperCase())} · ` : "";
    const params = bg.formatAlertPoolParams(pool);
    const lines = [`🚨 ${symbol}new ${pool.type} pool · ${esc(pool.name || "Meteora Pool")}`];
    if (params) lines.push(`⚙️ ${esc(params)}`);
    lines.push(rugLine);
    lines.push(`\`${notif.mint}\``); // a checked public key: safe inside code
    return lines;
  }

  // The Telegram message (legacy Markdown)
  bg.buildPoolAlertMessage = function(notif, pool, rugInput) {
    return {
      text: alertLines(notif, pool, rugInput, bg.escapeTgMarkdown).join("\n"),
      replyMarkup: { inline_keyboard: [[{ text: "Trade on Meteora", url: pool.url }]] },
    };
  };

  // The Discord message: { content, button }
  bg.buildDiscordAlertMessage = function(notif, pool, rugInput) {
    return {
      content: alertLines(notif, pool, rugInput, bg.escapeDiscordMarkdown).join("\n"),
      button: { label: "Trade on Meteora", url: pool.url },
    };
  };

  // ── Channels ──

  // The channels that can send right now: switch on and credentials set. Each `send` resolves
  // { ok: true } or { ok: false, error, retryAfterMs } and never rejects.
  async function getAlertChannels() {
    const local = await M.extApi.storage.local.get([...M.TELEGRAM_KEYS, ...M.DISCORD_KEYS]);
    const tg = M.readTelegramSettings(local);
    const dc = M.readDiscordSettings(local);
    const channels = [];
    if (tg.enabled && tg.token && tg.chatId) {
      channels.push({
        id: "telegram",
        errorType: M.MSG.TG_ERROR,
        async send(notif, pool, rugInput) {
          const { text, replyMarkup } = bg.buildPoolAlertMessage(notif, pool, rugInput);
          let res;
          try {
            res = await bg.sendTelegram(tg.token, tg.chatId, text, replyMarkup);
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
    if (dc.enabled && M.isDiscordBotToken(dc.token) && M.isDiscordSnowflake(dc.userId)) {
      channels.push({
        id: "discord",
        errorType: M.MSG.DC_ERROR,
        send(notif, pool, rugInput) {
          const { content, button } = bg.buildDiscordAlertMessage(notif, pool, rugInput);
          return bg.sendDiscord(dc.token, dc.userId, content, button);
        },
      });
    }
    return channels;
  }

  // ── Delivery ──

  // Adds the channels that delivered to the entry's `sent` (re-read first: the user may have changed the list)
  async function markSent(mint, channelIds) {
    const list = await readWatchlist();
    const entry = list.find((n) => sameMint(n?.mint, mint));
    if (!entry) return;
    entry.sent = [...new Set([...(Array.isArray(entry.sent) ? entry.sent : []), ...channelIds])];
    await M.extApi.storage.local.set({ [M.KEYS.watchlist]: list });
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
      const current = (await readWatchlist()).find((n) => sameMint(n?.mint, notif.mint));
      if (!current || !wantsType(current, pool.type)) return false;

      const sent = Array.isArray(current.sent) ? current.sent : [];
      const pending = channels.filter((c) => !sent.includes(c.id));
      if (pending.length) {
        await fillPoolParams(pool);
        const results = await Promise.all(pending.map(async (channel) => ({ channel, res: await channel.send(current, pool, rugInput) })));
        const failed = results.filter((r) => !r.res.ok);
        if (failed.length) {
          const delivered = results.filter((r) => r.res.ok).map((r) => r.channel.id);
          if (delivered.length) await markSent(notif.mint, delivered);
          alertRetryAt.set(key, Date.now() + Math.max(ALERT_RETRY_MS, ...failed.map((r) => r.res.retryAfterMs || 0)));
          // One tab hears about it (retries run every ~55s): the one that set the entry, if still open
          for (const { channel, res } of failed) {
            await bg.sendToWatchTab(current.tabId, {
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
      const shownIn = await bg.sendToWatchTab(current.tabId, {
        type: M.MSG.POOL_CREATED,
        mint: current.mint,
        poolType: pool.type,
        poolUrl: pool.url,
      });
      // With no channel on that is the only alert: with no MetAgent tab open it wasn't delivered, so
      // the entry stays and the next check (1-min alarm) tries again
      if (!channels.length && shownIn == null) return false;

      // Re-read before writing: the user may have changed the watchlist meanwhile. Only this entry goes.
      const remaining = (await readWatchlist()).filter((n) => !sameMint(n?.mint, notif.mint));
      await M.extApi.storage.local.set({ [M.KEYS.watchlist]: remaining });
      return true;
    } finally {
      alertsInFlight.delete(key);
    }
  }

  /**
   * Checks a fresh final scan result against the watchlist. Final (Phase 2) data only: unlabelled
   * pools are verified there, and DAMM v1 / rejected ones are gone. Resolves true when it alerted.
   */
  bg.alertFromPools = async function(data) {
    if (!data?.tokenMint || !Array.isArray(data.allPairs) || data.allPairs.length === 0) return false;
    const notif = (await readWatchlist()).find((n) => sameMint(n?.mint, data.tokenMint));
    if (!notif || !M.solana.isPublicKey(notif.mint)) return false;
    const pool = bg.findAlertPool(notif, data.allPairs);
    if (!pool) return false;
    const channels = await getAlertChannels();
    return alertWatchlistEntry(notif, pool, channels, { ...(data.rugTelemetry || {}) });
  };

  let checking = false;
  // Watched tokens scanned at the same time. One scan takes ~1–3s, so one at a time made a long
  // watchlist (20+ tokens) take longer than the 1-min alarm. More at once means bigger request bursts
  // (DexScreener, Meteora); a host answering 429 is paused anyway (src/bg/http.js).
  const WATCH_SCANS_AT_ONCE = 3;

  /**
   * The 1-min alarm (and CHECK_NOW): scans every watched token, so a token nobody has open still
   * alerts. The scan's result reaches alertFromPools through bg.onFreshPools, like a widget's.
   */
  bg.checkWatchlist = async function() {
    if (checking) return; // the alarm and CHECK_NOW can fire together
    checking = true;
    try {
      // A failed Telegram alert waits for its retry time: no lookups until then. (A token listed twice
      // joins its running scan in bg.getPools, so it is still asked once.)
      const queue = (await readWatchlist()).map((notif) => notif?.mint)
        .filter((mint) => M.solana.isPublicKey(mint) && !waitingForRetry(mint));
      const worker = async () => {
        while (queue.length) {
          const mint = queue.shift();
          await bg.getPools(mint, { addressKind: "mint" }).catch((e) =>
            console.warn("[MetAgent Background] Watchlist check failed for", mint, e?.message));
        }
      };
      await Promise.all(Array.from({ length: Math.min(WATCH_SCANS_AT_ONCE, queue.length) }, worker));
    } finally {
      checking = false;
    }
  };

  bg.onFreshPools(bg.alertFromPools);
})();
