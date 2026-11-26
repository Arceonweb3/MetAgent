/* ──────────────────────────────────────────────────────────────
   MetAgent — Hotkey helpers (both content-script entries)
   One place for how a key combination is read from an event,
   labelled, compared and matched. Pure functions, no DOM or storage.
   A hotkey is { code, keyChar, alt, ctrl, shift, label }.
   `ctrl` also means Cmd on macOS.
   ────────────────────────────────────────────────────────────── */

const KEY_CHAR = /^[^\u0000-\u001f<>&"']{1,12}$/;
const KEY_CODE = /^[A-Za-z0-9]{1,32}$/;

// Character shown for a key: KeyM → "M" (or the layout's Latin letter on non-QWERTY), Digit1/Numpad1 → "1", otherwise the given character
export function keyChar(code, rawKeyChar) {
  code = String(code || "");
  if (code.startsWith("Key")) {
    if (typeof rawKeyChar === "string" && /^[A-Za-z]$/.test(rawKeyChar)) return rawKeyChar.toUpperCase();
    return code.slice(3).toUpperCase();
  }
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return code.slice(6);
  return typeof rawKeyChar === "string" && KEY_CHAR.test(rawKeyChar) ? rawKeyChar.toUpperCase() : "";
}

// "Ctrl + Alt + Shift + M"
export function label(hk) {
  const parts = [];
  if (hk.ctrl) parts.push("Ctrl");
  if (hk.alt) parts.push("Alt");
  if (hk.shift) parts.push("Shift");
  parts.push(hk.keyChar || keyChar(hk.code) || String(hk.code || ""));
  return parts.join(" + ");
}

// A hotkey read from storage or a backup file, on top of `base`, or null when `raw` has no valid key code.
export function fromStored(raw, base = {}) {
  if (!raw || typeof raw !== "object" || typeof raw.code !== "string" || !KEY_CODE.test(raw.code)) return null;
  const hk = {
    ...base,
    code: raw.code,
    alt: raw.alt === true,
    ctrl: raw.ctrl === true,
    shift: raw.shift === true,
    keyChar: keyChar(raw.code, raw.keyChar),
    label: "",
  };
  hk.label = label(hk);
  return hk;
}

// The combination a keydown event describes
export function fromEvent(e) {
  const hk = {
    code: e.code || "",
    keyChar: keyChar(e.code, e.key),
    alt: !!e.altKey,
    ctrl: !!(e.ctrlKey || e.metaKey),
    shift: !!e.shiftKey,
  };
  hk.label = label(hk);
  return hk;
}

const sameModifiers = (a, b) => !!a.alt === !!b.alt && !!a.ctrl === !!b.ctrl && !!a.shift === !!b.shift;

// Same key combination: one key press would fire both.
export function same(a, b) {
  if (!a || !b) return false;
  const sameKey = (a.code && a.code === b.code) || (a.keyChar && a.keyChar === b.keyChar);
  return !!sameKey && sameModifiers(a, b);
}

// Does this keydown event trigger the hotkey?
export function matches(e, hk) {
  if (!hk || !hk.code) return false;
  if (!!hk.alt !== !!e.altKey) return false;
  if (!!hk.ctrl !== !!(e.ctrlKey || e.metaKey)) return false;
  if (!!hk.shift !== !!e.shiftKey) return false;
  const eCode = e.code ? e.code.toUpperCase() : "";
  const eKey = e.key ? e.key.toUpperCase() : "";
  const hkChar = hk.keyChar ? hk.keyChar.toUpperCase() : "";
  // On non-QWERTY layouts, when e.key gives an unambiguous Latin letter (not mangled by macOS
  // Option), match letter hotkeys by that letter alone so two physical keys can't fire one hotkey.
  if (/^[A-Z]$/.test(eKey) && /^[A-Z]$/.test(hkChar) && hk.code.startsWith("Key")) {
    return eKey === hkChar;
  }
  return (!!eCode && eCode === hk.code.toUpperCase()) || (!!eKey && eKey === hkChar);
}

// Actions in { id: hotkey } that share a key combination, as { actionId: otherActionId }
export function findConflicts(hotkeys) {
  const conflicts = {};
  const entries = Object.entries(hotkeys || {});
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [idA, hkA] = entries[i];
      const [idB, hkB] = entries[j];
      if (same(hkA, hkB)) {
        conflicts[idA] = idB;
        conflicts[idB] = idA;
      }
    }
  }
  return conflicts;
}

export const hotkey = Object.freeze({
  keyChar,
  fromStored,
  label,
  fromEvent,
  same,
  matches,
  findConflicts,
});
