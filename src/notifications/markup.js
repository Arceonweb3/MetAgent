/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: markup
   The window's fixed layout (Telegram setup, watchlist, guide), built
   with MetAgent.h. modal.js wires the controls and fills saved values.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Telegram logo, used by the header, tab, channel card, test button and guide
const TG_PATH = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z";
const tgIcon = (size) => MetAgent.svg(MetAgent.html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor"><path d="${TG_PATH}"></path></svg>`);

// The alerts window's card (header, tabs, three panes, footer), as an element
MetAgent.notificationsWindowCard = function() {
  const { h, html, svg } = MetAgent;
  return (
  h("div", { class: "metagent-modal-card metagent-notifications-card", id: "metagent-notifications-card" },
    // Modal Header
    h("div", { class: "metagent-modal-header" },
      h("div", { class: "metagent-modal-title-wrap" },
        h("div", { class: "metagent-modal-icon-badge" },
          tgIcon(14)
        ),
        h("div", null,
          h("div", { class: "metagent-modal-title", text: "Telegram Alerts & Watchlist" }),
          h("div", { class: "metagent-modal-subtitle", text: "Instant Meteora pool alerts sent to your phone" })
        )
      ),
      h("button", { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-notifications", "aria-label": "Close Notifications" },
        MetAgent.icon("close", { size: 8 })
      )
    ),
    // Segmented Navigation Pills
    h("div", { class: "metagent-notif-nav" },
      h("button", { class: "metagent-notif-tab active", id: "metagent-tab-btn-channels", type: "button" },
        tgIcon(12),
        " Telegram Setup"
      ),
      h("button", { class: "metagent-notif-tab", id: "metagent-tab-btn-watchlist", type: "button" },
        svg(html`<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>`),
        " Watchlist ",
        h("span", { class: "metagent-notif-count-badge", id: "metagent-notif-tab-badge", text: "0" })
      ),
      h("button", { class: "metagent-notif-tab", id: "metagent-tab-btn-guide", type: "button" },
        svg(html`<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`),
        " How to setup"
      )
    ),
    // Modal Body
    h("div", { class: "metagent-notif-body" },
      // PANE 1: Telegram Settings
      h("div", { class: "metagent-notif-pane metagent-stagger", id: "metagent-notif-pane-channels" },
        h("div", { class: "metagent-channel-card metagent-stagger" },
          // Channel Header
          h("div", { class: "metagent-channel-header" },
            h("div", { class: "metagent-channel-info" },
              h("div", { class: "metagent-channel-icon is-telegram" },
                tgIcon(17)
              ),
              h("div", null,
                h("div", { class: "metagent-channel-title", text: "Telegram Mobile Alerts" }),
                h("div", { class: "metagent-channel-subtitle", text: "Push notifications sent straight to your Telegram app" })
              )
            ),
            h("div", { class: "metagent-channel-header-right" },
              h("div", { id: "metagent-tg-status-chip", class: "metagent-permission-chip is-setup" },
                h("span", { class: "metagent-chip-content" },
                  h("span", { class: "metagent-chip-dot" }),
                  " ",
                  h("span", { text: "Setup Required" })
                )
              ),
              h("label", { class: "metagent-switch" },
                h("input", { type: "checkbox", id: "metagent-tg-enabled", class: "metagent-switch-input", role: "switch", "aria-label": "Send Telegram alerts", checked: true }),
                h("span", { class: "metagent-switch-track" },
                  h("span", { class: "metagent-switch-thumb" })
                )
              )
            )
          ),
          // Double-Bezel Credential Inputs
          h("div", { class: "metagent-inputs-container" },
            // Bot Token Input
            h("div", { class: "metagent-input-group" },
              h("div", { class: "metagent-input-label-row" },
                h("span", { class: "metagent-input-label", text: "Bot Token" }),
                h("button", { class: "metagent-guide-link-btn", id: "metagent-guide-toggle", type: "button" },
                  h("span", { text: "From @BotFather" }),
                  svg(html`<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17l9.2-9.2M17 17V8H8"></path></svg>`)
                )
              ),
              h("div", { class: "metagent-input-wrap" },
                h("div", { class: "metagent-input-icon" },
                  svg(html`<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"></path></svg>`)
                ),
                h("input", { type: "text", id: "metagent-tg-token", class: "metagent-input-field metagent-is-masked", placeholder: "e.g. 7123456789:AAH_…", autocomplete: "off", spellcheck: "false" }),
                h("button", { class: "metagent-input-eye-btn", id: "metagent-tg-token-eye", type: "button", "aria-label": "Toggle token visibility" },
                  svg(html`<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`)
                )
              )
            ),
            // Chat ID Input
            h("div", { class: "metagent-input-group" },
              h("div", { class: "metagent-input-label-row" },
                h("span", { class: "metagent-input-label", text: "Your Chat ID" }),
                " ",
                h("a", { href: "https://t.me/userinfobot", target: "_blank", rel: "noopener noreferrer", class: "metagent-guide-link-btn" },
                  h("span", { text: "From @userinfobot" }),
                  svg(html`<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17l9.2-9.2M17 17V8H8"></path></svg>`)
                )
              ),
              h("div", { class: "metagent-input-wrap" },
                h("div", { class: "metagent-input-icon" },
                  svg(html`<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>`)
                ),
                h("input", { type: "text", id: "metagent-tg-chatid", class: "metagent-input-field", placeholder: "e.g. 123456789", autocomplete: "off", spellcheck: "false" })
              )
            )
          ),
          // Action Strip: Auto-save status + Test Button
          h("div", { class: "metagent-channel-actions" },
            h("span", { class: "metagent-sync-badge" },
              svg(html`<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`),
              h("span", { text: "Auto-saves locally" })
            ),
            h("button", { class: "metagent-channel-test-btn is-telegram", id: "metagent-btn-test-telegram", type: "button" },
              tgIcon(12),
              h("span", { text: "Test Telegram" })
            )
          )
        )
      ),
      // PANE 2: Active Watchlist
      h("div", { class: "metagent-notif-pane metagent-stagger is-hidden", id: "metagent-notif-pane-watchlist" },
        h("div", { class: "metagent-watchlist-header" },
          h("span", { class: "metagent-watchlist-title", id: "metagent-watchlist-header-text", text: "Active Watchlist" }),
          h("button", { class: "metagent-watchlist-clear-btn", id: "metagent-btn-clear-watchlist", type: "button", text: "Clear All" })
        ),
        h("div", { id: "metagent-pending-notifs-list" }) /* Pending items rendered here */
      ),
      // PANE 3: How to setup
      h("div", { class: "metagent-notif-pane metagent-stagger is-hidden", id: "metagent-notif-pane-guide" },
        h("div", { class: "metagent-guide-card" },
          h("div", { class: "metagent-guide-card-header" },
            h("div", { class: "metagent-channel-icon is-telegram" },
              tgIcon(16)
            ),
            h("div", null,
              h("div", { class: "metagent-guide-card-title", text: "Setup Telegram Bot in 60 Seconds" }),
              h("div", { class: "metagent-guide-card-subtitle", text: "Get instant Meteora notifications on your phone" })
            )
          ),
          h("div", { class: "metagent-guide-steps metagent-stagger" },
            h("div", { class: "metagent-guide-step-row" },
              h("span", { class: "metagent-guide-num", text: "1" }),
              h("div", null,
                "Open ",
                h("a", { href: "https://t.me/BotFather", target: "_blank", rel: "noopener noreferrer" },
                  h("b", { text: "@BotFather" }),
                  " ↗"
                ),
                " on Telegram, send ",
                h("code", { text: "/newbot" }),
                ", choose a display name & username, then copy your ",
                h("b", { text: "API Token" }),
                "."
              )
            ),
            h("div", { class: "metagent-guide-step-row" },
              h("span", { class: "metagent-guide-num", text: "2" }),
              h("div", null,
                "Open ",
                h("a", { href: "https://t.me/userinfobot", target: "_blank", rel: "noopener noreferrer" },
                  h("b", { text: "@userinfobot" }),
                  " ↗"
                ),
                " on Telegram and send any message to get your numerical ",
                h("b", { text: "Chat ID" }),
                "."
              )
            ),
            h("div", { class: "metagent-guide-step-row" },
              h("span", { class: "metagent-guide-num", text: "3" }),
              h("div", null,
                h("b", { text: "Start your bot:" }),
                " Search your new bot in Telegram and tap ",
                h("b", { text: "/start" }),
                " so Telegram allows it to message you."
              )
            ),
            h("div", { class: "metagent-guide-step-row" },
              h("span", { class: "metagent-guide-num", text: "4" }),
              h("div", null,
                "Paste your Token & Chat ID into the ",
                h("b", { text: "Telegram Setup" }),
                " tab and tap ",
                h("b", { text: "Test Telegram" }),
                " to verify!"
              )
            )
          )
        )
      )
    ),
    // Modal Footer
    h("div", { class: "metagent-modal-footer" },
      h("div", { class: "metagent-autosave-tag", id: "metagent-autosave-indicator" },
        h("span", { class: "metagent-autosave-dot" }),
        " ",
        h("span", { text: "Saved automatically ✓" })
      ),
      h("button", { class: "metagent-btn-done", id: "metagent-btn-save-notifications", type: "button", text: "Done" })
    )
  )
  );
};
})();
