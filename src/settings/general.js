/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: General pane
   Colour preset (presets and painting in src/theme.js), public
   wallet address (read-only use: token balances) and the settings
   backup (export / import, file format in backup.js).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const sw = MetAgent.settingsUi;
  if (!sw || sw.panes.general) return;
  const h = MetAgent.h;
  const { qf } = MetAgent;

  const local = {
    walletNote: null,     // { text, kind } below the wallet field
    importCandidate: null,
    importError: null,
  };

  function card(title, description, ...children) {
    return h("div", { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { class: "metagent-sw-card-title", text: title }),
      description && h("p", { class: "metagent-sw-hint", text: description }),
      ...children,
    );
  }

  // ── Colour presets: a radio group, arrows move and select (WAI-ARIA radio pattern) ──
  function renderTheme() {
    const current = MetAgent.getThemeId();
    const group = h("div", {
      class: "metagent-sw-theme-grid",
      role: "radiogroup",
      "aria-labelledby": "metagent-sw-theme-title",
      onkeydown: onThemeKey,
    }, MetAgent.themePresets.map((p, i) => {
      const checked = p.id === current;
      return h("button", {
        type: "button",
        id: `metagent-sw-theme-${p.id}`,
        class: "metagent-sw-theme",
        role: "radio",
        "aria-checked": String(checked),
        tabindex: checked ? "0" : "-1",
        "data-theme": p.id,
        onclick: () => selectTheme(p.id),
      },
        // Fixed preset constants, never user input
        h("span", { class: "metagent-sw-theme-stripe", "aria-hidden": "true" },
          h("span", { style: `background: ${p.primary}` }),
          h("span", { style: `background: ${p.secondary}` }),
          h("span", { style: `background: ${p.tertiary}` }),
        ),
        h("span", { class: "metagent-sw-theme-name" },
          h("span", { class: "metagent-sw-theme-num", text: String(i + 1) }),
          p.name,
        ),
      );
    }));
    return h("div", { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { id: "metagent-sw-theme-title", class: "metagent-sw-card-title", text: "Colours" }),
      h("p", { class: "metagent-sw-hint", text: "Applies to every MetAgent window in all tabs, including the strategy window on Meteora." }),
      group,
    );
  }

  function selectTheme(id, { focus = false } = {}) {
    MetAgent.saveTheme(id);
    const group = sw.root?.querySelector(".metagent-sw-theme-grid");
    if (!group) return;
    for (const btn of group.querySelectorAll(".metagent-sw-theme")) {
      const on = btn.dataset.theme === id;
      btn.setAttribute("aria-checked", String(on));
      btn.tabIndex = on ? 0 : -1;
      if (on && focus) btn.focus();
    }
  }

  function onThemeKey(e) {
    const ids = MetAgent.themePresets.map((p) => p.id);
    const at = ids.indexOf(e.target.dataset?.theme);
    if (at < 0) return;
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (at + 1) % ids.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (at - 1 + ids.length) % ids.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ids.length - 1;
    if (next === null) return;
    e.preventDefault();
    selectTheme(ids[next], { focus: true });
  }

  function renderWallet() {
    const id = "metagent-sw-wallet";
    const note = local.walletNote || {
      text: "Only used to read your token balance for % amounts. Never paste a private key or seed phrase.",
      kind: "hint",
    };
    return card("Wallet", null,
      h("div", { class: "metagent-sw-field" },
        h("label", { class: "metagent-sw-label", for: id, text: "Wallet address (public)" }),
        h("input", {
          id,
          class: "metagent-sw-input metagent-sw-input-mono",
          type: "text",
          spellcheck: "false",
          autocomplete: "off",
          placeholder: "Your public Solana address",
          value: sw.qf.wallet,
          "aria-describedby": `${id}-note`,
          "aria-invalid": note.kind === "error" ? "true" : null,
          onchange: onWalletChange,
        }),
        h("p", { id: `${id}-note`, class: note.kind === "error" ? "metagent-sw-error" : "metagent-sw-hint", text: note.text }),
      ),
    );
  }

  async function onWalletChange(e) {
    const value = e.target.value.trim();
    const error = qf.checkWallet(value);
    if (error) {
      // A pasted secret must not stay on screen, in the field or in storage. The message never echoes it.
      e.target.value = sw.qf.wallet;
      local.walletNote = { text: error, kind: "error" };
      sw.render();
      return;
    }
    const saved = await sw.saveQf((s) => ({ ...s, wallet: value }));
    if (!saved) return;
    local.walletNote = { text: value ? "Saved." : "Wallet removed.", kind: "hint" };
    sw.render();
  }

  function renderBackup() {
    const parts = [
      h("div", { class: "metagent-sw-row" },
        h("button", { type: "button", id: "metagent-sw-export", class: "metagent-btn-freset", text: "Export backup", onclick: exportBackup }),
        h("button", {
          type: "button",
          id: "metagent-sw-import",
          class: "metagent-btn-freset",
          text: "Import backup",
          onclick: () => sw.root.querySelector("#metagent-sw-import-file").click(),
        }),
      ),
      h("input", { id: "metagent-sw-import-file", type: "file", accept: "application/json,.json", hidden: true, onchange: onImportFile }),
    ];
    if (local.importCandidate) {
      const question = local.importCandidate.hotkeys
        ? "Replace all current strategies, the wallet, all hotkeys and your Telegram settings with this backup?"
        : "This is an older Quick Fill backup. Replace all current strategies, strategy hotkeys and the wallet with it? Main window hotkeys and Telegram stay as they are.";
      parts.push(h("div", { class: "metagent-sw-confirm", role: "alert" },
        h("p", { text: question }),
        h("div", { class: "metagent-sw-row" },
          h("button", {
            type: "button",
            id: "metagent-sw-import-keep",
            class: "metagent-btn-freset",
            text: "Keep current",
            onclick: () => { local.importCandidate = null; sw.render(); },
          }),
          h("button", { type: "button", id: "metagent-sw-import-replace", class: "metagent-btn-fapply", text: "Replace", onclick: confirmImport }),
        ),
      ));
    }
    if (local.importError) parts.push(h("p", { class: "metagent-sw-error", role: "alert", text: local.importError }));
    parts.push(h("p", { class: "metagent-sw-hint", text: "The file contains your Telegram bot token. Don't share it or upload it anywhere." }));
    return card("Backup", "Saves your strategies, wallet address, all hotkeys, Telegram settings and colours. They stay in this browser only, so save a file before uninstalling or moving to another computer. Filters and the watchlist aren't included.", ...parts);
  }

  function exportBackup() {
    MetAgent.getNotificationSettings((tg) => {
      const text = MetAgent.backup.build({
        quickfill: sw.qf,
        hotkeys: MetAgent.state.hotkeys,
        telegram: { token: tg.metagent_tg_token, chatId: tg.metagent_tg_chat_id, enabled: tg.metagent_tg_enabled !== false },
        theme: MetAgent.getThemeId(),
      });
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = h("a", { href: url, download: MetAgent.backup.FILE_NAME });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      sw.setMessage("Backup saved to your downloads.", "ok");
    });
  }

  function onImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = ""; // Choosing the same file again still triggers change
    if (!file) return;
    local.importCandidate = null;
    local.importError = null;
    if (file.size > 256 * 1024) {
      local.importError = "This file is too large to be a MetAgent backup.";
      sw.render();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = MetAgent.backup.parse(String(reader.result));
      if (result.error) local.importError = result.error;
      else local.importCandidate = result;
      sw.render();
      document.getElementById(local.importCandidate ? "metagent-sw-import-keep" : "metagent-sw-import")?.focus();
    };
    reader.onerror = () => {
      local.importError = "Couldn't read this file.";
      sw.render();
    };
    reader.readAsText(file);
  }

  async function confirmImport() {
    const candidate = local.importCandidate;
    local.importCandidate = null;
    const saved = await sw.saveQf(() => candidate.quickfill);
    if (saved) {
      // Quick Fill is written first: if that fails, nothing else changes
      let hotkeysStored = true;
      if (candidate.hotkeys) {
        hotkeysStored = await MetAgent.saveHotkeys(candidate.hotkeys);
        MetAgent.updateHeaderTooltips();
      }
      if (candidate.telegram) {
        MetAgent.saveNotificationSettings({
          tgToken: candidate.telegram.token,
          tgChatId: candidate.telegram.chatId,
          tgEnabled: candidate.telegram.enabled,
        });
      }
      if (candidate.theme) MetAgent.saveTheme(candidate.theme);
      sw.panes.hotkeys?.discardAll?.();
      sw.panes.dlmm?.discardAll?.();
      sw.panes.createDlmm?.discardAll?.();
      sw.panes.createDamm?.discardAll?.();
      sw.panes.damm?.discardAll?.();
      if (hotkeysStored) sw.setMessage("Backup restored.", "ok");
      else sw.setMessage("Backup restored, but the main window hotkeys couldn't be saved.", "error");
    }
    sw.render();
    document.getElementById("metagent-sw-import")?.focus();
  }

  sw.panes.general = {
    render() {
      return [
        h("p", { class: "metagent-sw-intro", text: "Quick Fill fills Meteora's forms from your saved strategies. It never submits: your wallet always confirms the last step." }),
        renderTheme(),
        renderWallet(),
        renderBackup(),
      ];
    },
    actions() {
      return [h("span", { class: "metagent-sw-hint", text: "Changes here save automatically." })];
    },
    onLeave() {
      local.walletNote = null;
      local.importError = null;
      local.importCandidate = null;
    },
  };
})();
