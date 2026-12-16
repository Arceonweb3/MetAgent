import {
  extApi, KEYS, MSG, TELEGRAM_KEYS, DISCORD_KEYS, ask,
  readTelegramSettings, readDiscordSettings, isSameMint,
} from "../shared/protocol.js";
import { extStorage, createStore } from "../shared/store.js";

const channelStoppers = [];

function channelStorage({ name, fields, keys, read }) {
  /** @type {Record<string, any> | null} */ let stored = null;
  /** @type {((changes: any, area: any) => void) | null} */ let listener = null;

  function ensureListener() {
    if (listener || !extApi?.storage?.onChanged?.addListener) return;
    listener = (changes, area) => {
      if (area !== "local" || !stored) return;
      for (const k of keys) if (changes[k]) stored = { ...stored, [k]: changes[k].newValue };
    };
    extApi.storage.onChanged.addListener(listener);
  }

  channelStoppers.push(() => {
    if (listener) { extApi?.storage?.onChanged?.removeListener?.(listener); listener = null; }
    stored = null;
  });

  const toStorage = (settings) => Object.fromEntries(
    Object.entries(fields).filter(([f]) => settings[f] !== undefined).map(([f, k]) => [k, settings[f]]));

  return {
    async save(settings) {
      ensureListener();
      const toSave = toStorage(settings), snapshot = stored;
      if (snapshot && Object.entries(toSave).every(([k, v]) => snapshot[k] === v)) return true;
      try {
        await extStorage.set(toSave);
        stored = stored ? { ...stored, ...toSave } : toSave;
        return true;
      } catch (e) { console.warn(`[MetAgent] Could not save the ${name} settings:`, e?.message || e); return false; }
    },
    async get() {
      ensureListener();
      let localData;
      try {
        localData = await extStorage.get([...keys]);
        stored = Object.fromEntries(keys.map((k) => [k, localData?.[k]]));
      } catch (e) { console.warn(`[MetAgent] Could not read the ${name} settings:`, e?.message || e); }
      return { ...read(localData), fromStorage: localData !== undefined };
    },
  };
}

export function stopChannelWatchers() {
  for (const stop of channelStoppers) try { stop(); } catch {}
}

const telegram = channelStorage({ name: "Telegram", fields: { token: KEYS.tgToken, chatId: KEYS.tgChatId, enabled: KEYS.tgEnabled }, keys: TELEGRAM_KEYS, read: readTelegramSettings });
const discord = channelStorage({ name: "Discord", fields: { token: KEYS.dcToken, userId: KEYS.dcUserId, enabled: KEYS.dcEnabled }, keys: DISCORD_KEYS, read: readDiscordSettings });
export const { save: saveNotificationSettings, get: getNotificationSettings } = telegram;
export const { save: saveDiscordSettings, get: getDiscordSettings } = discord;

export const findWatchlistItem = (list, mint) => (list || []).find((p) => isSameMint(p.mint, mint));

const sanitizeWatchlist = (value) => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && typeof item.mint === "string") : []);
const store = createStore(KEYS.watchlist, { sanitize: sanitizeWatchlist });

async function mutate(payload) {
  try {
    const res = await ask({ type: MSG.WATCHLIST_MUTATE, ...payload }, { timeoutMs: 10_000 });
    if (res?.ok && Array.isArray(res.list)) return res;
    console.warn("[MetAgent] Watchlist update failed:", res?.error || "No reply");
    return null;
  } catch (e) { console.warn("[MetAgent] Watchlist update failed:", e?.message || e); return null; }
}

const listMutate = (op, extra = {}) => mutate({ op, ...extra }).then((res) => (res ? res.list : null));

export const watchlist = {
  load: () => store.load(),
  watch: (fn) => store.watch(fn),
  toggle({ mint, symbol, name, poolType, tabId }) {
    if (!mint) return Promise.resolve(null);
    return mutate({ op: "toggle", mint, symbol, name, poolType, tabId }).then((res) => (res ? { list: res.list, added: !!res.added } : null));
  },
  setTarget: (mint, poolType) => (mint ? listMutate("setTarget", { mint, poolType }) : Promise.resolve(null)),
  fillMeta: (mint, { symbol, name }) => (mint ? listMutate("fillMeta", { mint, symbol, name }) : Promise.resolve(null)),
  remove: (mint) => (mint ? listMutate("remove", { mint }) : Promise.resolve(null)),
  clear: () => listMutate("clear"),
};
