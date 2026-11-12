/* ──────────────────────────────────────────────────────────────
   MetAgent — Hotkey helpers (both content-script entries)
   One place for how a key combination is read from an event,
   labelled, compared and matched. Used by the main window's
   hotkeys, the Quick Fill slots, the Settings recorder and the
   backup import. Pure functions, no DOM or storage.
   A hotkey is { code, keyChar, alt, ctrl, shift, label }.
   `ctrl` also means Cmd on macOS.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const hotkey = MetAgent.hotkey = {};
  const KEY_CHAR = /^[^\u0000-\u001f<>&"']{1,12}$/;

  // Character shown for a key: KeyM → "M", Digit1/Numpad1 → "1", otherwise the given
  // character (e.key), when it is a short printable one
  hotkey.keyChar = function(code, keyChar) {
    code = String(code || "");
    if (code.startsWith("Key")) return code.slice(3).toUpperCase();
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return code.slice(6);
    return typeof keyChar === "string" && KEY_CHAR.test(keyChar) ? keyChar.toUpperCase() : "";
  };

  // A hotkey read from storage or a backup file, on top of `base` (e.g. an action's default with its
  // name and description), or null when `raw` has no valid key code. Only the key fields come from
  // `raw`; keyChar and label are rebuilt, so stored text never ends up on the page.
  const KEY_CODE = /^[A-Za-z0-9]{1,32}$/;
  hotkey.fromStored = function(raw, base = {}) {
    if (!raw || typeof raw !== "object" || typeof raw.code !== "string" || !KEY_CODE.test(raw.code)) return null;
    const hk = { ...base, code: raw.code, alt: raw.alt === true, ctrl: raw.ctrl === true, shift: raw.shift === true };
    hk.keyChar = hotkey.keyChar(raw.code, raw.keyChar);
    hk.label = hotkey.label(hk);
    return hk;
  };

  // "Ctrl + Alt + Shift + M"
  hotkey.label = function(hk) {
    const parts = [];
    if (hk.ctrl) parts.push("Ctrl");
    if (hk.alt) parts.push("Alt");
    if (hk.shift) parts.push("Shift");
    parts.push(hk.keyChar || hotkey.keyChar(hk.code) || String(hk.code || ""));
    return parts.join(" + ");
  };

  // The combination a keydown event describes
  hotkey.fromEvent = function(e) {
    const hk = {
      code: e.code || "",
      keyChar: hotkey.keyChar(e.code, e.key),
      alt: !!e.altKey,
      ctrl: !!(e.ctrlKey || e.metaKey),
      shift: !!e.shiftKey,
    };
    hk.label = hotkey.label(hk);
    return hk;
  };

  const sameModifiers = (a, b) => !!a.alt === !!b.alt && !!a.ctrl === !!b.ctrl && !!a.shift === !!b.shift;

  // Same key combination: one key press would fire both. Mirrors hotkey.matches, which also fires on the
  // typed character, so the same character counts too (Alt+1 and Alt+Numpad1 both fire on either key).
  hotkey.same = function(a, b) {
    if (!a || !b) return false;
    const sameKey = (a.code && a.code === b.code) || (a.keyChar && a.keyChar === b.keyChar);
    return !!sameKey && sameModifiers(a, b);
  };

  // Does this keydown event trigger the hotkey?
  hotkey.matches = function(e, hk) {
    if (!hk || !hk.code) return false;
    if (!!hk.alt !== !!e.altKey) return false;
    if (!!hk.ctrl !== !!(e.ctrlKey || e.metaKey)) return false;
    if (!!hk.shift !== !!e.shiftKey) return false;
    const eCode = e.code ? e.code.toUpperCase() : "";
    const eKey = e.key ? e.key.toUpperCase() : "";
    const hkChar = hk.keyChar ? hk.keyChar.toUpperCase() : "";
    return (!!eCode && eCode === hk.code.toUpperCase()) || (!!eKey && eKey === hkChar);
  };

  // Actions in { id: hotkey } that share a key combination, as { actionId: otherActionId }
  hotkey.findConflicts = function(hotkeys) {
    const conflicts = {};
    const entries = Object.entries(hotkeys || {});
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [idA, hkA] = entries[i];
        const [idB, hkB] = entries[j];
        if (hotkey.same(hkA, hkB)) {
          conflicts[idA] = idB;
          conflicts[idB] = idA;
        }
      }
    }
    return conflicts;
  };
})();
