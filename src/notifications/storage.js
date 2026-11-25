/* ──────────────────────────────────────────────────────────────
   MetAgent — Alert channel settings and the watchlist in storage
   Telegram and Discord settings live in storage.local only
   (readTelegramSettings / readDiscordSettings); they move to
   another browser through the backup file, never browser sync.
   The watchlist is storage.local only, through createStore.
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, TELEGRAM_KEYS, DISCORD_KEYS,
  readTelegramSettings, readDiscordSettings, isSameTokenEntry,
} from "../shared/protocol.js";
import { normalizeChainSlug } from "../shared/chains.js";
import { isEvmAddress } from "../shared/evm.js";
import { normalizeAlertTarget } from "../shared/pools.js";
import { extStorage, createStore } from "../shared/store.js";

const channelStoppers = [];

// One alert channel's settings (local storage). `fields` maps a settings field to its storage key.
// `stored` is what storage holds for those keys, as far as this tab knows: filled by a read, by our
// own saves, and by changes from any tab or the background (onChanged). Autosave, blur and close
// skip the write when every field already matches it. Null until the first read: then every save writes.
function channelStorage({ name, fields, keys, read }) {
  let stored = null;
  let listener = null;

  function ensureListener() {
    if (listener || !extApi?.storage?.onChanged?.addListener) return;
    listener = (changes, area) => {
      if (area !== "local" || !stored) return;
      for (const key of keys) {
        if (changes[key]) stored = { ...stored, [key]: changes[key].newValue };
      }
    };
    extApi.storage.onChanged.addListener(listener);
  }

  channelStoppers.push(() => {
    if (listener) {
      extApi?.storage?.onChanged?.removeListener?.(listener);
      listener = null;
    }
    stored = null;
  });

  // { field: value } → storage fields (only the given ones)
  const toStorage = (settings) => Object.fromEntries(
    Object.entries(fields).filter(([field]) => settings[field] !== undefined).map(([field, key]) => [key, settings[field]]));

  return {
    // Resolves true once stored (or nothing changed), false when storage failed. Never rejects.
    async save(settings) {
      ensureListener();
      const toSave = toStorage(settings);
      if (stored && Object.entries(toSave).every(([key, value]) => stored[key] === value)) return true;
      if (stored) stored = { ...stored, ...toSave };
      try {
        await extStorage.set(toSave);
        return true;
      } catch (e) {
        stored = null; // unknown now: the next save writes
        console.warn(`[MetAgent] Could not save the ${name} settings:`, e?.message || e);
        return false;
      }
    },
    // Resolves the settings plus fromStorage; the defaults with fromStorage false when storage
    // can't be read. Never rejects.
    async get() {
      ensureListener();
      let localData;
      try {
        localData = await extStorage.get([...keys]);
        stored = Object.fromEntries(keys.map((key) => [key, localData?.[key]]));
      } catch (e) {
        console.warn(`[MetAgent] Could not read the ${name} settings:`, e?.message || e);
      }
      return { ...read(localData), fromStorage: localData !== undefined };
    },
  };
}

export function stopChannelWatchers() {
  for (const stop of channelStoppers) {
    try { stop(); } catch {}
  }
}

// Telegram: { token, chatId, enabled }
const telegram = channelStorage({
  name: "Telegram",
  fields: { token: KEYS.tgToken, chatId: KEYS.tgChatId, enabled: KEYS.tgEnabled },
  keys: TELEGRAM_KEYS,
  read: readTelegramSettings,
});
export const saveNotificationSettings = telegram.save;
export const getNotificationSettings = telegram.get;

// Discord: { token, userId, enabled }
const discord = channelStorage({
  name: "Discord",
  fields: { token: KEYS.dcToken, userId: KEYS.dcUserId, enabled: KEYS.dcEnabled },
  keys: DISCORD_KEYS,
  read: readDiscordSettings,
});
export const saveDiscordSettings = discord.save;
export const getDiscordSettings = discord.get;

// ── Watchlist (pending pool alerts) ──
// `metagent_pending_notifs` in storage.local, through createStore. Every change the page makes
// goes through watchlist below (queued read-modify-write, so quick clicks can't overwrite each
// other). The background writes it too when an alert went out (src/bg/alerts.js re-reads before writing).
// Open views refresh from watchlist.watch (src/runtime/listeners.js).

/**
 * @param {any[]} list
 * @param {string} address
 * @param {string | null} [chain]
 */
