/* ──────────────────────────────────────────────────────────────
   MetAgent — Overlay windows (filter, alerts, Settings)
   One lifecycle for every centred window over the page:
   - only one is open at a time (opening one closes the others)
   - the card is a dialog: focus moves in, Tab stays inside, and
     focus returns to where it was (or a header button) on close
   - typing inside never reaches the host page's own shortcuts;
     MetAgent's own hotkeys still work
   - Escape, the close button and a backdrop click close it
   Each window builds its own content and keeps its state flag
   (e.g. MetAgent.state.isFilterMenuOpen).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  if (MetAgent.overlayWindow) return; // Toolbar re-injection must not add a second Escape listener

  const windows = [];
  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  const appState = () => MetAgent.state || {};

  // Escape while focus is outside the window (e.g. still on the page) closes the open one too
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const open = windows.find((w) => w.isOpen());
    if (!open) return;
    e.preventDefault();
    open.escape();
  });

  /**
   * opts:
   *   id            overlay element id
   *   flag          MetAgent.state key that is true while the window is open
   *   label         accessible name of the dialog (unless build sets aria-labelledby)
   *   returnFocus   selector focused on close when the previously focused element is gone
   *   build(overlay)            fills the overlay and returns the card element
   *   onOpen({ alreadyOpen }, ...args)  runs on every open (also when it is already open)
   *   onClose()                 runs when an open window closes
   *   onEscape()                return true when Escape was handled inside (e.g. a dropdown closed)
   *   initialFocus(card)        element to focus on open (default: the card itself)
   * A later file that needs to know when the window closes adds win.addCloseListener(fn),
   * so this window never has to call into it.
   */
  MetAgent.overlayWindow = function(opts) {
    let overlay = null;
    let card = null;
    let lastFocus = null;
    const closeListeners = [];
    let exitRun = 0; // Raised by every open and close, so an exit that was overtaken doesn't hide the window

    function hide() {
      exitRun++;
      overlay?.classList.remove("metagent-modal-open", "metagent-modal-closing");
    }

    // Keeps the window on screen for its exit animation. With reduced motion there are no animations
    // to wait for, so it hides straight away.
    function playExit() {
      if (!overlay?.isConnected) return hide();
      const run = ++exitRun;
      overlay.classList.add("metagent-modal-closing");
      // Only these two elements: a child can run forever (the pulsing hotkey recorder)
      const exits = [overlay, card].flatMap((el) => el.getAnimations());
      Promise.allSettled(exits.map((a) => a.finished)).then(() => {
        if (run === exitRun) hide();
      });
    }

    const win = {
      isOpen: () => !!appState()[opts.flag],

      // The overlay, built on first use
      element() {
        MetAgent.shadowHost(); // back on the page if a re-render removed the host; the windows stay in it
        return overlay?.isConnected ? overlay : win.create();
      },

      create() {
        MetAgent.$(opts.id)?.remove();
        overlay = document.createElement("div");
        overlay.id = opts.id;
        overlay.className = "metagent-modal-overlay metagent-root";
        // Painted before it is appended (no flash of the default colours); built after, so the
        // window's own setup can look its elements up by id
        MetAgent.paintTheme(overlay);
        MetAgent.shadowHost(MetAgent.UI_STYLES.scanner).appendChild(overlay);
        card = opts.build(overlay);
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        if (opts.label && !card.hasAttribute("aria-labelledby")) card.setAttribute("aria-label", opts.label);
        card.tabIndex = -1;

        overlay.addEventListener("click", (e) => {
          if (MetAgent.eventTarget(e) === overlay) win.close();
        });
        overlay.addEventListener("keydown", onKeyDown);
        overlay.addEventListener("keyup", stop);
        overlay.addEventListener("keypress", stop);
        return overlay;
      },

      open(...args) {
        for (const other of windows) {
          if (other !== win && other.isOpen()) other.close({ restoreFocus: false, instant: true });
        }
        const el = win.element();
        const alreadyOpen = win.isOpen();
        if (!alreadyOpen) {
          lastFocus = MetAgent.activeElement();
          appState()[opts.flag] = true;
        }
        opts.onOpen?.({ alreadyOpen }, ...args);
        exitRun++;
        el.classList.remove("metagent-modal-closing");
        el.classList.add("metagent-modal-open");
        if (!alreadyOpen) (opts.initialFocus?.(card) || card).focus({ preventScroll: true });
      },

      close({ restoreFocus = true, instant = false } = {}) {
        if (!win.isOpen()) return;
        appState()[opts.flag] = false;
        opts.onClose?.();
        for (const fn of closeListeners) fn();
        if (instant) hide();
        else playExit();
        // Only take focus back if it was in the window (not if the user is already somewhere else)
        const active = MetAgent.activeElement();
        const focusWasInside = !active || active === document.body || overlay?.contains(active);
        if (restoreFocus && focusWasInside) {
          const usable = lastFocus && lastFocus !== document.body && lastFocus.isConnected;
          const back = usable ? lastFocus : (opts.returnFocus && MetAgent.$$(opts.returnFocus)[0]);
          back?.focus?.({ preventScroll: true });
        }
        lastFocus = null;
      },

      toggle(...args) {
        if (win.isOpen()) win.close();
        else win.open(...args);
      },

      escape() {
        if (!opts.onEscape?.()) win.close();
      },

      // fn() runs every time the window closes, after opts.onClose
      addCloseListener(fn) {
        closeListeners.push(fn);
      },
    };

    function stop(e) {
      e.stopPropagation();
    }

    function onKeyDown(e) {
      // The host page's own shortcuts never see keys pressed in a MetAgent window
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        win.escape();
        return;
      }
      if (e.key === "Tab") {
        trapTab(e);
        return;
      }
      MetAgent.handleHotkey?.(e);
    }

    // Tab and Shift+Tab cycle through the window's controls instead of leaving for the page
    function trapTab(e) {
      const items = [...card.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden && el.offsetParent !== null);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = MetAgent.activeElement();
      if (active === card || !card.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    windows.push(win);
    return win;
  };
})();
