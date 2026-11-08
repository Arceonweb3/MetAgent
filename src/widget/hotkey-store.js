/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window hotkeys: load and save
   `metagent_hotkeys` in storage.local, through MetAgent.createStore.
   The actions, their names and descriptions are
   MetAgent.defaultHotkeys (src/state.js): from storage only the
   keys are taken, and an invalid one falls back to its default.
   A save reaches every tab (this one too) through
   MetAgent.hotkeyStore.watch (src/runtime/listeners.js), which
   updates the state and the header tooltips. The key dispatcher is
   src/widget/hotkeys.js.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Every action with a usable hotkey: the stored keys when valid, else the default.
// Lenient (one bad entry doesn't lose the others). A backup import is strict: MetAgent.backup.checkMainHotkeys.
MetAgent.sanitizeHotkeys = function(input) {
  const stored = input && typeof input === "object" ? input : {};
  const out = {};
  for (const [id, def] of Object.entries(MetAgent.defaultHotkeys)) {
    out[id] = MetAgent.hotkey.fromStored(stored[id], def) || { ...def };
  }
  return out;
};

MetAgent.hotkeyStore = MetAgent.createStore(MetAgent.KEYS.hotkeys, { sanitize: MetAgent.sanitizeHotkeys });

// Reads the saved hotkeys into MetAgent.state.hotkeys
MetAgent.loadSavedHotkeys = async function() {
  MetAgent.state.hotkeys = await MetAgent.hotkeyStore.load();
};

// Resolves to true once the hotkeys are stored, false when the write failed
MetAgent.saveHotkeys = function(hotkeys) {
  MetAgent.state.hotkeys = MetAgent.sanitizeHotkeys(hotkeys);
  return MetAgent.hotkeyStore.set(hotkeys).then(
    () => true,
    (e) => {
      console.warn("[MetAgent] Could not save hotkeys:", e.message);
      return false;
    }
  );
};
