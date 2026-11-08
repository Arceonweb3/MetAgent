const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, CORE } = require("./load");

const M = loadMetAgent(CORE);
const { hotkey } = M;

test("the main window has a Settings hotkey, Alt + S by default", () => {
  const hk = M.defaultHotkeys.openSettings;
  assert.equal(hk.code, "KeyS");
  assert.equal(hk.alt, true);
  assert.equal(hk.label, "Alt + S");
  assert.equal(M.state.hotkeys.openSettings.code, "KeyS");
});

test("the default main window hotkeys don't conflict", () => {
  assert.deepEqual({ ...hotkey.findConflicts(M.defaultHotkeys) }, {});
});

test("findConflicts reports both actions of a clash", () => {
  const draft = JSON.parse(JSON.stringify(M.defaultHotkeys));
  draft.openSettings = { ...draft.openSettings, code: "KeyF", keyChar: "F" };
  const conflicts = hotkey.findConflicts(draft);
  assert.equal(conflicts.openSettings, "toggleFilter");
  assert.equal(conflicts.toggleFilter, "openSettings");
});

test("a different modifier is not a conflict", () => {
  const draft = JSON.parse(JSON.stringify(M.defaultHotkeys));
  draft.openSettings = { ...draft.openSettings, code: "KeyF", keyChar: "F", shift: true };
  assert.equal(hotkey.findConflicts(draft).openSettings, undefined);
});

test("labels use one modifier order everywhere: Ctrl + Alt + Shift + key", () => {
  assert.equal(hotkey.label({ code: "KeyM", alt: true, ctrl: true, shift: true }), "Ctrl + Alt + Shift + M");
  assert.equal(hotkey.label({ code: "Digit1", alt: true }), "Alt + 1");
  assert.equal(hotkey.label({ code: "Numpad3", ctrl: true }), "Ctrl + 3");
  assert.equal(hotkey.label({ code: "Slash", keyChar: "/", alt: true }), "Alt + /");
});

test("fromEvent reads a keydown; Cmd counts as Ctrl", () => {
  const hk = hotkey.fromEvent({ code: "KeyK", key: "k", altKey: false, ctrlKey: false, metaKey: true, shiftKey: true });
  assert.deepEqual({ ...hk }, { code: "KeyK", keyChar: "K", alt: false, ctrl: true, shift: true, label: "Ctrl + Shift + K" });
  // A key without a printable character keeps an empty keyChar
  assert.equal(hotkey.fromEvent({ code: "F2", key: "F2" }).keyChar, "F2");
  assert.equal(hotkey.fromEvent({ code: "Enter", key: "\n" }).keyChar, "");
});

test("matches compares modifiers exactly and the key by code or character", () => {
  const altF = { code: "KeyF", keyChar: "F", alt: true, ctrl: false, shift: false };
  assert.equal(hotkey.matches({ code: "KeyF", key: "f", altKey: true }, altF), true);
  assert.equal(hotkey.matches({ code: "KeyF", key: "f", altKey: true, shiftKey: true }, altF), false);
  assert.equal(hotkey.matches({ code: "KeyF", key: "f" }, altF), false);
  // Other keyboard layout: same character on a different physical key
  assert.equal(hotkey.matches({ code: "KeyY", key: "f", altKey: true }, altF), true);
  // Quick Fill slots have no key character: code only
  const slot = { code: "Digit2", keyChar: "", alt: true };
  assert.equal(hotkey.matches({ code: "Digit2", key: "@", altKey: true }, slot), true);
  assert.equal(hotkey.matches({ code: "Digit2", key: "2", metaKey: true }, { ...slot, alt: false, ctrl: true }), true);
  assert.equal(hotkey.matches({ code: "KeyA" }, null), false);
});
