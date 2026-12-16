// storage.local wrapper with serialized update queue & cross-tab watch
import { extApi } from "./protocol.js";

const call = (method, arg) => Promise.resolve().then(() => extApi.storage.local[method](arg));

export const extStorage = Object.freeze({
  get: (keys) => call("get", keys),
  set: (values) => call("set", values),
});

export const NO_CHANGE = Symbol.for("metagent.store.no_change");

export function createStore(key, { sanitize }) {
  let queue = Promise.resolve();
  const read = async () => sanitize((await call("get", [key]))?.[key]);

  const store = {
    key,
    async load() {
      try { return await read(); }
      catch (e) { console.warn(`[MetAgent] Could not read ${key}:`, e.message); return sanitize(undefined); }
    },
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
    set: (value) => store.update(() => value),
    // Immediate write for closing popups holding latest watched value
    writeNow(value) {
      const clean = sanitize(value);
      return call("set", { [key]: clean }).then(() => clean);
    },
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
