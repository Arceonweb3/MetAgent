/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: markup
   The window's fixed layout, built with h(): Settings' frame
   (header with the open section's name, a navigation rail, a pane,
   the footer) with three sections: Telegram, Discord, Watchlist.
   Each channel pane has a Setup | How to switch. modal.js wires the
   controls and fills saved values. Every pane stays in the DOM, so
   a watchlist change never redraws the fields someone is typing in.
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { icon } from "../ui/icons.js";
import { versionLabel } from "../ui/helpers.js";

const tgIcon = (size) => icon("telegram", { size });
const dcIcon = (size) => icon("discord", { size });
const clockIcon = (size) => icon("clock", { size });
const arrowIcon = () => icon("arrowUpRight", { size: 10, strokeWidth: 1.5 });
const eyeIcon = () => icon("eye", { size: 13 });

// The window's sections, in nav order. `title` is the header text while the section is open.
export const NOTIF_SECTIONS = Object.freeze([
  { id: "telegram", label: "Telegram", title: "Telegram alerts" },
  { id: "discord", label: "Discord", title: "Discord alerts" },
  { id: "watchlist", label: "Watchlist", title: "Watchlist" },
]);
const NAV_ICONS = { telegram: tgIcon, discord: dcIcon, watchlist: clockIcon };

// A link that opens a page in a new tab
const extLink = (href, ...children) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, ...children);
const b = (text) => h("b", { text });

// A numbered step of a guide
const step = (n, ...children) => h("li", { class: "metagent-guide-step-row" },
  h("span", { class: "metagent-guide-num", "aria-hidden": "true", text: String(n) }),
  h("div", null, ...children));

/**
 * One channel pane: the Setup | How to switch, the setup form and the guide.
 * fields: [{ key, label, placeholder, masked?, link }] (input id `metagent-<prefix>-<key>`);
 * link: { text, href } opens a page, { text, guide: true } opens How to.
 */
