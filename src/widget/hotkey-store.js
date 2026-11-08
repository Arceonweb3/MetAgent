/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window hotkeys: load and save
   The defaults (names, descriptions) are MetAgent.defaultHotkeys
   in src/state.js; the user's keys live in storage.local under
   metagent_hotkeys. The key dispatcher is src/widget/hotkeys.js.
   A save reaches every tab (this one too) through storage.onChanged,
   which reloads the hotkeys and the header tooltips
   (src/runtime/listeners.js).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Reads the saved hotkeys into MetAgent.state.hotkeys. Resolves once done (also when nothing is saved).
MetAgent.loadSavedHotkeys = function() {
  return new Promise((resolve) => {
    try {
      const key = MetAgent.KEYS.hotkeys;
      MetAgent.extApi.storage.local.get(key, (res) => {
        const saved = res?.[key];
        if (saved && typeof saved === "object") {
          const merged = { ...MetAgent.defaultHotkeys };
          for (const id of Object.keys(MetAgent.defaultHotkeys)) {
            if (saved[id]) merged[id] = saved[id];
          }
          MetAgent.state.hotkeys = merged;
        }
        resolve();
      });
    } catch {
      resolve();
    }
  });
};

// Resolves to true once the hotkeys are stored, false when the write failed
MetAgent.saveHotkeys = function(newHotkeys) {
  MetAgent.state.hotkeys = { ...newHotkeys };
  const api = MetAgent.extApi;
  return new Promise((resolve) => {
    try {
      api.storage.local.set({ [MetAgent.KEYS.hotkeys]: newHotkeys }, () => {
        const err = api.runtime.lastError;
        if (err) console.warn("[MetAgent] Could not save hotkeys:", err.message);
        resolve(!err);
      });
    } catch (e) {
      console.warn("[MetAgent] Could not save hotkeys:", e);
      resolve(false);
    }
  });
};
