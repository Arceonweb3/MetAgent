/* ──────────────────────────────────────────────────────────────
   MetAgent — Stored values (both content-script entries)
   createStore(key, { sanitize }) is the one way the pages keep a
   value in storage.local: Quick Fill settings, main window
   hotkeys, colour preset, window corner, and the watchlist.
   - sanitize(raw) turns whatever is stored into a usable value;
     sanitize(undefined) is the default value.
   - update(mutate) queues read → change → sanitize → write, so two
     quick edits in this tab never overwrite each other.
   - watch(fn) hears every change, from any tab, and returns an
     unsubscribe function.
   ────────────────────────────────────────────────────────────── */

import { extApi } from "./protocol.js";

// storage.local in promise form, the one way the pages call it (tests/structure.test.js).
const call = (method, arg) => Promise.resolve().then(() => extApi.storage.local[method](arg));

export const extStorage = Object.freeze({
  get: (keys) => call("get", keys),
  set: (values) => call("set", values),
  remove: (keys) => call("remove", keys),
});

export const NO_CHANGE = Symbol.for("metagent.store.no_change");

export function createStore(key, { sanitize }) {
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
     * the new value, or changes `current` in place and returns undefined, or returns NO_CHANGE to
     * change nothing (nothing is written). Resolves the value now stored; rejects when storage
     * fails or mutate throws (later updates still run).
     */
    update(mutate) {
      const run = queue.then(async () => {
        const current = await read();
        const next = mutate(current);
        if (next === NO_CHANGE) return current;
        const clean = sanitize(next === undefined ? current : next);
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

    // Writes at once, without the fresh read update() waits for: for a page that is closing (the
    // toolbar popup), where a queued read would never come back. Only for a caller that holds the
    // latest stored value (kept current through watch), since nothing is merged.
    writeNow(value) {
      const clean = sanitize(value);
      return call("set", { [key]: clean }).then(() => clean);
    },

    // fn(value) after every change of this key, in any tab (this one too). Returns an unsubscribe fn.
    watch(fn) {
      const onChanged = extApi?.storage?.onChanged;
      const listener = (changes, area) => {
        if (area === "local" && changes[key]) fn(sanitize(changes[key].newValue));
      };
      onChanged?.addListener(listener);
      return () => onChanged?.removeListener?.(listener);
    },
  };
  return store;
}
