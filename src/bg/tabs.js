/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: messages to tabs
   Pushes (POOLS_ENRICHED, POOL_CREATED, TG_SUCCESS / TG_ERROR)
   go to one tab when the requesting tab is known. A tab without
   MetAgent simply ignores the message.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};

  bg.broadcast = function(msg) {
    const api = M.extApi;
    api.tabs.query({}).then((tabs) => {
      for (const t of tabs) api.tabs.sendMessage(t.id, msg).catch(() => {});
    }).catch(() => {});
  };

  // Messages one tab, or every tab when the tab is unknown
  bg.sendToTab = function(tabId, msg) {
    if (tabId) M.extApi.tabs.sendMessage(tabId, msg).catch(() => {});
    else bg.broadcast(msg);
  };
})();
