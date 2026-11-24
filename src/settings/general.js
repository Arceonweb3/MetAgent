/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: General pane
   Colour preset (presets and painting in src/theme.js), window
   corner (src/widget/position.js), public wallet address
   (read-only use: token balances) and the settings backup
   (export / import, file format in backup.js).
   ────────────────────────────────────────────────────────────── */

import { h, WIDGET_CORNERS } from "../config.js";
import { CHAINS, SUPPORTED_CHAIN_SLUGS, isEvmChain } from "../shared/chains.js";
import { $, shadowHost } from "../ui/shadow.js";
import { themePresets, getThemeId, saveTheme } from "../theme.js";
import { state } from "../state.js";
import { saveHotkeys } from "../widget/hotkey-store.js";
import { getWidgetCorner, saveWidgetCorner } from "../widget/position.js";
import { getEnabledChains, setChainEnabled, requestEvmHostPermissions } from "../widget/chains-store.js";
import {
  getNotificationSettings, saveNotificationSettings,
  getDiscordSettings, saveDiscordSettings,
} from "../notifications/storage.js";
import { checkWallet } from "../quickfill/validate.js";
import { settingsUi as sw } from "./window.js";
import { backup } from "./backup.js";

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
  const current = getThemeId();
  const group = h("div", {
    class: "metagent-sw-theme-grid",
    role: "radiogroup",
    "aria-labelledby": "metagent-sw-theme-title",
    onkeydown: onThemeKey,
  }, themePresets.map((p) => {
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
      h("span", { class: "metagent-sw-theme-name", text: p.name }),
    );
  }));
  return h("div", { class: "metagent-filter-card metagent-sw-card" },
    h("h3", { id: "metagent-sw-theme-title", class: "metagent-sw-card-title", text: "Colours" }),
    group,
  );
}

