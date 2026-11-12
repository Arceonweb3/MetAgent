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

  /**
   * Shows a watch entry's message (alert, alert failure) in one MetAgent tab: the tab that set the
   * entry if it is still open, else the tab the user is looking at, else the most recently used one.
   * The scanner tab answers { shown: true }; a tab without it rejects, so the next one is tried.
   * Resolves the id of the tab that showed it, or null when no MetAgent tab is open.
   * (Tab ids start again after a browser restart, so the saved id can be another tab; any MetAgent tab will do.)
   */
  bg.sendToWatchTab = async function(preferredTabId, msg) {
    const api = M.extApi;
    const tabs = await api.tabs.query({}).catch(() => []);
    const rank = (t) => (t.id === preferredTabId ? 2 : t.active ? 1 : 0);
    const order = tabs.filter((t) => t.id != null).sort((a, b) => rank(b) - rank(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
    for (const tab of order) {
      const reply = await api.tabs.sendMessage(tab.id, msg).catch(() => null);
      if (reply?.shown === true) return tab.id;
    }
    return null;
  };
})();
