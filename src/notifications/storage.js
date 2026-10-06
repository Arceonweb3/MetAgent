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

  // Persist to sync storage (synced across browser profile/devices with zero servers)
  if (api.storage.sync) {
    try {
      api.storage.sync.set(toSave, () => {
        if (api.runtime?.lastError) { /* ignore sync errors */ }
      });
    } catch (e) {}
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
    metagent_tg_token: MetAgent.DEFAULT_TELEGRAM_BOT_TOKEN || "",
    metagent_tg_chat_id: MetAgent.DEFAULT_TELEGRAM_CHAT_ID || "",
    metagent_tg_enabled: true,
    metagent_pending_notifs: []
  };

  if (!api || !api.storage) {
    callback(defaults);
    return;
  }

  const resolveWithDefaults = (data) => {
    const res = { ...defaults, ...(data || {}) };
    if (!res.metagent_tg_token && MetAgent.DEFAULT_TELEGRAM_BOT_TOKEN) {
      res.metagent_tg_token = MetAgent.DEFAULT_TELEGRAM_BOT_TOKEN;
    }
    if (!res.metagent_tg_chat_id && MetAgent.DEFAULT_TELEGRAM_CHAT_ID) {
      res.metagent_tg_chat_id = MetAgent.DEFAULT_TELEGRAM_CHAT_ID;
    }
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
