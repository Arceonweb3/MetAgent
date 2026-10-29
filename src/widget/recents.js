/* ──────────────────────────────────────────────────────────────
   MetAgent — Recently Scanned Tokens History & Drawer
   Tracks history of viewed Solana mints, renders interactive drawer,
   and handles instant token re-scanning.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.saveRecentToken = function(mint, symbol, poolsCount) {
  if (!mint || !MetAgent.isValidSolanaAddress(mint)) return;
  try {
    const api = MetAgent.extApi;
    api?.storage?.local?.get("metagent_recent_tokens", (res) => {
      let recents = res?.metagent_recent_tokens || [];
      recents = recents.filter((item) => item.mint !== mint);
      recents.unshift({
        mint: mint,
        symbol: symbol || "Unknown",
        poolsCount: poolsCount || 0,
        timestamp: Date.now()
      });
      recents = recents.slice(0, 10);
      api?.storage?.local?.set({ metagent_recent_tokens: recents });
    });
  } catch (e) {
    console.warn("[MetAgent] Could not save recent token:", e);
  }
};

MetAgent.toggleRecentsDrawer = function() {
  const s = MetAgent.state;
  s.isRecentsOpen = !s.isRecentsOpen;
  const drawer = document.getElementById("metagent-recents-drawer");
  if (!drawer) return;

  if (s.isRecentsOpen) {
    MetAgent.renderRecentsDrawer();
    drawer.style.display = "block";
  } else {
    drawer.style.display = "none";
  }
};

MetAgent.clearRecents = function() {
  try {
    const api = MetAgent.extApi;
    api?.storage?.local?.remove("metagent_recent_tokens", () => {
      MetAgent.renderRecentsDrawer();
    });
  } catch {}
};

MetAgent.renderRecentsDrawer = function() {
  const listEl = document.getElementById("metagent-recents-list");
  if (!listEl) return;

  try {
    const api = MetAgent.extApi;
    api?.storage?.local?.get("metagent_recent_tokens", (res) => {
      const rawRecents = res?.metagent_recent_tokens || [];
      const s = MetAgent.state;

      // Check if a mint matches the token currently active on the page
      const isCurrentToken = (mint) => {
        if (!mint) return false;
        const m = mint.toLowerCase();
        if (s.currentMint && s.currentMint.toLowerCase() === m) return true;
        if (s.currentTokenMint && s.currentTokenMint.toLowerCase() === m) return true;
        if (Array.isArray(s.cachedAllPools)) {
          for (const p of s.cachedAllPools) {
            if (p._tokenMint && p._tokenMint.toLowerCase() === m) return true;
            if (p.baseToken?.address && p.baseToken.address.toLowerCase() === m) return true;
            if (p.address && p.address.toLowerCase() === m) return true;
          }
        }
        return false;
      };

      // Exclude the token that is currently the main token on the page, and limit to max 3 tokens
      const recents = rawRecents.filter((item) => !isCurrentToken(item.mint)).slice(0, 3);

      if (recents.length === 0) {
        listEl.innerHTML = `<div class="metagent-recents-empty">No other recently scanned tokens</div>`;
        return;
      }

      let html = "";
      recents.forEach((item) => {
        const timeStr = MetAgent.formatTimeAgo ? MetAgent.formatTimeAgo(item.timestamp) : "recently";
        html += `
          <div class="metagent-recent-item" data-load-mint="${MetAgent.escapeHtml(item.mint)}" title="Scan Meteora pools for ${MetAgent.escapeHtml(item.symbol || 'token')} (${MetAgent.escapeHtml(item.mint)})">
            <div class="metagent-recent-info">
              <span class="metagent-recent-symbol">${MetAgent.escapeHtml(item.symbol || "SOL")}</span>
              <span class="metagent-recent-mint">${MetAgent.escapeHtml(MetAgent.truncateAddr ? MetAgent.truncateAddr(item.mint) : item.mint)}</span>
            </div>
            <div class="metagent-recent-meta">
              <span class="metagent-recent-badge">${MetAgent.escapeHtml(item.poolsCount)} pool${item.poolsCount !== 1 ? "s" : ""}</span>
              <span class="metagent-recent-time">${timeStr}</span>
            </div>
          </div>
        `;
      });
      listEl.innerHTML = html;

      listEl.querySelectorAll("[data-load-mint]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetMint = btn.getAttribute("data-load-mint");
          if (targetMint) {
            MetAgent.toggleRecentsDrawer();
            MetAgent.loadTokenExplicitly(targetMint);
          }
        });
      });
    });
  } catch {
    listEl.innerHTML = `<div class="metagent-recents-empty">Unable to access recent storage</div>`;
  }
};

MetAgent.loadTokenExplicitly = async function(mint) {
  const s = MetAgent.state;
  if (s.isScanning) return;

  s.currentMint = mint;
  s.cachedAllPools = [];
  s.cachedBenchmarkPrice = null;
  s.cachedMarketCap = null;
  if (MetAgent.resetFilterState) MetAgent.resetFilterState();

  if (!s.widgetEl) MetAgent.createWidget();
  MetAgent.showLoading(true);
  MetAgent.setStatus("Scanning…", "active");

  try {
    const { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap } = await MetAgent.fetchAllMeteoraPools(mint);
    if (mint !== s.currentMint) return;

    s.currentTokenMint = tokenMint || mint;
    s.currentTokenSymbol = tokenSymbol || null;
    s.currentTokenName = tokenName || null;
    s.cachedAllPools = pools;
    s.cachedBenchmarkPrice = benchmarkPrice;
    s.cachedMarketCap = marketCap;

    if (pools.length === 0) {
      MetAgent.renderNoPools(tokenMint || mint, tokenSymbol, tokenName);
      MetAgent.setStatus("No pools", "idle");
    } else {
      MetAgent.renderPoolsView();
      MetAgent.setStatus(`${pools.length} pool${pools.length !== 1 ? "s" : ""}`, "success");
      MetAgent.saveRecentToken(tokenMint || mint, pools[0]?.baseToken?.symbol || tokenSymbol, pools.length);
      MetAgent.startAutoPoll();
    }
  } catch (err) {
    MetAgent.renderError(err.message || "Network error");
    MetAgent.setStatus("Error", "error");
  } finally {
    s.isScanning = false;
    MetAgent.showLoading(false);
  }
};
