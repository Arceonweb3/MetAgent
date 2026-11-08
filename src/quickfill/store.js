/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Settings Store
   `metagent_quickfill` in storage.local, through MetAgent.createStore
   (src/shared/store.js): load, update (queued), watch. Read by the
   strategy window on Meteora; read and written by the Settings
   window in the main window. qf.sanitizeSettings (validate.js)
   keeps every stored value usable. Covered by tests/quickfill.test.js.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

MetAgent.qf.store = MetAgent.createStore(MetAgent.qf.SETTINGS_KEY, { sanitize: MetAgent.qf.sanitizeSettings });