function selectTheme(id, { focus = false } = {}) {
  saveTheme(id);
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
  const ids = themePresets.map((p) => p.id);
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

// ── Window position: a 2×2 radio group; arrows move across the grid like the corners on screen ──
const CORNER_LABELS = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

function renderCorner() {
  const current = getWidgetCorner();
  const group = h("div", {
    class: "metagent-sw-corner-grid",
    role: "radiogroup",
    "aria-labelledby": "metagent-sw-corner-title",
    onkeydown: onCornerKey,
  }, WIDGET_CORNERS.map((corner) => {
    const checked = corner === current;
    return h("button", {
      type: "button",
      id: `metagent-sw-corner-${corner}`,
      class: "metagent-sw-corner",
      role: "radio",
      "aria-checked": String(checked),
      tabindex: checked ? "0" : "-1",
      "data-corner": corner,
      onclick: () => selectCorner(corner),
    },
      h("span", { class: "metagent-sw-corner-screen", "aria-hidden": "true" }),
      h("span", { class: "metagent-sw-corner-name", text: CORNER_LABELS[corner] }),
    );
  }));
  return h("div", { class: "metagent-filter-card metagent-sw-card" },
    h("h3", { id: "metagent-sw-corner-title", class: "metagent-sw-card-title", text: "Window position" }),
    h("p", { class: "metagent-sw-hint", text: "Bottom right by default. Collapsing folds the window toward its edge: up at the top, down at the bottom." }),
    group,
  );
}

function selectCorner(corner, { focus = false } = {}) {
  saveWidgetCorner(corner);
  const group = sw.root?.querySelector(".metagent-sw-corner-grid");
  if (!group) return;
  for (const btn of group.querySelectorAll(".metagent-sw-corner")) {
    const on = btn.dataset.corner === corner;
    btn.setAttribute("aria-checked", String(on));
    btn.tabIndex = on ? 0 : -1;
    if (on && focus) btn.focus();
  }
}

// Left/Right switch the side, Up/Down the edge, Home/End jump to the first/last corner
function onCornerKey(e) {
  const at = e.target.dataset?.corner;
  if (!WIDGET_CORNERS.includes(at)) return;
  let [edge, side] = at.split("-");
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") side = side === "left" ? "right" : "left";
  else if (e.key === "ArrowUp" || e.key === "ArrowDown") edge = edge === "top" ? "bottom" : "top";
  else if (e.key === "Home") [edge, side] = WIDGET_CORNERS[0].split("-");
  else if (e.key === "End") [edge, side] = WIDGET_CORNERS.at(-1).split("-");
  else return;
  e.preventDefault();
  selectCorner(`${edge}-${side}`, { focus: true });
}

function renderChains() {
  const enabled = getEnabledChains();
  const rows = SUPPORTED_CHAIN_SLUGS.map((slug) => {
    const chain = CHAINS[slug];
    const id = `metagent-sw-chain-${slug}`;
    const checked = enabled[slug] !== false;
    return h("label", { class: "metagent-sw-chain-row", for: id },
      h("span", { class: "metagent-sw-chain-info" },
        h("span", { class: `metagent-chain-badge is-${slug}`, "aria-hidden": "true", text: chain.badge }),
        h("span", { class: "metagent-sw-chain-name", text: chain.label }),
      ),
      h("span", { class: "metagent-switch" },
        h("input", {
          id,
          type: "checkbox",
          class: "metagent-switch-input",
          role: "switch",
          "aria-label": `${chain.label} (${chain.badge})`,
          checked,
          onchange: async (e) => {
            const on = e.target.checked;
            if (on && isEvmChain(slug)) requestEvmHostPermissions();
            await setChainEnabled(slug, on);
          },
        }),
        h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" })),
      ),
    );
  });
  return card("Chains", "Toggle which chains MetAgent scans and alerts on. Watchlist entries for disabled chains pause until re-enabled.",
    h("div", { class: "metagent-sw-chains-grid" }, rows),
  );
}

function renderWallet() {
  const id = "metagent-sw-wallet";
  const note = local.walletNote || {
    text: "Public address only. Never paste a private key or seed phrase.",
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
  const error = checkWallet(value);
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
      ? `Replace all current strategies, the wallet, all hotkeys and your ${local.importCandidate.discord ? "Telegram and Discord" : "Telegram"} settings with this backup?`
      : "This is an older Quick Fill backup. Replace all current strategies, strategy hotkeys and the wallet with it? Main window hotkeys, Telegram and Discord stay as they are.";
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
  parts.push(h("p", { class: "metagent-sw-hint", text: "The file contains your Telegram and Discord bot tokens. Don't share it or upload it anywhere." }));
  return card("Backup", "Strategies, wallet, hotkeys, Telegram, Discord, colours and window position. Stored only in this browser. Filters and watchlist not included.", ...parts);
}

function exportBackup() {
  Promise.all([getNotificationSettings(), getDiscordSettings()]).then(([tg, dc]) => {
    const text = backup.build({
      quickfill: sw.qf,
      hotkeys: state.hotkeys,
      telegram: { token: tg.token, chatId: tg.chatId, enabled: tg.enabled },
      discord: { token: dc.token, userId: dc.userId, enabled: dc.enabled },
      theme: getThemeId(),
      corner: getWidgetCorner(),
    });
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = h("a", { href: url, download: backup.FILE_NAME });
    shadowHost().append(link);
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
    const result = backup.parse(String(reader.result));
    if (result.error) local.importError = result.error;
    else local.importCandidate = result;
    sw.render();
    $(local.importCandidate ? "metagent-sw-import-keep" : "metagent-sw-import")?.focus();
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
      // The header tooltips follow through storage.onChanged (src/runtime/listeners.js)
      hotkeysStored = await saveHotkeys(candidate.hotkeys);
    }
    let telegramStored = true;
    if (candidate.telegram) {
      telegramStored = await saveNotificationSettings({
        token: candidate.telegram.token,
        chatId: candidate.telegram.chatId,
        enabled: candidate.telegram.enabled,
      });
    }
    let discordStored = true;
    if (candidate.discord) {
      discordStored = await saveDiscordSettings({
        token: candidate.discord.token,
        userId: candidate.discord.userId,
        enabled: candidate.discord.enabled,
      });
    }
    if (candidate.theme) await saveTheme(candidate.theme);
    if (candidate.corner) await saveWidgetCorner(candidate.corner);
    sw.panes.hotkeys?.discardAll?.();
    sw.panes.dlmm?.discardAll?.();
    sw.panes.createDlmm?.discardAll?.();
    sw.panes.createDamm?.discardAll?.();
    sw.panes.damm?.discardAll?.();
    const failed = [!hotkeysStored && "the main window hotkeys", !telegramStored && "the Telegram settings", !discordStored && "the Discord settings"].filter(Boolean);
    if (!failed.length) sw.setMessage("Backup restored.", "ok");
    else sw.setMessage(`Backup restored, but ${failed.join(", ").replace(/, ([^,]*)$/, " and $1")} couldn't be saved.`, "error");
  }
  sw.render();
  $("metagent-sw-import")?.focus();
}

sw.panes.general = {
  render() {
    return [
      renderTheme(),
      renderCorner(),
      renderChains(),
      renderWallet(),
      renderBackup(),
    ];
  },
  actions() {
    return [];
  },
  onLeave() {
    local.walletNote = null;
    local.importError = null;
    local.importCandidate = null;
  },
};
