/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings backup file
   One JSON file with the Quick Fill settings (strategies, wallet,
   strategy hotkeys), the main window hotkeys, the Telegram and
   Discord settings, the colour preset and the window corner. Filters
   and the watchlist are not part of it. Discord is optional on import
   (files from before it leave Discord as it is).
   Pure functions (no DOM, no storage), so the tests can load them.
   Older Quick Fill-only files ("metagent-quickfill", version 1)
   still import and leave hotkeys and Telegram untouched.
   Imported files are user-controlled: everything is checked, and
   error messages never echo a value from the file.
   ────────────────────────────────────────────────────────────── */

import {
  isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake,
} from "../shared/protocol.js";
import { fromStored, findConflicts } from "../shared/hotkey.js";
import { WIDGET_CORNERS, DEFAULT_WIDGET_CORNER } from "../config.js";
import { themePresets } from "../theme.js";
import { defaultHotkeys } from "../state.js";
import { SETTINGS_VERSION, EXPORT_FORMAT, checkKey } from "../quickfill/validate.js";
import { parseImport, checkImportedSettings } from "../quickfill/defaults.js";

export const backup = {
  FORMAT: "metagent-backup",
  VERSION: 2,
  FILE_NAME: "metagent-backup.json",

  // The colour preset is optional in the file: a missing or unknown id leaves the current one
  checkTheme(input) {
    return typeof input === "string" && themePresets.some((p) => p.id === input) ? input : null;
  },

  // The window corner is optional too (src/widget/position.js)
  checkCorner(input) {
    return typeof input === "string" && WIDGET_CORNERS.includes(input) ? input : null;
  },

  build({ quickfill, hotkeys, telegram, discord, theme, corner }) {
    const main = {};
    for (const id of Object.keys(defaultHotkeys)) {
      const hk = hotkeys?.[id] || defaultHotkeys[id];
      main[id] = { code: hk.code, keyChar: hk.keyChar, alt: !!hk.alt, ctrl: !!hk.ctrl, shift: !!hk.shift };
    }
    return JSON.stringify({
      format: backup.FORMAT,
      version: backup.VERSION,
      quickfill: { ...quickfill, version: SETTINGS_VERSION },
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

  // Discord in a backup: missing in files from before Discord alerts (returns {}, nothing changes);
  // present, it must be valid like Telegram. Empty token or user id is fine (not set up).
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

  // All-or-nothing: returns { quickfill, hotkeys?, telegram?, discord?, theme?, corner? } or { error }.
  // hotkeys/telegram are missing for an old Quick Fill-only file; discord for a file from before
  // Discord alerts; theme and corner when the file has none or one this version doesn't know.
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
    if (data.version !== backup.VERSION) return { error: "This backup is from an unsupported version." };
    if (data.quickfill?.version !== SETTINGS_VERSION) return { error: "This backup has invalid Quick Fill settings." };

    const quickfill = checkImportedSettings(data.quickfill);
    if (quickfill.error) return quickfill;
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
      hotkeys: hotkeys.hotkeys,
      telegram: telegram.telegram,
      ...(discord.discord && { discord: discord.discord }),
      ...(theme && { theme }),
      ...(corner && { corner }),
    };
  },
};
