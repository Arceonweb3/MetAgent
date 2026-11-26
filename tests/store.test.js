// MetAgent.createStore (src/shared/store.js) and the main window hotkey store (src/widget/hotkey-store.js)
import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, fakeStorage, CORE } from "./load.js";

const plain = (v) => JSON.parse(JSON.stringify(v));
// A store of a whole number, at least 0 (anything else stored reads as 0)
function counter(initial) {
  const fake = fakeStorage(initial === undefined ? {} : { n: initial });
  const M = loadMetAgent(["src/shared/store.js"], { extApi: fake });
  const store = M.createStore("n", { sanitize: (v) => (Number.isInteger(v) && v >= 0 ? v : 0) });
  return { store, fake };
}

test("createStore: queued updates each see the previous one's result", async () => {
  const { store, fake } = counter(0);
  const results = await Promise.all(Array.from({ length: 10 }, () => store.update((n) => n + 1)));
  assert.equal(fake.data.n, 10);
  assert.deepEqual(results, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("createStore: sanitize runs on read and before every write", async () => {
  const { store, fake } = counter("<b>broken</b>");
  assert.equal(await store.load(), 0, "a broken stored value reads as the default");
  assert.equal(await store.set(-5), 0);
  assert.equal(fake.data.n, 0, "an invalid value never reaches storage");
});

test("createStore: NO_CHANGE writes nothing; set(false) stores false; a throwing change doesn't block later ones", async () => {
  const { store, fake } = counter(3);
  const M = loadMetAgent(["src/shared/store.js"], { extApi: fake });
  let writes = 0;
  const set = fake.storage.local.set;
  fake.storage.local.set = (...args) => { writes++; set(...args); };
  assert.equal(await store.update(() => M.NO_CHANGE), 3);
  assert.equal(writes, 0);
  await assert.rejects(store.update(() => { throw new Error("boom"); }));
  assert.equal(await store.update((n) => n + 1), 4);

  // Boolean store: store.set(false) must actually persist false, not act as a no-op sentinel
  const boolFake = fakeStorage({ flag: true });
  const MB = loadMetAgent(["src/shared/store.js"], { extApi: boolFake });
  const flagStore = MB.createStore("flag", { sanitize: (v) => (typeof v === "boolean" ? v : true) });
  assert.equal(await flagStore.load(), true);
  assert.equal(await flagStore.set(false), false);
  assert.equal(boolFake.data.flag, false);
  assert.equal(await flagStore.load(), false);
});

test("createStore: load falls back to the default when storage is gone; watch sees every change", async () => {
  const M = loadMetAgent(["src/shared/store.js"], { extApi: { storage: { local: { get() { throw new Error("context invalidated"); } } } } });
  assert.equal(await M.createStore("n", { sanitize: (v) => v ?? 7 }).load(), 7);

  const { store, fake } = counter(0);
  const seen = [];
  store.watch((n) => seen.push(n));
  await store.set(2);
  await fake.storage.local.set({ n: "junk" }); // another tab, another version
  assert.deepEqual(seen, [2, 0]);
});

// ── Main window hotkeys ──

const HOTKEY_FILES = [...CORE, "src/widget/hotkey-store.js"];

test("stored hotkeys: only the keys come from storage; names, descriptions and labels from the code", () => {
  const M = loadMetAgent(HOTKEY_FILES);
  const clean = M.sanitizeHotkeys({
    toggleWidget: { code: "KeyK", keyChar: "K", ctrl: true, alt: true, name: "<img src=x onerror=1>", desc: "hacked", label: "evil" },
    toggleFilter: { code: "Key F!", alt: true },   // invalid code
    openSettings: "nope",
  });
  assert.equal(clean.toggleWidget.code, "KeyK");
  assert.equal(clean.toggleWidget.label, "Ctrl + Alt + K");
  assert.equal(clean.toggleWidget.name, M.defaultHotkeys.toggleWidget.name);
  assert.equal(clean.toggleWidget.desc, M.defaultHotkeys.toggleWidget.desc);
  assert.deepEqual(plain(clean.toggleFilter), plain(M.defaultHotkeys.toggleFilter), "an invalid entry falls back to its default");
  assert.deepEqual(plain(clean.openSettings), plain(M.defaultHotkeys.openSettings));
  assert.deepEqual(Object.keys(clean).sort(), Object.keys(M.defaultHotkeys).sort(), "every action, nothing extra");
  assert.deepEqual(plain(M.sanitizeHotkeys(undefined)), plain(M.defaultHotkeys));
});

test("saveHotkeys stores the keys, and loadSavedHotkeys reads them back into the state", async () => {
  const fake = fakeStorage();
  const M = loadMetAgent(HOTKEY_FILES, { extApi: fake });
  const changed = { ...M.state.hotkeys, copyTopPool: { ...M.state.hotkeys.copyTopPool, code: "KeyX", keyChar: "X" } };
  assert.equal(await M.saveHotkeys(changed), true);
  assert.equal(fake.data.metagent_hotkeys.copyTopPool.code, "KeyX");

  const other = loadMetAgent(HOTKEY_FILES, { extApi: fake });
  await other.loadSavedHotkeys();
  assert.equal(other.state.hotkeys.copyTopPool.label, "Alt + X");
});

test("saveHotkeys leaves state.hotkeys unchanged when storage fails", async () => {
  const failing = { storage: { local: {
    get: async () => ({}),
    set: async () => { throw new Error("quota exceeded"); },
    remove: async () => {},
  }, onChanged: { addListener() {} } } };
  const M = loadMetAgent(HOTKEY_FILES, { extApi: failing });
  const before = M.state.hotkeys.copyTopPool.code;
  const changed = { ...M.state.hotkeys, copyTopPool: { ...M.state.hotkeys.copyTopPool, code: "KeyZ", keyChar: "Z" } };
  assert.equal(await M.saveHotkeys(changed), false);
  assert.equal(M.state.hotkeys.copyTopPool.code, before);
});