function channelPane({ id, prefix, name, icon: channelIcon, intro, fields, guide, guideNote = "" }) {
  const fieldRow = (field) => {
    const inputId = `metagent-${prefix}-${field.key}`;
    const link = field.link.guide
      ? h("button", { type: "button", class: "metagent-guide-link-btn", "data-open-guide": prefix }, h("span", { text: field.link.text }), arrowIcon())
      : h("a", { href: field.link.href, target: "_blank", rel: "noopener noreferrer", class: "metagent-guide-link-btn" }, h("span", { text: field.link.text }), arrowIcon());
    return h("div", { class: "metagent-sw-field" },
      h("div", { class: "metagent-notif-label-row" },
        h("label", { class: "metagent-sw-label", for: inputId, text: field.label }),
        link,
      ),
      h("div", { class: "metagent-input-wrap" },
        h("input", {
          type: "text",
          id: inputId,
          class: `metagent-sw-input metagent-sw-input-mono metagent-notif-input${field.masked ? " metagent-is-masked metagent-has-eye" : ""}`,
          placeholder: field.placeholder,
          autocomplete: "off",
          spellcheck: "false",
        }),
        field.masked && h("button", {
          class: "metagent-input-eye-btn",
          id: `${inputId}-eye`,
          type: "button",
          "aria-label": `Show or hide the ${field.label.toLowerCase()}`,
          "aria-pressed": "false",
        }, eyeIcon()),
      ),
    );
  };

  return h("section", {
    id: `metagent-notif-pane-${id}`,
    class: "metagent-sw-pane metagent-notif-pane is-hidden",
    role: "tabpanel",
    "aria-labelledby": `metagent-notif-tab-${id}`,
  },
    // Setup | How to
    h("div", { class: "metagent-sw-seg metagent-notif-seg", role: "group", "aria-label": `${name} view` },
      h("button", { type: "button", id: `metagent-${prefix}-view-setup`, class: "metagent-sw-seg-btn active", "aria-pressed": "true", "data-view": "setup" },
        h("span", { text: "Setup" })),
      h("button", { type: "button", id: `metagent-${prefix}-view-guide`, class: "metagent-sw-seg-btn", "aria-pressed": "false", "data-view": "guide" },
        h("span", { text: "How to" })),
    ),
    // Setup
    h("div", { class: "metagent-notif-view", id: `metagent-${prefix}-setup`, "data-view": "setup" },
      h("div", { class: "metagent-channel-head" },
        h("div", { class: `metagent-channel-icon is-${id}`, "aria-hidden": "true" }, channelIcon(16)),
        h("div", { class: "metagent-channel-text" },
          h("div", { class: "metagent-sw-card-title", text: `${name} alerts` }),
          h("p", { class: "metagent-sw-hint", text: intro }),
        ),
        h("div", { id: `metagent-${prefix}-status-chip`, class: "metagent-permission-chip is-setup", role: "status" },
          h("span", { class: "metagent-chip-content" },
            h("span", { class: "metagent-chip-dot" }),
            h("span", { text: "Setup Required" }),
          ),
        ),
        h("label", { class: "metagent-switch" },
          h("input", { type: "checkbox", id: `metagent-${prefix}-enabled`, class: "metagent-switch-input", role: "switch", "aria-label": `Send ${name} alerts`, checked: true }),
          h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" })),
        ),
      ),
      h("div", { class: "metagent-notif-fields" }, fields.map(fieldRow)),
      h("div", { class: "metagent-channel-actions" },
        h("p", { class: "metagent-sw-hint", text: "Saved automatically, only in this browser." }),
        h("button", { class: `metagent-channel-test-btn is-${id}`, id: `metagent-btn-test-${id}`, type: "button" },
          channelIcon(12),
          h("span", { text: `Test ${name}` }),
        ),
      ),
    ),
    // How to
    h("div", { class: "metagent-notif-view is-hidden", id: `metagent-${prefix}-guide`, "data-view": "guide" },
      h("ol", { class: "metagent-guide-steps" }, guide),
      guideNote && h("p", { class: "metagent-sw-hint", text: guideNote }),
    ),
  );
}

