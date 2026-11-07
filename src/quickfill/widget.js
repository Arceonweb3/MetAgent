/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Strategy Window
   Receives commands only: shows the current page's strategies,
   runs them by hotkey or click, and reports what happened.
   All settings live in the main window's Settings window
   (src/settings/), which saves to the same storage key.
   Built with DOM calls and textContent only (no innerHTML).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  const h = MetAgent.h;
  const MINT_PARAM = "metagent_mint";
  const TOKEN_SESSION_KEY = "metagent_qf_token";
  const PAGE_NAMES = {
    dlmmPool: "DLMM",
    dammPool: "DAMM v2",
    createDlmm: "Create DLMM",
    createDamm: "Create DAMM v2",
    unsupportedCreate: "Create",
  };
  const STRATEGY_KEYS = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" };
  const SETTINGS_HINT = "Change strategies and the wallet in Settings (gear button) in the MetAgent main window.";

  const ui = {
    settings: null,
    route: null,
    expanded: false, // Always starts collapsed
    status: null,
    token: "",
    tokenError: null,
    autoFilledPool: null,
    userEditedAmount: false,
    root: null,
  };

  qf.widget = {};

  qf.widget.loadSettings = async function() {
    ui.settings = await qf.store.load();
  };

  // Saves from the Settings window (any tab) show up here right away
  qf.widget.watchSettings = function() {
    qf.store.watch((settings) => {
      ui.settings = settings;
      render();
    });
  };

  // ── Create token (per tab) ──
  function readSessionToken() {
    try {
      return sessionStorage.getItem(TOKEN_SESSION_KEY) || "";
    } catch {
      return "";
    }
  }

  function writeSessionToken(mint) {
    try {
      if (mint) sessionStorage.setItem(TOKEN_SESSION_KEY, mint);
      else sessionStorage.removeItem(TOKEN_SESSION_KEY);
    } catch {
      // Blocked storage only means the token isn't remembered across reloads
    }
  }

  function loadToken() {
    const fromLink = new URLSearchParams(location.search).get(MINT_PARAM);
    if (fromLink && !qf.checkMint(fromLink)) {
      writeSessionToken(fromLink);
      ui.token = fromLink;
      return;
    }
    const saved = readSessionToken();
    ui.token = saved && !qf.checkMint(saved) ? saved : "";
  }

  // ── Status line ──
  function setStatus(text, kind) {
    ui.status = text ? { text, kind } : null;
    const el = ui.root?.querySelector(".metagent-qf-status");
    if (el) applyStatus(el);
    const dot = ui.root?.querySelector(".metagent-qf-dot");
    if (dot) dot.className = dotClass();
    const pill = ui.root?.querySelector(".metagent-qf-pill");
    if (pill) pill.title = ui.status?.text || "Open Quick Fill";
  }

  function applyStatus(el) {
    el.hidden = !ui.status;
    el.textContent = ui.status?.text || "";
    el.className = `metagent-qf-status${ui.status?.kind === "ok" ? " metagent-qf-status-ok" : ""}${ui.status?.kind === "error" ? " metagent-qf-status-error" : ""}`;
  }

  function dotClass() {
    const kind = ui.status?.kind;
    return `metagent-qf-dot${kind === "ok" ? " metagent-qf-dot-ok" : ""}${kind === "error" ? " metagent-qf-dot-error" : ""}`;
  }

  // ── Fill triggers ──
  function fillContext() {
    return {
      settings: ui.settings,
      route: ui.route,
      getToken: () => ui.token,
      setStatus,
    };
  }

  qf.widget.activeHotkeys = function() {
    if (!ui.settings || !ui.route) return [];
    if (ui.route.kind === "dammPool") return ui.settings.hotkeys.slice(0, 1);
    const key = STRATEGY_KEYS[ui.route.kind];
    return key ? ui.settings.hotkeys.slice(0, qf.STRATEGY_COUNTS[key]) : [];
  };

  qf.widget.triggerSlot = function(slot) {
    if (!ui.route) return;
    if (ui.route.kind === "dammPool") {
      qf.fillDamm(fillContext());
      return;
    }
    qf.fillStrategy(fillContext(), slot);
  };

  // A user's own edit ends the automatic fill on load. isTrusted is false for scripted input, so our fills don't count.
  function watchUserEdits() {
    document.addEventListener("input", (e) => {
      if (!e.isTrusted || !(e.target instanceof HTMLInputElement)) return;
      if (qf.isOwnUi(e.target)) return;
      if (e.target.placeholder === "0.00" && ui.route?.kind === "dammPool") {
        ui.userEditedAmount = true;
        qf.cancelRun();
      }
    }, true);
  }

  function maybeAutoFillDamm() {
    if (ui.route?.kind !== "dammPool") return;
    if (ui.autoFilledPool === ui.route.pool) return;
    ui.autoFilledPool = ui.route.pool;
    ui.userEditedAmount = false;
    if (!ui.settings.dammAutoFill || !ui.settings.wallet) return;
    qf.fillDamm(fillContext(), { retryUntilFunded: true });
  }

  qf.widget.onRouteChange = function() {
    const next = qf.parseRoute(location.pathname);
    const samePage = next?.kind === ui.route?.kind && next?.pool === ui.route?.pool;
    if (samePage) return;
    qf.cancelRun();
    ui.route = next;
    setStatus(null);
    if (next?.kind === "createDlmm" || next?.kind === "createDamm") loadToken();
    render();
    maybeAutoFillDamm();
  };

  // ── Mount ──
  qf.widget.mount = function() {
    if (ui.root) return;
    ui.root = h("div", { id: qf.WIDGET_ID, hidden: true });
    // Typing here must not reach Meteora's own shortcuts (such as / for search)
    ui.root.addEventListener("keydown", (e) => e.stopPropagation());
    MetAgent.paintTheme?.(ui.root);
    document.body.append(ui.root);
    watchUserEdits();
  };

  function toggleExpanded() {
    ui.expanded = !ui.expanded;
    render();
    ui.root.querySelector(ui.expanded ? ".metagent-qf-close" : ".metagent-qf-pill")?.focus();
  }

  function keyRangeLabel() {
    const keys = qf.widget.activeHotkeys();
    if (!keys.length) return "";
    return keys.length === 1 ? keys[0].label : `${keys[0].label} – ${keys[keys.length - 1].label}`;
  }

  // ── Render ──
  function render() {
    if (!ui.root) return;
    ui.root.hidden = !ui.route;
    // Keep focus on the token field while the settings of another tab re-render this window
    const focusedId = ui.root.contains(document.activeElement) ? document.activeElement.id : null;
    ui.root.replaceChildren();
    if (!ui.route) return;
    ui.root.dataset.side = ui.route.kind === "dlmmPool" || ui.route.kind === "dammPool" ? "left" : "right";

    if (ui.expanded) ui.root.append(renderPanel());

    ui.root.append(h("button", {
      type: "button",
      id: "metagent-qf-pill",
      class: "metagent-qf-pill",
      "aria-expanded": ui.expanded ? "true" : "false",
      title: ui.status?.text || "Open Quick Fill",
      onclick: toggleExpanded,
    },
      h("span", { class: dotClass() }),
      h("img", { class: "metagent-qf-logo", src: MetAgent.METAGENT_LOGO_BASE64, width: "14", height: "14", alt: "" }),
      h("span", { class: "metagent-qf-pill-name", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
      h("span", { class: "metagent-qf-pill-keys", text: ui.route.kind === "unsupportedCreate" ? "not supported" : keyRangeLabel() }),
    ));

    if (focusedId) document.getElementById(focusedId)?.focus();
  }

  function renderPanel() {
    const status = h("p", { class: "metagent-qf-status", role: "status" });
    applyStatus(status);

    return h("div", { class: "metagent-qf-panel", role: "region", "aria-label": "Quick Fill" },
      h("div", { class: "metagent-qf-header" },
        h("img", { class: "metagent-qf-logo", src: MetAgent.METAGENT_LOGO_BASE64, width: "15", height: "15", alt: "" }),
        h("h2", { class: "metagent-qf-title", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
        h("button", {
          type: "button",
          id: "metagent-qf-close",
          class: "metagent-qf-icon-btn metagent-qf-close",
          "aria-label": "Collapse Quick Fill",
          title: "Collapse",
          onclick: toggleExpanded,
        }, closeIcon()),
      ),
      h("div", { class: "metagent-qf-body" }, renderList()),
      status,
    );
  }

  function closeIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "8");
    svg.setAttribute("height", "8");
    svg.setAttribute("viewBox", "0 0 10 10");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M1 1L9 9M9 1L1 9");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    svg.append(path);
    return svg;
  }

  function renderList() {
    const { kind } = ui.route;
    if (kind === "unsupportedCreate") {
      return [h("p", { class: "metagent-qf-hint", text: "Quick Fill supports Standard Pool only. Quick Create and Launch Pool aren't supported." })];
    }
    if (kind === "dammPool") return renderDammPool();

    const key = STRATEGY_KEYS[kind];
    const parts = [];
    if (kind === "createDlmm" || kind === "createDamm") parts.push(renderTokenInput());
    const list = h("div", { class: "metagent-qf-list" });
    ui.settings[key].forEach((strategy, slot) => {
      list.append(h("button", {
        type: "button",
        class: "metagent-qf-strategy-run",
        title: `Fill "${strategy.name}"`,
        onclick: () => qf.widget.triggerSlot(slot),
      },
        h("span", { class: "metagent-qf-slot", text: String(slot + 1) }),
        h("span", { class: "metagent-qf-strategy-name", text: strategy.name }),
        h("span", { class: "metagent-qf-key", text: ui.settings.hotkeys[slot].label }),
      ));
    });
    parts.push(list);
    if (kind === "dlmmPool" && !ui.settings.wallet && ui.settings.dlmm.some((s) => Number(s.tokenPct) > 0)) {
      parts.push(h("p", { class: "metagent-qf-hint", text: "Token % amounts need your wallet address." }));
    }
    parts.push(h("p", { class: "metagent-qf-hint metagent-qf-hint-settings", text: SETTINGS_HINT }));
    return parts;
  }

  function renderTokenInput() {
    const id = "metagent-qf-token";
    return h("div", { class: "metagent-qf-field" },
      h("label", { class: "metagent-qf-label", for: id, text: "Token address (CA)" }),
      h("input", {
        id,
        class: "metagent-qf-input",
        type: "text",
        spellcheck: "false",
        autocomplete: "off",
        maxlength: "44",
        value: ui.token,
        "aria-invalid": ui.tokenError ? "true" : null,
        "aria-describedby": `${id}-error`,
        oninput: (e) => {
          const value = e.target.value.trim();
          ui.tokenError = value && qf.checkMint(value);
          ui.token = ui.tokenError ? "" : value;
          writeSessionToken(ui.token);
          const message = ui.root.querySelector(`#${id}-error`);
          if (message) {
            message.textContent = ui.tokenError || "";
            message.hidden = !ui.tokenError;
          }
          e.target.setAttribute("aria-invalid", ui.tokenError ? "true" : "false");
        },
      }),
      h("p", { id: `${id}-error`, class: "metagent-qf-error", hidden: !ui.tokenError, text: ui.tokenError || "" }),
    );
  }

  function renderDammPool() {
    const hotkey = ui.settings.hotkeys[0].label;
    return [
      h("div", { class: "metagent-qf-readout" },
        h("span", { class: "metagent-qf-label", text: "Token amount" }),
        h("span", { class: "metagent-qf-readout-value", text: `${ui.settings.dammPercent}% of your balance` }),
      ),
      h("p", {
        class: "metagent-qf-hint",
        text: ui.settings.dammAutoFill ? "Fills automatically when a pool page opens." : "Automatic fill on page load is off.",
      }),
      h("button", {
        type: "button",
        class: "metagent-qf-btn-primary",
        disabled: !ui.settings.wallet,
        onclick: () => qf.widget.triggerSlot(0),
      },
        h("span", { text: "Fill now" }),
        h("span", { class: "metagent-qf-key metagent-qf-key-on-primary", text: hotkey }),
      ),
      h("p", {
        class: "metagent-qf-hint metagent-qf-hint-settings",
        text: ui.settings.wallet ? SETTINGS_HINT : "Add your wallet address in Settings (gear button) in the MetAgent main window to use this.",
      }),
    ];
  }
})(MetAgent.qf);
