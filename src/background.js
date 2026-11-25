/* ──────────────────────────────────────────────────────────────
   MetAgent — Background (service worker in Chromium, background
   page in Firefox)
   Makes every cross-origin request, so page CSPs (e.g. pump.fun)
   never block MetAgent. This file only wires things up: the
   message router (with chain + allowlist validation), the toolbar
   click and the watchlist alarm. Bundled to dist/background.js.
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, MSG, LP_BINS_MAX_WIDTH, LP_BINS_MAX_ID, isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake,
} from "./shared/protocol.js";
import {
  EVM_CHAIN_SLUGS, normalizeChainSlug, isEvmChain, sanitizeEnabledChains, isChainEnabled,
} from "./shared/chains.js";
import { ZERO_ADDRESS, isEvmAddress, isV4PoolId } from "./shared/evm.js";
import { isAddressLike } from "./shared/pools.js";
import { isPublicKey } from "./shared/solana.js";
import { dropRpcOrigin } from "./bg/http.js";
import { sendToTab } from "./bg/tabs.js";
import { servePools, discoverOnChainPools, fetchOnChainTokenSecurity } from "./bg/pools.js";
import { sendDiscordTest } from "./bg/discord.js";
import { checkWatchlist, sendTestAlert, dropSyncedTelegramSettings } from "./bg/alerts.js";
import { walletBalance, quickFillPoolInfo, evmWalletBalance, evmTokenMeta } from "./bg/quickfill.js";
import { parseWalletLpRequest, walletLpHistory, walletOpenPositions, walletConfig } from "./bg/wallet.js";
import { lpStrategies } from "./bg/strategy.js";
import { lpBins } from "./bg/bins.js";

const ALARM = "pool_notifier";

// Test hooks exposed on self.MetAgent.bg for E2E tests (scanner.spec.js, wallet.spec.js)
const bg = {
  checkWatchlist,
  walletLpHistory,
  walletOpenPositions,
  discoverOnChainPools,
  fetchOnChainTokenSecurity,
  get WALLET_LP_SCAN_PAGES() { return walletConfig.scanPages; },
  set WALLET_LP_SCAN_PAGES(v) { walletConfig.scanPages = v; },
  get WALLET_LP_REQUESTS_PER_REPLY() { return walletConfig.requestsPerReply; },
  set WALLET_LP_REQUESTS_PER_REPLY(v) { walletConfig.requestsPerReply = v; },
  get WALLET_LP_SUMMARY_REQUESTS() { return walletConfig.summaryRequests; },
  set WALLET_LP_SUMMARY_REQUESTS(v) { walletConfig.summaryRequests = v; },
  get WALLET_LP_OPEN_CONCURRENCY() { return walletConfig.openConcurrency; },
  set WALLET_LP_OPEN_CONCURRENCY(v) { walletConfig.openConcurrency = v; },
};
globalThis.MetAgent = { MSG, bg };

// Session rules end with the browser session: added again on every start (replaces its own copy)
dropRpcOrigin();

function readEnabledChains() {
  try {
    const req = extApi?.storage?.local?.get?.([KEYS.enabledChains]);
    if (req && typeof req.then === "function") {
      return Promise.resolve(req).then(
        (res) => sanitizeEnabledChains(res?.[KEYS.enabledChains]),
        () => sanitizeEnabledChains(null)
      );
    }
  } catch {}
  return Promise.resolve(sanitizeEnabledChains(null));
}

// ── Message router ──
// Each handler returns the reply: a value, a Promise of one, or undefined for no reply.
const handlers = new Map([
  [MSG.PING, () => ({ alive: true })],

  [MSG.GET_TAB_ID, (_, sender) => ({ tabId: sender.tab?.id })],

  [MSG.CHECK_NOW, () => {
    bg.checkWatchlist();
  }],

  [MSG.FETCH_POOLS, (msg, sender) => {
    const hasExplicitChain = msg.chain != null && msg.chain !== "";
    /** @type {string | null} */
    let chain = hasExplicitChain ? normalizeChainSlug(msg.chain) : null;
    if (hasExplicitChain && !chain) {
      return { success: false, error: "Unsupported chain" };
    }
    if (!chain) {
      if (isAddressLike(msg.address, "solana")) chain = "solana";
      else if (isEvmAddress(msg.address) || isV4PoolId(msg.address)) chain = null;
      else {
        console.warn("[MetAgent Background] Rejected address:", JSON.stringify(msg.address), "from", sender.tab?.url || sender.url);
        return { success: false, error: "Invalid token address" };
      }
    } else if (!isAddressLike(msg.address, chain)) {
      console.warn("[MetAgent Background] Rejected address:", JSON.stringify(msg.address), "for chain", chain, "from", sender.tab?.url || sender.url);
      return { success: false, error: "Invalid token address" };
    }

    return readEnabledChains().then((enabledChains) => {
      if (chain) {
        if (!isChainEnabled(chain, enabledChains)) {
          return { success: false, error: "Chain disabled" };
        }
      } else if (!EVM_CHAIN_SLUGS.some((slug) => isChainEnabled(slug, enabledChains))) {
        return { success: false, error: "Chain disabled" };
      }
      return servePools(msg.address, {
        chain,
        addressKind: typeof msg.addressKind === "string" ? msg.addressKind : "unknown",
        fast: msg.fast !== false,
        tabId: sender.tab?.id,
        enabledChains,
      });
    });
  }],

  [MSG.WALLET_BALANCE, (msg) => {
    const hasChain = msg.chain != null && msg.chain !== "";
    const chain = hasChain ? normalizeChainSlug(msg.chain) : "solana";
    if (!chain) return { success: false, error: "Unsupported chain" };

    const unavailable = { success: false, error: "RPC unavailable" };
    if (isEvmChain(chain)) {
      const token = msg.token || ZERO_ADDRESS;
      if (!isEvmAddress(msg.wallet) || (token.toLowerCase() !== ZERO_ADDRESS && !isEvmAddress(token))) {
        return { success: false, error: "Invalid address" };
      }
      return readEnabledChains().then((enabledChains) => {
        if (!isChainEnabled(chain, enabledChains)) return { success: false, error: "Chain disabled" };
        return evmWalletBalance(chain, msg.wallet, token).then(
          (balance) => (balance ? { success: true, ...balance } : unavailable),
          () => unavailable
        );
      });
    }

    if (!isPublicKey(msg.wallet) || !isPublicKey(msg.mint)) {
      return { success: false, error: "Invalid address" };
    }
    return walletBalance(msg.wallet, msg.mint).then(
      (balance) => (balance ? { success: true, ...balance } : unavailable),
      () => unavailable
    );
  }],

  [MSG.TOKEN_META, (msg) => {
    const chain = normalizeChainSlug(msg.chain);
    if (!chain || !isEvmChain(chain) || !isEvmAddress(msg.token)) {
      return { success: false, error: "Invalid token" };
    }
    return readEnabledChains().then((enabledChains) => {
      if (!isChainEnabled(chain, enabledChains)) return { success: false, error: "Chain disabled" };
      return evmTokenMeta(chain, msg.token).then(
        (data) => (data ? { success: true, data } : { success: false, error: "Token metadata unavailable" }),
        () => ({ success: false, error: "Token metadata unavailable" })
      );
    });
  }],

  [MSG.POOL_INFO, (msg) => {
    if (!isPublicKey(msg.pool) || (msg.kind !== "dlmm" && msg.kind !== "damm")) {
      return { success: false, error: "Invalid pool" };
    }
    return quickFillPoolInfo(msg.kind, msg.pool).then(
      (data) => (data ? { success: true, data } : { success: false, error: "Pool not found" }),
      () => ({ success: false, error: "Pool lookup failed" })
    );
  }],

  [MSG.FETCH_WALLET_LP, (msg, sender) => {
    const request = parseWalletLpRequest(msg);
    if (!request) return { success: false, error: "Invalid wallet request" };
    const tabId = sender.tab?.id;
    const onProgress = tabId == null ? null : (p) => sendToTab(tabId, { type: MSG.WALLET_LP_PROGRESS, wallet: request.wallet, ...p });
    return readEnabledChains().then((enabledChains) => {
      if (!isChainEnabled("solana", enabledChains)) {
        return { success: false, error: "Chain disabled" };
      }
      return bg.walletLpHistory({ ...request, onProgress });
    });
  }],

  [MSG.FETCH_WALLET_POSITIONS, (msg) => {
    if (!isEvmAddress(msg.wallet) || msg.wallet.toLowerCase() === ZERO_ADDRESS) {
      return { success: false, error: "Invalid wallet address" };
    }
    const rawChain = msg.chain;
    const targetChain = rawChain == null || rawChain === "" || rawChain === "all"
      ? "all"
      : normalizeChainSlug(rawChain);
    if (!targetChain || (targetChain !== "all" && !isEvmChain(targetChain))) {
      return { success: false, error: "Unsupported chain" };
    }
    return readEnabledChains().then((enabledChains) => {
      if (targetChain !== "all") {
        if (!isChainEnabled(targetChain, enabledChains)) {
          return { success: false, error: "Chain disabled" };
        }
      } else if (!EVM_CHAIN_SLUGS.some((slug) => isChainEnabled(slug, enabledChains))) {
        return { success: false, error: "Chain disabled" };
      }
      return bg.walletOpenPositions(msg.wallet, {
        chain: targetChain,
        refresh: msg.refresh === true,
        enabledChains,
      }).then(
        (data) => (data ? { success: true, data } : { success: false, error: "Could not load LP positions" }),
        () => ({ success: false, error: "RPC unavailable" })
      );
    });
  }],

  [MSG.FETCH_LP_STRATEGIES, (msg) => {
    const list = Array.isArray(msg.positions) ? msg.positions : [];
    if (!list.length || list.length > 20 || !list.every((p) => isPublicKey(p?.address))) {
      return { success: false, error: "Invalid positions" };
    }
    const priceOf = (p) => (p.wantPrice === true && isPublicKey(p.pool) && Number.isInteger(p.createdAt) &&
      p.createdAt > 0 && Number.isFinite(p.binStep) && p.binStep > 0 && p.binStep <= 1000
      ? { pool: p.pool, createdAt: p.createdAt, binStep: p.binStep } : null);
    return lpStrategies(list.map((p) => ({ address: p.address, closed: p.closed === true, price: priceOf(p) })))
      .then((strategies) => ({ success: true, strategies }));
  }],

  [MSG.FETCH_LP_BINS, (msg) => {
    const list = Array.isArray(msg.positions) ? msg.positions : [];
    const binId = (n) => Number.isInteger(n) && Math.abs(n) <= LP_BINS_MAX_ID;
    const valid = (p) => isPublicKey(p?.address) && isPublicKey(p?.pool) &&
      binId(p.lowerBinId) && binId(p.upperBinId) && p.upperBinId >= p.lowerBinId &&
      p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;
    if (!list.length || list.length > 20 || !list.every(valid)) return { success: false, error: "Invalid positions" };
    return lpBins(list.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })))
      .then((bins) => ({ success: true, bins }));
  }],

  [MSG.TEST_TELEGRAM, (msg, sender) => {
    const token = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
    const chatId = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";
    const tabId = sender.tab?.id;
    const reply = (res) => sendToTab(tabId, res.ok ? { type: MSG.TG_SUCCESS } : { type: MSG.TG_ERROR, error: res.error });
    if (!isTelegramBotToken(token)) return void reply({ ok: false, error: "That isn't a Telegram bot token" });
    if (!isTelegramChatId(chatId)) return void reply({ ok: false, error: "Check the chat ID (a number or @channel)" });
    sendTestAlert(token, chatId).then(reply);
  }],

  [MSG.TEST_DISCORD, (msg, sender) => {
    const token = typeof msg.dcToken === "string" ? msg.dcToken.trim() : "";
    const userId = typeof msg.dcUserId === "string" ? msg.dcUserId.trim() : "";
    const tabId = sender.tab?.id;
    const reply = (res) => sendToTab(tabId, res.ok ? { type: MSG.DC_SUCCESS } : { type: MSG.DC_ERROR, error: res.error });
    if (!isDiscordBotToken(token)) return void reply({ ok: false, error: "That isn't a Discord bot token" });
    if (!isDiscordSnowflake(userId)) return void reply({ ok: false, error: "The user ID is 17–20 digits" });
    sendDiscordTest(token, userId).then(reply);
  }],
]);

