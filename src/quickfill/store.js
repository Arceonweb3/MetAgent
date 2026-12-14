/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Settings Store
   `metagent_quickfill` in storage.local, through createStore
   (src/shared/store.js): load, update (queued), watch. Read by the
   strategy window on Meteora; read and written by the Settings
   window in the main window. sanitizeSettings (defaults.js)
   keeps every stored value usable. Covered by tests/quickfill.test.js.
   ────────────────────────────────────────────────────────────── */

import { createStore } from "../shared/store.js";
import { SETTINGS_KEY } from "./validate.js";
import { sanitizeSettings } from "./defaults.js";

export const qfStore = createStore(SETTINGS_KEY, { sanitize: sanitizeSettings });
