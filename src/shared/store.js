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
     quick edits in this tab never overwrite each other. The queue is
     per tab: another tab (or the background, which writes the
     watchlist in src/bg/alerts.js) isn't in it. Every write re-reads
     first, so only two writes within the same few milliseconds can
     lose one change; for values people edit by hand that is accepted
     instead of a cross-tab lock.
   - watch(fn) hears every change, from any tab (this one too).
   No DOM.
   Small switches that change often (collapsed, position) stay
   plain keys.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  // storage.local in promise form, the one way the pages call it (tests/structure.test.js). Chrome and
  // Firefox both document the promise form; a callback on Firefox's `browser.*` is not. A synchronous
  // throw (the extension was reloaded: this script lost its API) becomes a rejection too.
  const call = (method, arg) => Promise.resolve().then(() => MetAgent.extApi.storage.local[method](arg));
  MetAgent.extStorage = {
    get: (keys) => call("get", keys),
    set: (values) => call("set", values),
    remove: (keys) => call("remove", keys),
  };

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