extApi.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers.get(msg?.type);
  if (!handler) return false;
  const reply = handler(msg, sender);
  if (reply && typeof reply.then === "function") {
    reply.then(sendResponse, (err) => {
      console.error("[MetAgent Background] Request failed:", err);
      sendResponse({ success: false, error: "Request failed" });
    });
    return true;
  }
  if (reply !== undefined) sendResponse(reply);
  return false;
});

// ── Toolbar click: inject the widget into a tab that doesn't have it yet ──
extApi.action.onClicked.addListener(async (tab) => {
  if (tab.id == null) return;
  try {
    await extApi.tabs.sendMessage(tab.id, { type: MSG.PING });
  } catch {
    try {
      const { js = [] } = extApi.runtime.getManifest().content_scripts[0];
      await extApi.scripting.executeScript({ target: { tabId: tab.id }, files: js });
    } catch (e) {
      console.warn("[MetAgent] Could not inject into tab:", e.message);
    }
  }
});

// ── Watchlist alarm ──
extApi.alarms.get(ALARM).then((alarm) => {
  if (!alarm) extApi.alarms.create(ALARM, { periodInMinutes: 1 });
}).catch((e) => console.warn("[MetAgent] Watchlist alarm setup failed:", e?.message));
extApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) bg.checkWatchlist();
});

// ── Start-up clean-up: the Telegram settings older versions kept in browser sync ──
dropSyncedTelegramSettings();
