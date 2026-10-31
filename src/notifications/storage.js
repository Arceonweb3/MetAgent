/* ──────────────────────────────────────────────────────────────
   MetAgent — Telegram Settings & Storage Manager
   Handles sync/local persistence for Telegram bot credentials,
   connection status, and token watchlist tracking.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Persist Telegram notification settings to both sync and local storage
MetAgent.saveNotificationSettings = function(settings, callback) {
  const api = MetAgent.extApi;
  if (!api || !api.storage) {
    if (callback) callback();
    return;
  }
  const toSave = {};
  if (settings.tgToken !== undefined) toSave.metagent_tg_token = settings.tgToken;
  if (settings.tgChatId !== undefined) toSave.metagent_tg_chat_id = settings.tgChatId;
  if (settings.tgEnabled !== undefined) toSave.metagent_tg_enabled = settings.tgEnabled;

  // Autosave, blur and close all call this: skip the write when nothing changed since the last load/save
  const fingerprint = JSON.stringify(toSave);
  if (fingerprint === MetAgent._lastTgSettings) {
    if (callback) callback();
    return;
  }
  MetAgent._lastTgSettings = fingerprint;

  // Persist to sync storage (synced across browser profile/devices with zero servers)
  if (api.storage.sync) {
    try {
      api.storage.sync.set(toSave, () => {
        if (api.runtime?.lastError) console.warn("[MetAgent] Sync storage write failed:", api.runtime.lastError.message);
      });
    } catch (e) {
      console.warn("[MetAgent] Sync storage unavailable:", e);
    }
  }
  // Also persist to local storage
  if (api.storage.local) {
    api.storage.local.set(toSave, () => {
      if (callback) callback();
    });
  } else if (callback) {
    callback();
  }
};

// Retrieve notification settings with fallback to defaults
MetAgent.getNotificationSettings = function(callback) {
  const api = MetAgent.extApi;
  const keys = [
    "metagent_tg_token",
    "metagent_tg_chat_id",
    "metagent_tg_enabled",
    "metagent_pending_notifs"
  ];
  const defaults = {
    metagent_tg_token: "",
    metagent_tg_chat_id: "",
    metagent_tg_enabled: true,
    metagent_pending_notifs: []
  };

  if (!api || !api.storage) {
    callback(defaults);
    return;
  }

  const resolveWithDefaults = (data) => {
    const res = { ...defaults, ...(data || {}) };
    // Same shape as saveNotificationSettings builds, so an unchanged close doesn't write again
    MetAgent._lastTgSettings = JSON.stringify({
      metagent_tg_token: res.metagent_tg_token,
      metagent_tg_chat_id: res.metagent_tg_chat_id,
      metagent_tg_enabled: res.metagent_tg_enabled,
    });
    callback(res);
  };

  if (api.storage.sync) {
    try {
      api.storage.sync.get(keys, (syncData) => {
        if (api.storage.local) {
          api.storage.local.get(keys, (localData) => {
            resolveWithDefaults({ ...(syncData || {}), ...(localData || {}) });
          });
        } else {
          resolveWithDefaults(syncData || {});
        }
      });
    } catch (e) {
      if (api.storage.local) {
        api.storage.local.get(keys, (localData) => resolveWithDefaults(localData || {}));
      } else {
        resolveWithDefaults({});
      }
    }
  } else if (api.storage.local) {
    api.storage.local.get(keys, (localData) => resolveWithDefaults(localData || {}));
  } else {
    resolveWithDefaults({});
  }
};

// ── Watchlist (pending pool alerts) ──
// All read-modify-write of the watchlist goes through updateWatchlist(), which
// queues updates so quick successive clicks in this tab can't overwrite each other.
MetAgent.WATCHLIST_KEY = "metagent_pending_notifs";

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
  if (!api?.storage?.local) return;
  const key = MetAgent.WATCHLIST_KEY;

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
