/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: caches
   createCache is every cache in the background: expiry per entry,
   an optional size cap, and load() so callers asking for the same
   key at once share one request.
   sessionMirror keeps caches in storage.session, because Chrome
   stops the idle service worker after ~30s and that wipes memory.
   storage.session is memory-only (cleared when the browser closes
   or the extension reloads) and optional.
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";

/**
 * A Map whose entries expire.
 *   ttl       ms an entry stays fresh, or (value) => ms (e.g. shorter for a miss). 0 or less: not kept.
 *             Default Infinity (kept until the size cap drops it).
 *   max       entries kept; the oldest goes first
 *   onChange  called after an entry is added or removed (e.g. to schedule a save)
 * `undefined` can't be stored (it means "not cached"); null can (e.g. "this pool doesn't exist").
 * @param {{ ttl?: number | ((value: any) => number), max?: number, onChange?: (() => void) | null }} [options]
 */
export function createCache({ ttl = Infinity, max = Infinity, onChange = null } = {}) {
  const entries = new Map(); // key -> { value, expiresAt }
  const loading = new Map(); // key -> promise of a load() in progress
  /** @type {(value: any) => number} */
  const ttlFor = typeof ttl === "function" ? ttl : () => ttl;

  const dropExpired = () => {
    const now = Date.now();
    for (const [key, entry] of entries) if (entry.expiresAt <= now) entries.delete(key);
  };
  const enforceMax = () => {
    for (const key of entries.keys()) {
      if (entries.size <= max) break;
      entries.delete(key);
    }
  };

  const cache = {
    // The fresh value, or undefined (refreshes LRU recency on hit)
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt > Date.now()) {
        entries.delete(key);
        entries.set(key, entry);
        return entry.value;
      }
      entries.delete(key);
      return undefined;
    },

    has(key) {
      return cache.get(key) !== undefined;
    },

    set(key, value) {
      const ms = ttlFor(value);
      entries.delete(key); // re-added at the end, so it is dropped last
      if (ms > 0) {
        if (entries.size >= max) dropExpired();
        entries.set(key, { value, expiresAt: Date.now() + ms });
        enforceMax();
      }
      onChange?.();
      return value;
    },

    delete(key) {
      if (entries.delete(key)) onChange?.();
    },

    clear() {
      if (entries.size) {
        entries.clear();
        onChange?.();
      }
    },

    /**
     * Resolves the fresh value, or joins a load of the same key that is still running, or
     * starts loader(key) and keeps what it resolves. A rejected load keeps nothing.
     */
    load(key, loader) {
      const hit = cache.get(key);
      if (hit !== undefined) return Promise.resolve(hit);
      if (loading.has(key)) return loading.get(key);
      const promise = Promise.resolve()
        .then(() => loader(key))
        .then(
          (value) => {
            loading.delete(key);
            return cache.set(key, value);
          },
          (err) => {
            loading.delete(key);
            throw err;
          }
        );
      loading.set(key, promise);
      return promise;
    },

    /**
     * Fresh entries as [keys, value, expiresAt] rows for saving, oldest first, at most `limit`.
     * Keys that hold the same value object share a row (a pool result is stored under its pair
     * and its mint), so it's saved once. A missing expiresAt (null) means "never".
     */
    rows(limit = Infinity) {
      dropExpired();
      const byValue = new Map(); // value -> Map<exp, row>
      const out = [];
      for (const [key, { value, expiresAt }] of entries) {
        const exp = Number.isFinite(expiresAt) ? expiresAt : null;
        let byExp = byValue.get(value);
        if (!byExp) {
          byExp = new Map();
          byValue.set(value, byExp);
        }
        const row = byExp.get(exp);
        if (row) {
          row[0].push(key);
        } else {
          const created = [[key], value, exp];
          byExp.set(exp, created);
          out.push(created);
        }
      }
      return out.slice(-limit);
    },

    // Puts saved rows back before any newer in-memory entries so restored rows never evict fresh ones.
    restore(rows) {
      if (!Array.isArray(rows)) return;
      const now = Date.now();
      const existing = [...entries.entries()];
      entries.clear();
      for (const [keys, value, savedExpiresAt] of rows) {
        const expiresAt = savedExpiresAt ?? Infinity;
        if (!Array.isArray(keys) || expiresAt <= now) continue;
        for (const key of keys) entries.set(key, { value, expiresAt });
      }
      for (const [key, entry] of existing) {
        entries.delete(key);
        entries.set(key, entry);
      }
      if (entries.size > max) dropExpired();
      enforceMax();
    },
  };
  return cache;
}

/**
 * Keeps caches in storage.session under one key.
 *   parts: { name: { cache, rows? } }  rows = how many rows of that cache to keep (newest), default all
 * Returns:
 *   ready         a promise that resolves once the saved rows are back in the caches
 *   whenReady(fn) runs fn right away when ready (always, except just after a worker restart)
 *   save()        saves all parts about 1s later; calls in between share that save
 * @param {string} storageKey
 * @param {Record<string, { cache: any, rows?: number }>} parts
 * @param {{ onRestore?: (() => void) | null }} [options]
 */
export function sessionMirror(storageKey, parts, { onRestore = null } = {}) {
  const store = extApi?.storage?.session || null;
  let restored = !store;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let saveTimer = null;
  const ready = store
    ? store.get(storageKey)
        .then((res) => {
          const saved = res?.[storageKey] || {};
          for (const [name, { cache }] of Object.entries(parts)) cache.restore(saved[name]);
          onRestore?.();
        })
        .catch(() => {})
        .finally(() => { restored = true; })
    : Promise.resolve();

  return {
    ready,
    whenReady(fn) {
      if (restored) fn();
      else ready.then(fn);
    },
    save() {
      if (!store || saveTimer) return;
      saveTimer = setTimeout(() => {
        saveTimer = null;
        const value = {};
        for (const [name, { cache, rows }] of Object.entries(parts)) value[name] = cache.rows(rows);
        store.set({ [storageKey]: value }).catch(() => {});
      }, 1000);
    },
  };
}
