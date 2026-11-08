/* ──────────────────────────────────────────────────────────────
   MetAgent — Telegram settings and the watchlist in storage
   Telegram settings are written to storage.sync and storage.local
   (the background reads both, local wins: MetAgent.mergeTelegramSettings).
   The watchlist is storage.local only, through MetAgent.createStore.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const K = MetAgent.KEYS;
  // Fingerprint of the Telegram settings last loaded or saved, so autosave, blur and close
  // don't write again when nothing changed
  let lastSaved = null;

  // { token, chatId, enabled } → storage fields (only the given ones)
  function toStorage(settings) {
    const out = {};
    if (settings.token !== undefined) out[K.tgToken] = settings.token;
    if (settings.chatId !== undefined) out[K.tgChatId] = settings.chatId;
    if (settings.enabled !== undefined) out[K.tgEnabled] = settings.enabled;
    return out;
  }

  // Saves Telegram settings ({ token, chatId, enabled }) to sync and local storage
  MetAgent.saveNotificationSettings = function(settings, callback) {
    const api = MetAgent.extApi;
    const toSave = toStorage(settings);
    const fingerprint = JSON.stringify(toSave);
    if (fingerprint === lastSaved) {
      if (callback) callback();
      return;
    }
    lastSaved = fingerprint;

    // Sync storage follows the browser profile across devices (no server involved)
    try {
      api.storage.sync.set(toSave, () => {
        if (api.runtime.lastError) console.warn("[MetAgent] Sync storage write failed:", api.runtime.lastError.message);
      });
    } catch (e) {
      console.warn("[MetAgent] Sync storage unavailable:", e);
    }
    api.storage.local.set(toSave, () => {
      if (callback) callback();
    });
  };

  // callback({ token, chatId, enabled }): sync first, local on top (local wins)
  MetAgent.getNotificationSettings = function(callback) {
    const api = MetAgent.extApi;
    const tgKeys = [...MetAgent.TELEGRAM_KEYS];
    const readLocal = (syncData) => api.storage.local.get(tgKeys, (localData) => {
      const tg = MetAgent.mergeTelegramSettings(syncData, localData);
      lastSaved = JSON.stringify(toStorage(tg));
      callback(tg);
    });
    try {
      api.storage.sync.get(tgKeys, readLocal);
    } catch (e) {
      readLocal({});
    }
  };
})();

// ── Watchlist (pending pool alerts) ──
// `metagent_pending_notifs` in storage.local, through MetAgent.createStore. Every change the page makes
// goes through MetAgent.watchlist below (queued read-modify-write, so quick clicks can't overwrite each
// other). The background writes it too when an alert went out (src/bg/alerts.js re-reads before writing).
// Open views refresh from MetAgent.watchlist.watch (src/runtime/listeners.js).

MetAgent.isSameMint = function(a, b) {
  return !!a && !!b && (a === b || a.toLowerCase() === b.toLowerCase());
};

MetAgent.findWatchlistItem = function(list, mint) {
  return (list || []).find((p) => MetAgent.isSameMint(p.mint, mint));
};

(function() {
  // Entries are objects with a mint; anything else in storage is dropped
  const sanitize = (value) => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && typeof item.mint === "string") : []);
  const store = MetAgent.createStore(MetAgent.KEYS.watchlist, { sanitize });

  // Resolves the list after the change, or null when storage failed (the failure is logged)
  const change = (mutate) => store.update(mutate).catch((e) => {
    console.warn("[MetAgent] Watchlist update failed:", e.message);
    return null;
  });

  MetAgent.watchlist = {
    // The current list (never rejects)
    load: () => store.load(),

    // fn(list) after every change, from any tab or the background
    watch: (fn) => store.watch(fn),

    // Watches the token, or stops watching it when it is already on the list.
    // Resolves { list, added }, or null when storage failed.
    toggle({ mint, symbol, name, poolType, tabId }) {
      if (!mint) return Promise.resolve(null);
      let added = false;
      return change((list) => {
        const idx = list.findIndex((item) => MetAgent.isSameMint(item.mint, mint));
        if (idx !== -1) {
          list.splice(idx, 1);
          return;
        }
        added = true;
        list.push({
          mint,
          symbol: symbol || "",
          name: name || "",
          poolType: MetAgent.normalizeAlertTarget(poolType),
          addedAt: Date.now(),
          tabId: tabId ?? null,
        });
      }).then((list) => list && { list, added });
    },

    // Changes which pool type the alert waits for ("all" | "dlmm" | "damm"). Resolves the list.
    setTarget(mint, poolType) {
      return change((list) => {
        const item = MetAgent.findWatchlistItem(list, mint);
        if (!item) return false;
        item.poolType = MetAgent.normalizeAlertTarget(poolType);
      });
    },

    // Fills a missing symbol / name (never overwrites one that is already there)
    fillMeta(mint, { symbol, name }) {
      return change((list) => {
        const item = MetAgent.findWatchlistItem(list, mint);
        if (!item || !((!item.symbol && symbol) || (!item.name && name))) return false;
        item.symbol = item.symbol || symbol;
        item.name = item.name || name;
      });
    },

    remove(mint) {
      return change((list) => list.filter((item) => !MetAgent.isSameMint(item.mint, mint)));
    },

    clear() {
      return change(() => []);
    },
  };
})();
