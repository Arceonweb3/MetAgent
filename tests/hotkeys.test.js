const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, CORE } = require("./load");

// The Settings window panes return early without the window shell, so only the pure helpers load here
const M = loadMetAgent([...CORE, "src/settings/hotkeys.js"]);

test("the main window has a Settings hotkey, Alt + S by default", () => {
  const hk = M.defaultHotkeys.openSettings;
  assert.equal(hk.code, "KeyS");
  assert.equal(hk.alt, true);
  assert.equal(hk.label, "Alt + S");
  assert.equal(M.state.hotkeys.openSettings.code, "KeyS");
});

test("the default main window hotkeys don't conflict", () => {
  assert.deepEqual({ ...M.checkHotkeyConflicts(M.defaultHotkeys) }, {});
});

test("checkHotkeyConflicts reports both actions of a clash", () => {
  const draft = JSON.parse(JSON.stringify(M.defaultHotkeys));
  draft.openSettings = { ...draft.openSettings, code: "KeyF", keyChar: "F" };
  const conflicts = M.checkHotkeyConflicts(draft);
  assert.equal(conflicts.openSettings, "toggleFilter");
  assert.equal(conflicts.toggleFilter, "openSettings");
});

test("a different modifier is not a conflict", () => {
  const draft = JSON.parse(JSON.stringify(M.defaultHotkeys));
  draft.openSettings = { ...draft.openSettings, code: "KeyF", keyChar: "F", shift: true };
  assert.equal(M.checkHotkeyConflicts(draft).openSettings, undefined);
});