// The alerts window's card (header, nav, three panes, footer), as an element
export function notificationsWindowCard() {
  const nav = h("nav", { class: "metagent-sw-nav", "aria-label": "Alerts" },
    h("div", { class: "metagent-sw-nav-label", text: versionLabel("Alerts") }),
    h("div", { class: "metagent-sw-tabs", role: "tablist", "aria-orientation": "vertical", "aria-label": "Alert sections" },
      NOTIF_SECTIONS.map((s) => h("button", {
        type: "button",
        id: `metagent-notif-tab-${s.id}`,
        class: "metagent-sw-tab",
        role: "tab",
        "aria-selected": "false",
        "aria-controls": `metagent-notif-pane-${s.id}`,
        tabindex: "-1",
        "data-section": s.id,
      },
        h("span", { class: "metagent-sw-tab-icon", "aria-hidden": "true" }, NAV_ICONS[s.id](15)),
        h("span", { class: "metagent-sw-tab-label" }, h("span", { text: s.label })),
        s.id === "watchlist" && h("span", { class: "metagent-notif-count-badge", id: "metagent-notif-tab-badge", "aria-label": "tokens watched", text: "0" }),
      )),
    ),
  );

  const telegram = channelPane({
    id: "telegram",
    prefix: "tg",
    name: "Telegram",
    icon: tgIcon,
    intro: "Your own bot messages you when a watched token gets a pool.",
    fields: [
      { key: "token", label: "Bot token", placeholder: "e.g. 7123456789:AAH_…", masked: true, link: { text: "From @BotFather", guide: true } },
      { key: "chatid", label: "Your chat ID", placeholder: "e.g. 123456789", link: { text: "From @userinfobot", href: "https://t.me/userinfobot" } },
    ],
    guide: [
      step(1, "Open ", extLink("https://t.me/BotFather", b("@BotFather"), " ↗"), " on Telegram, send ", h("code", { text: "/newbot" }),
        ", choose a display name and username, then copy the ", b("API token"), "."),
      step(2, "Open ", extLink("https://t.me/userinfobot", b("@userinfobot"), " ↗"), " and send any message to get your numerical ", b("chat ID"), "."),
      step(3, b("Start your bot:"), " search your new bot in Telegram and tap ", b("/start"), " so Telegram allows it to message you."),
      step(4, "Paste the token and chat ID into ", b("Setup"), " and press ", b("Test Telegram"), "."),
    ],
  });

  const discord = channelPane({
    id: "discord",
    prefix: "dc",
    name: "Discord",
    icon: dcIcon,
    intro: "Your own bot DMs you when a watched token gets a pool.",
    fields: [
      { key: "token", label: "Bot token", placeholder: "e.g. MTIz…Gx2a.Yb…", masked: true, link: { text: "Developer Portal", href: "https://discord.com/developers/applications" } },
      { key: "userid", label: "Your user ID", placeholder: "e.g. 123456789012345678", link: { text: "How to find it", guide: true } },
    ],
    guide: [
      step(1, "In the ", extLink("https://discord.com/developers/applications", b("Developer Portal"), " ↗"), " create a ", b("New Application"),
        ", then under ", b("Bot"), " press ", b("Reset Token"), " and copy it."),
      step(2, "Under ", b("Installation"), ", add the scope ", h("code", { text: "bot" }), " to ", b("Guild Install"),
        ", open the ", b("Install Link"), " and add the bot to a server you're in."),
      step(3, "In Discord turn on ", b("Settings → Advanced → Developer Mode"), ", then right-click your name and choose ", b("Copy User ID"), "."),
      step(4, "Paste both into ", b("Setup"), " and press ", b("Test Discord"), ". The first test also logs the bot in to Discord once, which Discord requires."),
    ],
    guideNote: "DMs arrive only while you share a server with the bot and that server allows DMs from its members.",
  });

  const watchlistPane = h("section", {
    id: "metagent-notif-pane-watchlist",
    class: "metagent-sw-pane metagent-notif-pane is-hidden",
    role: "tabpanel",
    "aria-labelledby": "metagent-notif-tab-watchlist",
  },
    h("div", { class: "metagent-watchlist-header" },
      h("span", { class: "metagent-watchlist-title", id: "metagent-watchlist-header-text", text: "Active Watchlist" }),
      h("button", { class: "metagent-watchlist-clear-btn", id: "metagent-btn-clear-watchlist", type: "button", text: "Clear All" }),
    ),
    h("div", { id: "metagent-pending-notifs-list" }), /* Pending items rendered here */
  );

  return h("div", { class: "metagent-modal-card metagent-notifications-card", id: "metagent-notifications-card", "aria-labelledby": "metagent-notif-title" },
    h("div", { class: "metagent-modal-header" },
      h("div", { class: "metagent-modal-title-wrap" },
        h("h2", { id: "metagent-notif-title", class: "metagent-modal-title", text: NOTIF_SECTIONS[0].title }),
      ),
      h("button", { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-notifications", type: "button", "aria-label": "Close Alerts" },
        icon("close", { size: 8 }),
      ),
    ),
    h("div", { class: "metagent-sw-layout" }, nav, telegram, discord, watchlistPane),
    h("div", { class: "metagent-modal-footer metagent-notif-footer" },
      h("div", { class: "metagent-autosave-tag", id: "metagent-autosave-indicator", role: "status", "aria-live": "polite" },
        h("span", { class: "metagent-autosave-dot" }),
        h("span", { text: "Saved automatically ✓" }),
      ),
      h("button", { class: "metagent-btn-done", id: "metagent-btn-save-notifications", type: "button", text: "Done" }),
    ),
  );
}
