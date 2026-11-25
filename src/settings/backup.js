/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings backup file (v3)
   One JSON file with both Quick Fill stores (Meteora + Delta,
   including Solana and EVM public wallet addresses and shared
   strategy hotkeys), the chain allowlist, per-chain pool filters,
   main window hotkeys, Telegram and Discord settings, the colour
   preset and the window corner. Watchlist is not part of it.
   Pure functions (no DOM, no storage), so tests can load them.
   Older MetAgent formats still import:
     - metagent-quickfill v1 (Quick Fill only)
     - metagent-backup v2    (leaves Delta QF, chains & filters as-is)
   Imported files are user-controlled: everything is checked, and
   error messages never echo a value from the file.
   ────────────────────────────────────────────────────────────── */

import {
  isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { SUPPORTED_CHAIN_SET, sanitizeEnabledChains } from "../shared/chains.js";
import { fromStored, findConflicts } from "../shared/hotkey.js";
import { WIDGET_CORNERS, DEFAULT_WIDGET_CORNER } from "../config.js";
import { themePresets } from "../theme.js";
import { defaultHotkeys, sanitizeFiltersByChain } from "../state.js";
import { SETTINGS_VERSION, EXPORT_FORMAT, checkKey } from "../quickfill/validate.js";
import {
  parseImport, checkImportedSettings, checkImportedDeltaSettings,
  defaultDeltaSettings, sanitizeDeltaSettings,
} from "../quickfill/defaults.js";

export const backup = {
  FORMAT: "metagent-backup",
  VERSION: 3,
  FILE_NAME: "metagent-backup.json",

  checkTheme(input) {
    return typeof input === "string" && themePresets.some((p) => p.id === input) ? input : null;
  },

  checkCorner(input) {
    return typeof input === "string" && WIDGET_CORNERS.includes(input) ? input : null;
  },

  build({ quickfill, quickfillDelta, enabledChains, filters, hotkeys, telegram, discord, theme, corner }) {
    const main = {};
    for (const id of Object.keys(defaultHotkeys)) {
      const hk = hotkeys?.[id] || defaultHotkeys[id];
      main[id] = { code: hk.code, keyChar: hk.keyChar, alt: !!hk.alt, ctrl: !!hk.ctrl, shift: !!hk.shift };
    }
    const delta = sanitizeDeltaSettings(quickfillDelta || defaultDeltaSettings());
    return JSON.stringify({
      format: backup.FORMAT,
      version: backup.VERSION,
      quickfill: { ...quickfill, version: SETTINGS_VERSION },
      quickfillDelta: { ...delta, version: SETTINGS_VERSION },
      enabledChains: sanitizeEnabledChains(enabledChains),
      filters: sanitizeFiltersByChain(filters),
      hotkeys: main,
      telegram: {
        token: String(telegram?.token || "").trim(),
        chatId: String(telegram?.chatId || "").trim(),
        enabled: telegram?.enabled !== false,
      },
      discord: {
        token: String(discord?.token || "").trim(),
        userId: String(discord?.userId || "").trim(),
        enabled: discord?.enabled !== false,
      },
      theme: backup.checkTheme(theme) || "default",
      corner: backup.checkCorner(corner) || DEFAULT_WIDGET_CORNER,
    }, null, 2);
  },

  // Every main window action must be present; names and descriptions come from the defaults, never the file
  checkMainHotkeys(input) {
    const invalid = { error: "This backup has invalid main window hotkeys." };
    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
    const out = {};
    for (const [id, def] of Object.entries(defaultHotkeys)) {
      const hk = fromStored(input[id], def);
      if (!hk || checkKey(hk)) return invalid;
      out[id] = hk;
    }
    if (Object.keys(findConflicts(out)).length) return { error: "Two main window hotkeys in this backup use the same keys." };
    return { hotkeys: out };
  },

  checkTelegram(input) {
    if (!input || typeof input !== "object") return { error: "This backup has invalid Telegram settings." };
    const token = typeof input.token === "string" ? input.token.trim() : null;
    const chatId = typeof input.chatId === "string" ? input.chatId.trim() : null;
    if (token === null || (token && !isTelegramBotToken(token))) return { error: "The Telegram bot token in this backup is invalid." };
    if (chatId === null || (chatId && !isTelegramChatId(chatId))) return { error: "The Telegram chat ID in this backup is invalid." };
    if (typeof input.enabled !== "boolean") return { error: "This backup has invalid Telegram settings." };
    return { telegram: { token, chatId, enabled: input.enabled } };
  },

  checkDiscord(input) {
    if (input === undefined) return {};
    const invalid = { error: "This backup has invalid Discord settings." };
    if (!input || typeof input !== "object") return invalid;
    const token = typeof input.token === "string" ? input.token.trim() : null;
    const userId = typeof input.userId === "string" ? input.userId.trim() : null;
    if (token === null || (token && !isDiscordBotToken(token))) return { error: "The Discord bot token in this backup is invalid." };
    if (userId === null || (userId && !isDiscordSnowflake(userId))) return { error: "The Discord user ID in this backup is invalid." };
    if (typeof input.enabled !== "boolean") return invalid;
    return { discord: { token, userId, enabled: input.enabled } };
  },

  checkEnabledChains(input) {
    if (input === undefined) return {};
    const invalid = { error: "This backup has invalid chain settings." };
    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
    for (const [k, v] of Object.entries(input)) {
      if (!SUPPORTED_CHAIN_SET.has(k) || typeof v !== "boolean") return invalid;
    }
    return { enabledChains: sanitizeEnabledChains(input) };
  },

  checkFilters(input) {
    if (input === undefined) return {};
    const invalid = { error: "This backup has invalid filter settings." };
    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
    for (const [k, v] of Object.entries(input)) {
      if (!SUPPORTED_CHAIN_SET.has(k) || !v || typeof v !== "object" || Array.isArray(v)) return invalid;
    }
    return { filters: sanitizeFiltersByChain(input) };
  },

  // All-or-nothing: returns { quickfill, quickfillDelta?, enabledChains?, filters?, hotkeys?, telegram?, discord?, theme?, corner? } or { error }.
  parse(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: "This file isn't valid JSON." };
    }
    if (data?.format === EXPORT_FORMAT) {
      const legacy = parseImport(text);
      return legacy.error ? legacy : { quickfill: legacy.settings };
    }
    if (!data || typeof data !== "object" || data.format !== backup.FORMAT) return { error: "This isn't a MetAgent backup." };
    if (data.version !== 2 && data.version !== backup.VERSION) return { error: "This backup is from an unsupported version." };
    if (data.quickfill?.version !== SETTINGS_VERSION) return { error: "This backup has invalid Quick Fill settings." };

    const quickfill = checkImportedSettings(data.quickfill);
    if (quickfill.error) return quickfill;

    let quickfillDelta = {};
    if (data.version === 3) {
      if (data.quickfillDelta?.version !== SETTINGS_VERSION) return { error: "This backup has invalid Delta Quick Fill settings." };
      const checkedDelta = checkImportedDeltaSettings(data.quickfillDelta);
      if (checkedDelta.error) return checkedDelta;
      quickfillDelta = { quickfillDelta: checkedDelta.settings };
    }

    const enabledChains = data.version === 3 ? backup.checkEnabledChains(data.enabledChains) : {};
    if (enabledChains.error) return enabledChains;
    const filters = data.version === 3 ? backup.checkFilters(data.filters) : {};
    if (filters.error) return filters;

    const hotkeys = backup.checkMainHotkeys(data.hotkeys);
    if (hotkeys.error) return hotkeys;
    const telegram = backup.checkTelegram(data.telegram);
    if (telegram.error) return telegram;
    const discord = backup.checkDiscord(data.discord);
    if (discord.error) return discord;
    const theme = backup.checkTheme(data.theme);
    const corner = backup.checkCorner(data.corner);
    return {
      quickfill: quickfill.settings,
      ...quickfillDelta,
      ...(enabledChains.enabledChains && { enabledChains: enabledChains.enabledChains }),
      ...(filters.filters && { filters: filters.filters }),
      hotkeys: hotkeys.hotkeys,
      telegram: telegram.telegram,
      ...(discord.discord && { discord: discord.discord }),
      ...(theme && { theme }),
      ...(corner && { corner }),
    };
  },
};
