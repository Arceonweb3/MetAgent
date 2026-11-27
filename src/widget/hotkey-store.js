/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window hotkeys: load and save
   `metagent_hotkeys` in storage.local, through createStore.
   The actions, their names and descriptions are defaultHotkeys
   (src/state.js): from storage only the keys are taken, and an
   invalid one falls back to its default. A save reaches every tab
   (this one too) through hotkeyStore.watch (src/runtime/listeners.js),
   which updates the state and the header tooltips. The key
   dispatcher is src/widget/hotkeys.js.
   ────────────────────────────────────────────────────────────── */

import { KEYS } from "../shared/protocol.js";
import { fromStored } from "../shared/hotkey.js";
import { createStore } from "../shared/store.js";
import { defaultHotkeys, state } from "../state.js";

// Every action with a usable hotkey: the stored keys when valid, else the default.
// Lenient (one bad entry doesn't lose the others). A backup import is strict: backup.checkMainHotkeys.
export function sanitizeHotkeys(input) {
  const stored = input && typeof input === "object" ? input : {};
  const out = {};
  for (const [id, def] of Object.entries(defaultHotkeys)) {
    out[id] = fromStored(stored[id], def) || { ...def };
  }
  return out;
}

export const hotkeyStore = createStore(KEYS.hotkeys, { sanitize: sanitizeHotkeys });

// Reads the saved hotkeys into state.hotkeys (or hydrates from a batched startup read)
/** @param {{ hasInitial?: boolean, initial?: any }} [opts] */
export async function loadSavedHotkeys(opts = undefined) {
  if (opts?.hasInitial) {
    state.hotkeys = sanitizeHotkeys(opts.initial);
    return;
  }
  state.hotkeys = await hotkeyStore.load();
}

// Resolves to true once the hotkeys are stored, false when the write failed.
// Only updates state.hotkeys after storage confirms the write so UI never drifts out of sync.
export function saveHotkeys(hotkeys) {
  const next = sanitizeHotkeys(hotkeys);
  return hotkeyStore.set(next).then(
    () => {
      state.hotkeys = next;
      return true;
    },
    (e) => {
      console.warn("[MetAgent] Could not save hotkeys:", e.message);
      return false;
    }
  );
}