export function findWatchlistItem(list, address, chain = null) {
  return (list || []).find((p) => isSameTokenEntry(p, address, chain));
}

// Normalizes stored entries on read: supports both current `{ chain, address, ... }` entries
// and legacy MetAgent `{ mint, ... }` entries (defaulting chain to "solana"). Invalid entries drop.
function normalizeWatchlistEntry(item) {
  if (!item || typeof item !== "object") return null;
  const address = typeof item.address === "string" && item.address
    ? item.address
    : (typeof item.mint === "string" && item.mint ? item.mint : "");
  if (!address) return null;
  const hasChain = item.chain != null && item.chain !== "";
  const chain = hasChain ? normalizeChainSlug(item.chain) : (isEvmAddress(address) ? null : "solana");
  if (!chain) return null;
  const normalized = {
    chain,
    address,
    symbol: typeof item.symbol === "string" ? item.symbol : "",
    name: typeof item.name === "string" ? item.name : "",
    poolType: normalizeAlertTarget(item.poolType),
    addedAt: typeof item.addedAt === "number" ? item.addedAt : 0,
    tabId: item.tabId ?? null,
  };
  if (Array.isArray(item.sent)) normalized.sent = item.sent;
  return normalized;
}

const sanitizeWatchlist = (value) => (Array.isArray(value)
  ? value.map(normalizeWatchlistEntry).filter(Boolean)
  : []);
const store = createStore(KEYS.watchlist, { sanitize: sanitizeWatchlist });

// Resolves the list after the change, or null when storage failed (the failure is logged)
const change = (mutate) => store.update(mutate).catch((e) => {
  console.warn("[MetAgent] Watchlist update failed:", e.message);
  return null;
});

export const watchlist = {
  // The current list (never rejects)
  load: () => store.load(),

  // fn(list) after every change, from any tab or the background
  watch: (fn) => store.watch(fn),

  // Watches the token on `chain`, or stops watching it when already on the list.
  // Accepts `{ chain, address, ... }` (or legacy `{ mint, ... }` which defaults to "solana").
  // Resolves { list, added }, or null when invalid or storage failed.
  toggle({ chain, address, mint, symbol, name, poolType, tabId }) {
    const addr = address || mint;
    if (!addr) return Promise.resolve(null);
    const hasChain = chain != null && chain !== "";
    const normChain = hasChain ? normalizeChainSlug(chain) : (isEvmAddress(addr) ? null : "solana");
    if (!normChain) return Promise.resolve(null);
    let added = false;
    return change((list) => {
      const idx = list.findIndex((item) => isSameTokenEntry(item, addr, normChain));
      if (idx !== -1) {
        list.splice(idx, 1);
        return;
      }
      added = true;
      list.push({
        chain: normChain,
        address: addr,
        symbol: symbol || "",
        name: name || "",
        poolType: normalizeAlertTarget(poolType),
        addedAt: Date.now(),
        tabId: tabId ?? null,
      });
    }).then((list) => list && { list, added });
  },

  // Changes which pool type the alert waits for ("all" | "dlmm" | "damm" | "v4" | "v3").
  // Supports both setTarget(address, chain, poolType) and legacy setTarget(mint, poolType).
  setTarget(address, chainOrType, maybeType) {
    const hasChain = maybeType !== undefined;
    const chain = hasChain ? chainOrType : null;
    const poolType = hasChain ? maybeType : chainOrType;
    return change((list) => {
      const item = findWatchlistItem(list, address, chain);
      if (!item) return false;
      item.poolType = normalizeAlertTarget(poolType);
    });
  },

  // Fills a missing symbol / name (never overwrites one that is already there).
  // Supports both fillMeta(address, chain, meta) and legacy fillMeta(mint, meta).
  fillMeta(address, chainOrMeta, maybeMeta) {
    const hasChain = maybeMeta !== undefined;
    const chain = hasChain ? chainOrMeta : null;
    const { symbol, name } = (hasChain ? maybeMeta : chainOrMeta) || {};
    return change((list) => {
      const item = findWatchlistItem(list, address, chain);
      if (!item || !((!item.symbol && symbol) || (!item.name && name))) return false;
      item.symbol = item.symbol || symbol;
      item.name = item.name || name;
    });
  },

  /**
   * @param {string} address
   * @param {string | null} [chain]
   */
  remove(address, chain = null) {
    return change((list) => list.filter((item) => !isSameTokenEntry(item, address, chain)));
  },

  clear() {
    return change(() => []);
  },
};
