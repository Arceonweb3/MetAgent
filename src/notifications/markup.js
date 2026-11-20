/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: markup
   The window's fixed layout, built with MetAgent.h: Settings' frame
   (header with the open section's name, a navigation rail, a pane,
   the footer) with three sections: Telegram, Discord, Watchlist.
   Each channel pane has a Setup | How to switch. modal.js wires the
   controls and fills saved values. Every pane stays in the DOM, so
   a watchlist change never redraws the fields someone is typing in.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Telegram and Discord logos (nav, channel heading, test buttons)
const TG_PATH = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z";
const DC_PATH = "M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 00.031.057 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";
const logo = (path) => (size) => MetAgent.svg(MetAgent.html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"></path></svg>`);
const tgIcon = logo(TG_PATH);
const dcIcon = logo(DC_PATH);
const clockIcon = (size) => MetAgent.svg(MetAgent.html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`);
const arrowIcon = () => MetAgent.svg(MetAgent.html`<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17l9.2-9.2M17 17V8H8"></path></svg>`);
const eyeIcon = () => MetAgent.svg(MetAgent.html`<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`);

// The window's sections, in nav order. `title` is the header text while the section is open.
MetAgent.NOTIF_SECTIONS = Object.freeze([
  { id: "telegram", label: "Telegram", title: "Telegram alerts" },
  { id: "discord", label: "Discord", title: "Discord alerts" },
  { id: "watchlist", label: "Watchlist", title: "Watchlist" },
]);
const NAV_ICONS = { telegram: tgIcon, discord: dcIcon, watchlist: clockIcon };

function versionLabel() {
  try {
    const version = MetAgent.extApi?.runtime?.getManifest?.().version;
    return version ? `Alerts · v${version}` : "Alerts";
  } catch {
    return "Alerts";
  }
}

// A link that opens a page in a new tab
const extLink = (href, ...children) => MetAgent.h("a", { href, target: "_blank", rel: "noopener noreferrer" }, ...children);
const b = (text) => MetAgent.h("b", { text });

// A numbered step of a guide
const step = (n, ...children) => MetAgent.h("li", { class: "metagent-guide-step-row" },
  MetAgent.h("span", { class: "metagent-guide-num", "aria-hidden": "true", text: String(n) }),
  MetAgent.h("div", null, ...children));

/**
 * One channel pane: the Setup | How to switch, the setup form and the guide.
 * fields: [{ key, label, placeholder, masked?, link }] (input id `metagent-<prefix>-<key>`);
 * link: { text, href } opens a page, { text, guide: true } opens How to.
 */
function channelPane({ id, prefix, name, icon, intro, fields, guide, guideNote }) {
  const { h } = MetAgent;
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
        h("div", { class: `metagent-channel-icon is-${id}`, "aria-hidden": "true" }, icon(16)),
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
          icon(12),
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
MetAgent.notificationsWindowCard = function() {
  const { h } = MetAgent;

  const nav = h("nav", { class: "metagent-sw-nav", "aria-label": "Alerts" },
    h("div", { class: "metagent-sw-nav-label", text: versionLabel() }),
    h("div", { class: "metagent-sw-tabs", role: "tablist", "aria-orientation": "vertical", "aria-label": "Alert sections" },
      MetAgent.NOTIF_SECTIONS.map((s) => h("button", {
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

  const watchlist = h("section", {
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
        h("h2", { id: "metagent-notif-title", class: "metagent-modal-title", text: MetAgent.NOTIF_SECTIONS[0].title }),
      ),
      h("button", { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-notifications", type: "button", "aria-label": "Close Alerts" },
        MetAgent.icon("close", { size: 8 }),
      ),
    ),
    h("div", { class: "metagent-sw-layout" }, nav, telegram, discord, watchlist),
    h("div", { class: "metagent-modal-footer metagent-notif-footer" },
      h("div", { class: "metagent-autosave-tag", id: "metagent-autosave-indicator", role: "status", "aria-live": "polite" },
        h("span", { class: "metagent-autosave-dot" }),
        h("span", { text: "Saved automatically ✓" }),
      ),
      h("button", { class: "metagent-btn-done", id: "metagent-btn-save-notifications", type: "button", text: "Done" }),
    ),
  );
};
})();
