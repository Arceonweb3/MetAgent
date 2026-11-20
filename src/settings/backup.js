/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings backup file
   One JSON file with the Quick Fill settings (strategies, wallet,
   strategy hotkeys), the main window hotkeys, the Telegram and
   Discord settings, the colour preset and the window corner. Filters and the watchlist are
   not part of it. Discord is optional on import (files from before it leave Discord as it is).
   Pure functions (no DOM, no storage), so the tests can load them.
   Older Quick Fill-only files ("metagent-quickfill", version 1)
   still import and leave hotkeys and Telegram untouched.
   Imported files are user-controlled: everything is checked, and
   error messages never echo a value from the file.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const backup = MetAgent.backup = {};
  backup.FORMAT = "metagent-backup";
  backup.VERSION = 2;
  backup.FILE_NAME = "metagent-backup.json";

  const TG_TOKEN = /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/;
  const TG_CHAT = /^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})$/;

  // The colour preset is optional in the file: a missing or unknown id leaves the current one
  backup.checkTheme = function(input) {
    return typeof input === "string" && MetAgent.themePresets?.some((p) => p.id === input) ? input : null;
  };

  // The window corner is optional too (src/widget/position.js)
  backup.checkCorner = function(input) {
    return typeof input === "string" && MetAgent.WIDGET_CORNERS.includes(input) ? input : null;
  };

  backup.build = function({ quickfill, hotkeys, telegram, discord, theme, corner }) {
    const main = {};
    for (const id of Object.keys(MetAgent.defaultHotkeys)) {
      const hk = hotkeys?.[id] || MetAgent.defaultHotkeys[id];
      main[id] = { code: hk.code, keyChar: hk.keyChar, alt: !!hk.alt, ctrl: !!hk.ctrl, shift: !!hk.shift };
    }
    return JSON.stringify({
      format: backup.FORMAT,
      version: backup.VERSION,
      quickfill: { ...quickfill, version: MetAgent.qf.SETTINGS_VERSION },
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
      corner: backup.checkCorner(corner) || MetAgent.DEFAULT_WIDGET_CORNER,
    }, null, 2);
  };

  // Every main window action must be present; names and descriptions come from the defaults, never the file
  backup.checkMainHotkeys = function(input) {
    const invalid = { error: "This backup has invalid main window hotkeys." };
    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
    const out = {};
    for (const [id, def] of Object.entries(MetAgent.defaultHotkeys)) {
      const hk = MetAgent.hotkey.fromStored(input[id], def);
      if (!hk) return invalid;
      out[id] = hk;
    }
    if (Object.keys(MetAgent.hotkey.findConflicts(out)).length) return { error: "Two main window hotkeys in this backup use the same keys." };
    return { hotkeys: out };
  };

  backup.checkTelegram = function(input) {
    if (!input || typeof input !== "object") return { error: "This backup has invalid Telegram settings." };
    const token = typeof input.token === "string" ? input.token.trim() : null;
    const chatId = typeof input.chatId === "string" ? input.chatId.trim() : null;
    if (token === null || (token && !TG_TOKEN.test(token))) return { error: "The Telegram bot token in this backup is invalid." };
    if (chatId === null || (chatId && !TG_CHAT.test(chatId))) return { error: "The Telegram chat ID in this backup is invalid." };
    if (typeof input.enabled !== "boolean") return { error: "This backup has invalid Telegram settings." };
    return { telegram: { token, chatId, enabled: input.enabled } };
  };

  // Discord in a backup: missing in files from before Discord alerts (returns {}, nothing changes);
  // present, it must be valid like Telegram. Empty token or user id is fine (not set up).
  backup.checkDiscord = function(input) {
    if (input === undefined) return {};
    const invalid = { error: "This backup has invalid Discord settings." };
    if (!input || typeof input !== "object") return invalid;
    const token = typeof input.token === "string" ? input.token.trim() : null;
    const userId = typeof input.userId === "string" ? input.userId.trim() : null;
    if (token === null || (token && !MetAgent.isDiscordBotToken(token))) return { error: "The Discord bot token in this backup is invalid." };
    if (userId === null || (userId && !MetAgent.isDiscordSnowflake(userId))) return { error: "The Discord user ID in this backup is invalid." };
    if (typeof input.enabled !== "boolean") return invalid;
    return { discord: { token, userId, enabled: input.enabled } };
  };

  // All-or-nothing: returns { quickfill, hotkeys?, telegram?, discord?, theme?, corner? } or { error }.
  // hotkeys/telegram are missing for an old Quick Fill-only file; discord for a file from before
  // Discord alerts; theme and corner when the file has none or one this version doesn't know.
  backup.parse = function(text) {
    const qf = MetAgent.qf;
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: "This file isn't valid JSON." };
    }
    if (data?.format === qf.EXPORT_FORMAT) {
      const legacy = qf.parseImport(text);
      return legacy.error ? legacy : { quickfill: legacy.settings };
    }
    if (!data || typeof data !== "object" || data.format !== backup.FORMAT) return { error: "This isn't a MetAgent backup." };
    if (data.version !== backup.VERSION) return { error: "This backup is from an unsupported version." };
    if (data.quickfill?.version !== qf.SETTINGS_VERSION) return { error: "This backup has invalid Quick Fill settings." };

    const quickfill = qf.checkImportedSettings(data.quickfill);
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
  };
})();
