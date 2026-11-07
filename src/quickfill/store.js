/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Settings Store
   One place that reads and writes `metagent_quickfill` in
   storage.local. Used by the strategy window on Meteora (reads)
   and the Settings window in the main window (reads and writes).
   No DOM. Covered by tests/quickfill.test.js.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  const local = () => MetAgent.extApi?.storage?.local;

  // Works with both the callback style (chrome) and the promise style (Firefox `browser`)
  function call(method, arg) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        const err = MetAgent.extApi?.runtime?.lastError;
        if (err) reject(new Error(err.message || "Storage error"));
        else resolve(value);
      };
      try {
        const result = local()[method](arg, done);
        if (result && typeof result.then === "function") result.then(done, (e) => { settled = true; reject(e); });
      } catch (e) {
        settled = true;
        reject(e);
      }
    });
  }

  async function read() {
    const stored = await call("get", [qf.SETTINGS_KEY]);
    return qf.sanitizeSettings(stored?.[qf.SETTINGS_KEY]);
  }

  // Writes run one after another, so two quick edits can't overwrite each other
  let queue = Promise.resolve();

  qf.store = {
    // Never throws: a broken or missing value gives the defaults
    async load() {
      try {
        return await read();
      } catch (e) {
        console.warn("[MetAgent Quick Fill] Could not load settings:", e.message);
        return qf.defaultSettings();
      }
    },

    // Reads the latest saved settings, lets `mutate` change them, sanitizes and saves.
    // Re-reading first keeps a change made in another tab in the meantime.
    // Resolves with the saved settings; rejects when storage fails.
    update(mutate) {
      const run = queue.then(async () => {
        const current = await read();
        const next = mutate(current) || current;
        const clean = qf.sanitizeSettings(next);
        await call("set", { [qf.SETTINGS_KEY]: clean });
        return clean;
      });
      queue = run.catch(() => {});
      return run;
    },

    // Replaces everything (backup import). Same queue as update.
    replace(settings) {
      return qf.store.update(() => settings);
    },

    // Calls `onChange(settings)` whenever another tab or window saves
    watch(onChange) {
      MetAgent.extApi?.storage?.onChanged?.addListener((changes, area) => {
        if (area !== "local" || !changes[qf.SETTINGS_KEY]) return;
        onChange(qf.sanitizeSettings(changes[qf.SETTINGS_KEY].newValue));
      });
    },
  };
})(MetAgent.qf);
