// Fake FontFace / FontFaceSet for registerFonts in node
export function installFontFace() {
  const made = [];
  globalThis.FontFace = class FontFace {
    constructor(family, source, descriptors = {}) {
      this.family = family; this.source = source; this.descriptors = { ...descriptors };
      this.weight = descriptors.weight ?? "normal"; this.stretch = descriptors.stretch ?? "normal";
      this.style = descriptors.style ?? "normal"; this.display = descriptors.display ?? "auto";
      this.unicodeRange = descriptors.unicodeRange ?? "U+0-10FFFF";
      this.status = "unloaded"; this.loadCalls = 0;
      this.loaded = new Promise(() => {});
      made.push(this);
    }
    load() { this.loadCalls++; this.status = "loading"; return this.loaded; }
  };
  return made;
}
export function fakeDoc() {
  const set = new Set();
  const loadCalls = [];
  const fonts = {
    add(f) { set.add(f); return fonts; },
    delete(f) { return set.delete(f); },
    has(f) { return set.has(f); },
    clear() { set.clear(); },
    forEach(cb, t) { for (const f of [...set]) cb.call(t, f, f, fonts); },
    values() { return set.values(); }, keys() { return set.values(); }, entries() { return [...set].map((f) => [f, f])[Symbol.iterator](); },
    [Symbol.iterator]() { return set.values(); },
    get size() { return set.size; },
    check() { return false; },
    load(...a) { loadCalls.push(a); return Promise.resolve([]); },
    ready: Promise.resolve(),
    status: "loaded",
    addEventListener() {}, removeEventListener() {},
  };
  return { doc: { fonts, documentElement: {}, defaultView: null }, set, loadCalls };
}
