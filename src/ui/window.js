import { shadowHost, UI_STYLES, $, $$, activeElement, eventTarget } from "./shadow.js";
import { BASE_CSS, SCANNER_CSS } from "./style-bundles.js";
import { state } from "../state.js";

const windows = [];
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** @type {((e: KeyboardEvent) => void) | null} */
let hotkeyHandler = null;
export const setWindowHotkeyHandler = (fn) => { hotkeyHandler = fn; };

let escapeBound = false;
function onWindowEscape(e) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const open = windows.find((w) => w.isOpen());
  if (!open) return;
  e.preventDefault();
  open.escape();
}
function ensureEscapeListener() {
  if (escapeBound || typeof window === "undefined") return;
  escapeBound = true;
  window.addEventListener("keydown", onWindowEscape);
}
export function stopOverlayWindows() {
  for (const w of windows) try { w.destroy?.(); } catch {}
  hotkeyHandler = null;
  if (!escapeBound || typeof window === "undefined") return;
  window.removeEventListener("keydown", onWindowEscape);
  escapeBound = false;
}

function isVisibleFocusable(el) {
  if (el.hidden || getComputedStyle?.(el)?.visibility === "hidden") return false;
  return typeof el.getClientRects === "function" ? el.getClientRects().length > 0 : el.offsetParent !== null;
}

export function overlayWindow(opts) {
  /** @type {any} */ let overlay = null;
  /** @type {any} */ let card = null;
  /** @type {any} */ let lastFocus = null;
  /** @type {Array<() => void>} */ const closeListeners = [];
  let exitRun = 0;

  const hide = () => { exitRun++; overlay?.classList.remove("metagent-modal-open", "metagent-modal-closing"); };
  function playExit() {
    if (!overlay?.isConnected) return hide();
    const run = ++exitRun;
    overlay.classList.add("metagent-modal-closing");
    const exits = [overlay, card].filter(Boolean).flatMap((el) => el.getAnimations?.() || []);
    Promise.allSettled(exits.map((a) => a.finished)).then(() => { if (run === exitRun) hide(); });
  }

  const stop = (e) => e.stopPropagation();
  function trapTab(e) {
    const items = [...card.querySelectorAll(FOCUSABLE)].filter(isVisibleFocusable);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1], active = activeElement();
    const dest = active === card || !card.contains(active) ? (e.shiftKey ? last : first)
      : e.shiftKey && active === first ? last : !e.shiftKey && active === last ? first : null;
    if (dest) { e.preventDefault(); dest.focus(); }
  }
  function onKeyDown(e) {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); win.escape(); return; }
    if (e.key === "Tab") { trapTab(e); return; }
    hotkeyHandler?.(e);
  }

  const win = {
    isOpen: () => !!state[opts.flag],
    element() { shadowHost(); return overlay?.isConnected ? overlay : win.create(); },
    create() {
      $(opts.id)?.remove();
      overlay = document.createElement("div");
      overlay.id = opts.id;
      overlay.className = "metagent-modal-overlay metagent-root";
      shadowHost(UI_STYLES.scanner, [BASE_CSS, SCANNER_CSS]).appendChild(overlay);
      card = opts.build(overlay);
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-modal", "true");
      if (opts.label && !card.hasAttribute("aria-labelledby")) card.setAttribute("aria-label", opts.label);
      card.tabIndex = -1;
      overlay.addEventListener("click", (e) => { if (eventTarget(e) === overlay) win.close(); });
      overlay.addEventListener("keydown", onKeyDown);
      overlay.addEventListener("keyup", stop);
      overlay.addEventListener("keypress", stop);
      return overlay;
    },
    open(...args) {
      ensureEscapeListener();
      for (const other of windows) if (other !== win && other.isOpen()) other.close({ restoreFocus: false, instant: true });
      const el = win.element(), alreadyOpen = win.isOpen();
      if (!alreadyOpen) { lastFocus = activeElement(); state[opts.flag] = true; }
      opts.onOpen?.({ alreadyOpen }, ...args);
      exitRun++;
      el.classList.remove("metagent-modal-closing");
      el.classList.add("metagent-modal-open");
      if (!alreadyOpen) (opts.initialFocus?.(card) || card).focus({ preventScroll: true });
    },
    close({ restoreFocus = true, instant = false } = {}) {
      if (!win.isOpen()) return;
      state[opts.flag] = false;
      opts.onClose?.();
      for (const fn of closeListeners) fn();
      if (instant) hide(); else playExit();
      const active = activeElement();
      if (restoreFocus && (!active || active === document.body || overlay?.contains(active))) {
        const usable = lastFocus && lastFocus !== document.body && lastFocus.isConnected;
        (usable ? lastFocus : opts.returnFocus && $$(opts.returnFocus)[0])?.focus?.({ preventScroll: true });
      }
      lastFocus = null;
    },
    toggle: (...args) => (win.isOpen() ? win.close() : win.open(...args)),
    escape: () => { if (!opts.onEscape?.()) win.close(); },
    addCloseListener: (fn) => closeListeners.push(fn),
    destroy() {
      if (win.isOpen()) win.close({ restoreFocus: false, instant: true }); else hide();
      overlay?.remove();
      overlay = card = lastFocus = null;
    },
  };
  windows.push(win);
  return win;
}
