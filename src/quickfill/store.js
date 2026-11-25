/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Settings Stores
   - `qfStore`:      `metagent_quickfill`       (Meteora strategies, Solana wallet, shared hotkeys)
   - `qfDeltaStore`: `metagent_quickfill_delta` (Delta strategies, EVM wallet)
   Shared across bundles when Quick Fill and the toolbar-injected
   scanner run on the same page.
   ────────────────────────────────────────────────────────────── */

import { createStore } from "../shared/store.js";
import { SETTINGS_KEY, DELTA_SETTINGS_KEY } from "./validate.js";
import { sanitizeSettings, sanitizeDeltaSettings } from "./defaults.js";

export const qfStore = globalThis.__METAGENT_QF_STORE__
  || (globalThis.__METAGENT_QF_STORE__ = createStore(SETTINGS_KEY, { sanitize: sanitizeSettings }));

export const qfDeltaStore = globalThis.__METAGENT_QF_DELTA_STORE__
  || (globalThis.__METAGENT_QF_DELTA_STORE__ = createStore(DELTA_SETTINGS_KEY, { sanitize: sanitizeDeltaSettings }));
