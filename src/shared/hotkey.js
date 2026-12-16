// Hotkey parsing, labelling, comparison and conflict checks (`ctrl` also means Cmd on macOS)
const KEY_CHAR = /^[^\u0000-\u001f<>&"']{1,12}$/;
const KEY_CODE = /^[A-Za-z0-9]{1,32}$/;
const MODIFIER_KEY = /^(Alt|Control|Shift|Meta)(Left|Right)$/;
const PLAIN_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/;
const NUMPAD_CHARS = {
  NumpadDivide: "/", NumpadMultiply: "*", NumpadSubtract: "-",
  NumpadAdd: "+", NumpadDecimal: ".", NumpadEnter: "Enter",
};
const up = (v) => (v ? String(v).toUpperCase() : "");

export function keyChar(code, rawKeyChar) {
  code = String(code || "");
  if (code.startsWith("Key")) {
    return typeof rawKeyChar === "string" && /^[A-Za-z]$/.test(rawKeyChar)
      ? rawKeyChar.toUpperCase()
      : code.slice(3).toUpperCase();
  }
  if (code.startsWith("Digit")) return code.slice(5);
  if (Object.hasOwn(NUMPAD_CHARS, code)) return NUMPAD_CHARS[code];
  if (code.startsWith("Numpad")) return code.slice(6).toUpperCase();
  if (code === "Space") return "Space";
  return typeof rawKeyChar === "string" && rawKeyChar.trim() && KEY_CHAR.test(rawKeyChar) ? rawKeyChar.toUpperCase() : "";
}

export function label(hk) {
  const parts = [];
  if (hk.ctrl) parts.push("Ctrl");
  if (hk.alt) parts.push("Alt");
  if (hk.shift) parts.push("Shift");
  parts.push(hk.keyChar || keyChar(hk.code) || String(hk.code || ""));
  return parts.join(" + ");
}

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

export function same(a, b) {
  if (!a || !b) return false;
  const sameKey = (a.code && up(a.code) === up(b.code)) || (a.keyChar && up(a.keyChar) === up(b.keyChar));
  return !!sameKey && sameModifiers(a, b);
}

export function matches(e, hk) {
  if (!hk?.code) return false;
  if (!!hk.alt !== !!e.altKey || !!hk.ctrl !== !!(e.ctrlKey || e.metaKey) || !!hk.shift !== !!e.shiftKey) return false;
  const eCode = up(e.code), eKey = up(e.key), hkChar = up(hk.keyChar);
  // Match letter hotkeys by layout Latin letter when unambiguous so two physical keys don't fire one hotkey
  if (/^[A-Z]$/.test(eKey) && /^[A-Z]$/.test(hkChar) && hk.code.startsWith("Key")) return eKey === hkChar;
  return (!!eCode && eCode === up(hk.code)) || (!!eKey && eKey === hkChar);
}

export function findConflicts(hotkeys) {
  const conflicts = {};
  const entries = Object.entries(hotkeys || {});
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [idA, hkA] = entries[i], [idB, hkB] = entries[j];
      if (same(hkA, hkB)) {
        conflicts[idA] = idB;
        conflicts[idB] = idA;
      }
    }
  }
  return conflicts;
}

export function isValidHotkey(hk) {
  if (!hk || typeof hk.code !== "string" || !KEY_CODE.test(hk.code)) return false;
  if (MODIFIER_KEY.test(hk.code)) return false;
  return !!hk.alt || !!hk.ctrl || PLAIN_KEY.test(hk.code);
}

export function sanitizeHotkeyMap(input, defaults) {
  const stored = input && typeof input === "object" ? input : {};
  /** @type {Record<string, any>} */
  const cand = {};
  for (const [id, def] of Object.entries(defaults)) {
    const parsed = fromStored(stored[id], def);
    cand[id] = parsed && isValidHotkey(parsed) ? parsed : null;
  }
  /** @type {Record<string, any>} */
  const out = {};
  for (const [id] of Object.entries(defaults)) {
    const hk = cand[id];
    if (hk && !Object.values(out).some((picked) => same(picked, hk))) out[id] = hk;
  }
  const used = new Set(Object.keys(out));
  for (const [id, def] of Object.entries(defaults)) {
    if (!out[id]) out[id] = { ...def };
  }
  for (;;) {
    let changed = false;
    for (const [id, def] of Object.entries(defaults)) {
      const conflicts = Object.entries(out).filter(([other, hk]) => other !== id && same(hk, out[id]));
      if (!conflicts.length) continue;
      if (used.has(id) && !same(out[id], def)) {
        out[id] = { ...def };
        used.delete(id);
        changed = true;
      }
      for (const [other] of conflicts) {
        if (used.has(other) && !same(out[other], defaults[other])) {
          out[other] = { ...defaults[other] };
          used.delete(other);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return out;
}

export const hotkey = Object.freeze({ keyChar, fromStored, label, fromEvent, same, matches, findConflicts, isValidHotkey, sanitizeHotkeyMap });
