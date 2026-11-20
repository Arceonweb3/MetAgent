/* ──────────────────────────────────────────────────────────────
   MetAgent — Alert channel settings and the watchlist in storage
   Telegram and Discord settings live in storage.local only
   (MetAgent.readTelegramSettings / readDiscordSettings); they move to
   another browser through the backup file, never browser sync.
   The watchlist is storage.local only, through MetAgent.createStore.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const K = MetAgent.KEYS;

  // One alert channel's settings (local storage). `fields` maps a settings field to its storage key.
  // `stored` is what storage holds for those keys, as far as this tab knows: filled by a read, by our
  // own saves, and by changes from any tab or the background (onChanged). Autosave, blur and close
  // skip the write when every field already matches it. Null until the first read: then every save writes.
  function channelStorage({ name, fields, keys, read }) {
    let stored = null;

    MetAgent.extApi?.storage?.onChanged?.addListener((changes, area) => {
      if (area !== "local" || !stored) return;
      for (const key of keys) {
        if (changes[key]) stored = { ...stored, [key]: changes[key].newValue };
      }
    });

    // { field: value } → storage fields (only the given ones)
    const toStorage = (settings) => Object.fromEntries(
      Object.entries(fields).filter(([field]) => settings[field] !== undefined).map(([field, key]) => [key, settings[field]]));

    return {
      // Resolves true once stored (or nothing changed), false when storage failed. Never rejects.
      async save(settings) {
        const toSave = toStorage(settings);
        if (stored && Object.entries(toSave).every(([key, value]) => stored[key] === value)) return true;
        if (stored) stored = { ...stored, ...toSave };
        try {
          await MetAgent.extStorage.set(toSave);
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
        let localData;
        try {
          localData = await MetAgent.extStorage.get([...keys]);
          stored = Object.fromEntries(keys.map((key) => [key, localData?.[key]]));
        } catch (e) {
          console.warn(`[MetAgent] Could not read the ${name} settings:`, e?.message || e);
        }
        return { ...read(localData), fromStorage: localData !== undefined };
      },
    };
  }

  // Telegram: { token, chatId, enabled }
  const telegram = channelStorage({
    name: "Telegram",
    fields: { token: K.tgToken, chatId: K.tgChatId, enabled: K.tgEnabled },
    keys: MetAgent.TELEGRAM_KEYS,
    read: MetAgent.readTelegramSettings,
  });
  MetAgent.saveNotificationSettings = telegram.save;
  MetAgent.getNotificationSettings = telegram.get;

  // Discord: { token, userId, enabled }
  const discord = channelStorage({
    name: "Discord",
    fields: { token: K.dcToken, userId: K.dcUserId, enabled: K.dcEnabled },
    keys: MetAgent.DISCORD_KEYS,
    read: MetAgent.readDiscordSettings,
  });
  MetAgent.saveDiscordSettings = discord.save;
  MetAgent.getDiscordSettings = discord.get;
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
