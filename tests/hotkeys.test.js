import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, CORE } from "./load.js";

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

test("hotkeys that one key press would both fire count as the same (Alt+1 and Alt+Numpad1)", () => {
  const digit1 = hotkey.fromStored({ code: "Digit1", alt: true });
  const numpad1 = hotkey.fromStored({ code: "Numpad1", alt: true });
  const press = (code, key) => ({ code, key, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false });
  // matches fires on the typed character too, so each key fires both hotkeys...
  assert.equal(hotkey.matches(press("Numpad1", "1"), digit1), true);
  assert.equal(hotkey.matches(press("Digit1", "1"), numpad1), true);
  // ...and same / findConflicts must report the clash
  assert.equal(hotkey.same(digit1, numpad1), true);
  assert.equal(hotkey.same(digit1, hotkey.fromStored({ code: "Digit2", alt: true })), false);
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

test("non-QWERTY layouts: a letter hotkey fires on only one physical key, and recording keeps the layout's letter", () => {
  // German QWERTZ: physical KeyY types "z" and physical KeyZ types "y"
  const recordedZ = hotkey.fromEvent({ code: "KeyY", key: "z", altKey: false, ctrlKey: true, metaKey: false, shiftKey: false });
  assert.equal(recordedZ.keyChar, "Z");
  assert.equal(recordedZ.label, "Ctrl + Z");
  const restoredZ = hotkey.fromStored(recordedZ);
  assert.equal(restoredZ.keyChar, "Z");
  assert.equal(restoredZ.label, "Ctrl + Z");

  // Pressing Z (KeyY / "z") fires Ctrl+Z; pressing Y (KeyZ / "y") does NOT
  assert.equal(hotkey.matches({ code: "KeyY", key: "z", ctrlKey: true }, restoredZ), true);
  assert.equal(hotkey.matches({ code: "KeyZ", key: "y", ctrlKey: true }, restoredZ), false);

  // Conversely, a default Ctrl+Y ({ code: "KeyY", keyChar: "Y" }) fires on Y (KeyZ / "y"), NOT on Z (KeyY / "z")
  const defaultY = hotkey.fromStored({ code: "KeyY", ctrl: true });
  assert.equal(hotkey.matches({ code: "KeyZ", key: "y", ctrlKey: true }, defaultY), true);
  assert.equal(hotkey.matches({ code: "KeyY", key: "z", ctrlKey: true }, defaultY), false);

  // macOS Alt+M mangles e.key to "µ" (non-ASCII-letter): still falls back to code
  const altM = hotkey.fromStored({ code: "KeyM", alt: true });
  assert.equal(hotkey.matches({ code: "KeyM", key: "µ", altKey: true }, altM), true);
});
