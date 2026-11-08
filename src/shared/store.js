/* ──────────────────────────────────────────────────────────────
   MetAgent — Stored values (both content-script entries)
   MetAgent.createStore(key, { sanitize }) is the one way the pages
   keep a value in storage.local: the Quick Fill settings, the main
   window hotkeys, the colour preset and the watchlist.
   - sanitize(raw) turns whatever is stored (missing, broken, from
     an older version, edited by hand) into a usable value; it runs
     on every read and before every write. sanitize(undefined) is
     the default value.
   - update(mutate) queues read → change → sanitize → write, so two
     quick edits (or this tab and another) never overwrite each other.
   - watch(fn) hears every change, from any tab (this one too).
   The background writes the watchlist directly (src/bg/alerts.js),
   re-reading it right before each write. No DOM.
   Small switches that change often (collapsed, position) stay
   plain keys.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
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

  MetAgent.createStore = function(key, { sanitize }) {
    let queue = Promise.resolve();
    const read = async () => sanitize((await call("get", [key]))?.[key]);

    const store = {
      key,

      // The stored value, sanitized. Never rejects: when storage fails it gives the default.
      async load() {
        try {
          return await read();
        } catch (e) {
          console.warn(`[MetAgent] Could not read ${key}:`, e.message);
          return sanitize(undefined);
        }
      },

      /**
       * Runs after this store's earlier updates finished, on a fresh read. mutate(current) returns
       * the new value, or changes `current` in place and returns nothing, or returns false to change
       * nothing (nothing is written). Resolves the value now stored; rejects when storage fails or
       * mutate throws (later updates still run).
       */
      update(mutate) {
        const run = queue.then(async () => {
          const current = await read();
          const next = mutate(current);
          if (next === false) return current;
          const clean = sanitize(next == null ? current : next);
          await call("set", { [key]: clean });
          return clean;
        });
        queue = run.catch(() => {});
        return run;
      },

      // Replaces the value (queued like update)
      set(value) {
        return store.update(() => value);
      },

      // fn(value) after every change of this key, in any tab (this one too)
      watch(fn) {
        MetAgent.extApi?.storage?.onChanged?.addListener((changes, area) => {
          if (area === "local" && changes[key]) fn(sanitize(changes[key].newValue));
        });
      },
    };
    return store;
  };
})();
