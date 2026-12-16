// Background LRU + TTL caches and storage.session mirror
import { extApi } from "../shared/protocol.js";

/** @param {{ ttl?: number | ((value: any) => number), max?: number, onChange?: (() => void) | null }} [options] */
export function createCache({ ttl = Infinity, max = Infinity, onChange = null } = {}) {
  const entries = new Map(), loading = new Map();
  /** @type {(value: any) => number} */
  const ttlFor = typeof ttl === "function" ? ttl : () => ttl;

  const dropExpired = () => {
    const now = Date.now();
    for (const [k, e] of entries) if (e.expiresAt <= now) entries.delete(k);
  };
  const enforceMax = () => {
    for (const k of entries.keys()) { if (entries.size <= max) break; entries.delete(k); }
  };

  const cache = {
    get(key) {
      const e = entries.get(key);
      if (!e) return undefined;
      entries.delete(key);
      if (e.expiresAt <= Date.now()) return undefined;
      entries.set(key, e);
      return e.value;
    },
    has: (key) => cache.get(key) !== undefined,
    set(key, value) {
      const ms = ttlFor(value);
      entries.delete(key);
      if (ms > 0) {
        if (entries.size >= max) dropExpired();
        entries.set(key, { value, expiresAt: Date.now() + ms });
        enforceMax();
      }
      onChange?.();
      return value;
    },
    delete: (key) => { if (entries.delete(key)) onChange?.(); },
    clear: () => { if (entries.size) { entries.clear(); onChange?.(); } },
    load(key, loader) {
      const hit = cache.get(key);
      if (hit !== undefined) return Promise.resolve(hit);
      if (loading.has(key)) return loading.get(key);
      const promise = Promise.resolve().then(() => loader(key)).then(
        (value) => { loading.delete(key); return cache.set(key, value); },
        (err) => { loading.delete(key); throw err; }
      );
      loading.set(key, promise);
      return promise;
    },
    rows(limit = Infinity) {
      dropExpired();
      const byValue = new Map(), out = [];
      for (const [key, { value, expiresAt }] of entries) {
        const exp = Number.isFinite(expiresAt) ? expiresAt : null;
        let byExp = byValue.get(value);
        if (!byExp) byValue.set(value, (byExp = new Map()));
        const row = byExp.get(exp);
        if (row) row[0].push(key);
        else { const created = [[key], value, exp]; byExp.set(exp, created); out.push(created); }
      }
      return out.slice(-limit);
    },
    restore(rows) {
      if (!Array.isArray(rows)) return;
      const now = Date.now(), existing = [...entries.entries()];
      entries.clear();
      for (const [keys, value, savedExpiresAt] of rows) {
        const expiresAt = savedExpiresAt ?? Infinity;
        if (Array.isArray(keys) && expiresAt > now) for (const k of keys) entries.set(k, { value, expiresAt });
      }
      for (const [k, e] of existing) { entries.delete(k); entries.set(k, e); }
      if (entries.size > max) dropExpired();
      enforceMax();
    },
  };
  return cache;
}

/** @param {string} storageKey @param {Record<string, { cache: any, rows?: number }>} parts @param {{ onRestore?: (() => void) | null }} [options] */
export function sessionMirror(storageKey, parts, { onRestore = null } = {}) {
  const store = extApi?.storage?.session || null;
  let restored = !store;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let saveTimer = null;
  const ready = store
    ? store.get(storageKey).then((res) => {
        const saved = res?.[storageKey] || {};
        for (const [name, { cache }] of Object.entries(parts)) cache.restore(saved[name]);
        onRestore?.();
      }).catch(() => {}).finally(() => { restored = true; })
    : Promise.resolve();

  return {
    ready,
    whenReady: (fn) => (restored ? fn() : ready.then(fn)),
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
