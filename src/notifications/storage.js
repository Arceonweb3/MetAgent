/* ──────────────────────────────────────────────────────────────
   MetAgent — Telegram Settings & Storage Manager
   Handles sync/local persistence for Telegram bot credentials,
   connection status, and token watchlist tracking.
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

  // callback({ token, chatId, enabled, watchlist })
  MetAgent.getNotificationSettings = function(callback) {
    const api = MetAgent.extApi;
    const tgKeys = [...MetAgent.TELEGRAM_KEYS];
    // Telegram settings: sync first, local on top (local wins). The watchlist is local-only,
    // so an old copy in sync storage is never read.
    const readLocal = (syncData) => api.storage.local.get([...tgKeys, K.watchlist], (localData) => {
      const tg = MetAgent.mergeTelegramSettings(syncData, localData);
      lastSaved = JSON.stringify(toStorage(tg));
      const watchlist = localData?.[K.watchlist];
      callback({ ...tg, watchlist: Array.isArray(watchlist) ? watchlist : [] });
    });
    try {
      api.storage.sync.get(tgKeys, readLocal);
    } catch (e) {
      readLocal({});
    }
  };
})();

// ── Watchlist (pending pool alerts) ──
// Reads the watchlist (local storage). callback(list)
MetAgent.getWatchlist = function(callback) {
  const key = MetAgent.KEYS.watchlist;
  MetAgent.extApi.storage.local.get([key], (res) => {
    callback(Array.isArray(res?.[key]) ? res[key] : []);
  });
};

// All read-modify-write of the watchlist goes through updateWatchlist(), which
// queues updates so quick successive clicks in this tab can't overwrite each other.

MetAgent.isSameMint = function(a, b) {
  return !!a && !!b && (a === b || a.toLowerCase() === b.toLowerCase());
};

MetAgent.findWatchlistItem = function(list, mint) {
  return (list || []).find((p) => MetAgent.isSameMint(p.mint, mint));
};

MetAgent._watchlistQueue = MetAgent._watchlistQueue || Promise.resolve();

// mutate(list) may edit the list in place, return a new array, or return false to skip saving.
// callback(list, saved) receives the resulting list.
MetAgent.updateWatchlist = function(mutate, callback) {
  const api = MetAgent.extApi;
  const key = MetAgent.KEYS.watchlist;

  MetAgent._watchlistQueue = MetAgent._watchlistQueue.then(() => new Promise((resolve) => {
    try {
      api.storage.local.get([key], (res) => {
        try {
          const list = (res && res[key]) || [];
          const result = mutate(list);
          if (result === false) {
            resolve();
            if (callback) callback(list, false);
            return;
          }
          const updated = Array.isArray(result) ? result : list;
          api.storage.local.set({ [key]: updated }, () => {
            resolve();
            if (callback) callback(updated, true);
          });
        } catch (e) {
          console.warn("[MetAgent] Watchlist update failed:", e);
          resolve();
        }
      });
    } catch (e) {
      // e.g. "Extension context invalidated" after the extension was reloaded
      console.warn("[MetAgent] Watchlist storage unavailable:", e);
      resolve();
    }
  }));
};

// ── Watchlist operations ──
// The only ways the UI changes the watchlist. All go through the updateWatchlist queue;
// open views refresh from storage.onChanged (content.js).
MetAgent.watchlist = {
  // Watches the token, or stops watching it when it is already on the list.
  // callback(list, added)
  toggle({ mint, symbol, name, poolType, tabId }, callback) {
    if (!mint) return;
    let added = false;
    MetAgent.updateWatchlist((list) => {
      const idx = list.findIndex((item) => MetAgent.isSameMint(item?.mint, mint));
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
    }, (list) => callback?.(list, added));
  },

  // Changes which pool type the alert waits for ("all" | "dlmm" | "damm"). callback(list)
  setTarget(mint, poolType, callback) {
    MetAgent.updateWatchlist((list) => {
      const item = MetAgent.findWatchlistItem(list, mint);
      if (!item) return false;
      item.poolType = MetAgent.normalizeAlertTarget(poolType);
    }, callback);
  },

  // Fills a missing symbol / name (never overwrites one that is already there)
  fillMeta(mint, { symbol, name }) {
    MetAgent.updateWatchlist((list) => {
      const item = MetAgent.findWatchlistItem(list, mint);
      if (!item || !((!item.symbol && symbol) || (!item.name && name))) return false;
      item.symbol = item.symbol || symbol;
      item.name = item.name || name;
    });
  },

  remove(mint) {
    MetAgent.updateWatchlist((list) => list.filter((item) => !MetAgent.isSameMint(item?.mint, mint)));
  },

  clear() {
    MetAgent.updateWatchlist(() => []);
  },
};
