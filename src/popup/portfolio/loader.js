import { ask, MSG, WALLET_LP_REPLY_TIMEOUT_MS, sleep } from "../../shared/protocol.js";
import { validBinRange } from "../../shared/pools.js";
import { saveSnapshots, SNAPSHOT_MAX_AGE_MS } from "../portfolio-store.js";

const MAX_PAGES = 10, UNSETTLED_TRIES = 3, BINS_PER_ASK = 20;
const OPEN_FILTER = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
const JUPITER_LOGO = /^https:\/\/static\.datapi\.jup\.ag\//i;

async function readLpPositions(address, fresh) {
  const positions = [], seen = new Set(), failed = new Set();
  let scanCapped = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    let reply = /** @type {any} */ (null);
    for (let tries = 0; tries < UNSETTLED_TRIES; tries++) {
      reply = await ask({ type: MSG.FETCH_WALLET_LP, wallet: address, page, filter: OPEN_FILTER, fresh: fresh && page === 1 && tries === 0, readOn: tries > 0 },
        { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
      if (!reply?.success) throw new Error(reply?.error || "No answer from MetAgent's background");
      if (reply.settled !== false) break;
      await sleep(Math.min(Math.max(reply.waitMs || 0, 800), 5000));
    }
    for (const src of reply.failed || []) failed.add(src);
    if (reply.scanCapped) scanCapped = true;
    for (const p of reply.positions || []) {
      if (p?.status !== "open" || (p.address && seen.has(p.address))) continue;
      if (p.address) seen.add(p.address);
      positions.push(p);
    }
    if (!reply.hasMore) break;
    if (page === MAX_PAGES) scanCapped = true;
  }
  return { positions, failed: [...failed], scanCapped };
}

async function readLimitOrders(address, fresh) {
  try {
    const reply = await ask({ type: MSG.FETCH_WALLET_LIMIT_ORDERS, wallet: address, fresh }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
    if (!reply?.success) return { orders: [], failed: ["Limit Orders"], scanCapped: false };
    const orders = (reply.orders || []).filter((o) => o?.status === "open");
    return { orders, failed: reply.failed || [], scanCapped: !!reply.scanCapped };
  } catch {
    return { orders: [], failed: ["Limit Orders"], scanCapped: false };
  }
}

async function readWallet(address, fresh) {
  const [lpRes, loRes] = await Promise.allSettled([readLpPositions(address, fresh), readLimitOrders(address, fresh)]);
  const lo = loRes.status === "fulfilled" ? loRes.value : { orders: [], failed: ["Limit Orders"], scanCapped: false };
  if (lpRes.status === "fulfilled") {
    const lp = lpRes.value, seen = new Set(lp.positions.map((p) => p.address).filter(Boolean));
    const orders = lo.orders.filter((o) => !o.address || !seen.has(o.address));
    return {
      positions: [...lp.positions, ...orders],
      failed: [...new Set([...lp.failed, ...lo.failed])],
      scanCapped: lp.scanCapped || lo.scanCapped,
    };
  }
  if (lo.orders.length) {
    return { positions: lo.orders, failed: [...new Set(["LP", ...lo.failed])], scanCapped: lo.scanCapped };
  }
  throw lpRes.reason;
}

/** @param {any} view @param {{ onPaint: () => void, onDrawerPaint: () => void }} callbacks */
export function createPortfolioLoader(view, { onPaint, onDrawerPaint }) {
  const snapshotOf = (address) => {
    const snap = view.snapshots.get(address);
    return snap && Date.now() - snap.at <= SNAPSHOT_MAX_AGE_MS ? snap : null;
  };
  function dropSnapshot(address) {
    if (view.snapshots.delete(address)) saveSnapshots(view.snapshots, view.wallets);
  }
  function loadBins(positions, fresh = false) {
    const dlmm = positions.filter((p) => p?.type === "DLMM" && p.address);
    for (const p of dlmm) if (!validBinRange(p)) view.bins.set(p.address, null);
    const wanted = dlmm.filter((p) => validBinRange(p) && !view.binsAsked.has(p.address) && (fresh || !view.bins.has(p.address)));
    for (let i = 0; i < wanted.length; i += BINS_PER_ASK) {
      const batch = wanted.slice(i, i + BINS_PER_ASK);
      batch.forEach((p) => view.binsAsked.add(p.address));
      ask({ type: MSG.FETCH_LP_BINS, positions: batch.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })) },
        { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch(() => null).then((reply) => {
        for (const p of batch) {
          view.binsAsked.delete(p.address);
          const got = reply?.success ? reply.bins?.[p.address] ?? null : null;
          if (got || !view.bins.get(p.address)) view.bins.set(p.address, got);
        }
        onPaint();
      });
    }
  }
  function loadWallets(wallets, fresh = false) {
    for (const w of wallets) {
      const had = view.data.get(w.address);
      if (had && !fresh && (had.done ? !had.error : true)) continue;
      const token = {}, snap = snapshotOf(w.address);
      const keep = had?.positions?.length ? had : snap ? { positions: snap.positions, snapshotAt: snap.at } : null;
      view.data.set(w.address, { positions: keep?.positions || [], error: "", done: false, token, snapshotAt: keep?.snapshotAt ?? null, failed: [], scanCapped: false });
      readWallet(w.address, fresh).then(
        ({ positions, failed, scanCapped }) => ({ positions, error: "", done: true, token, snapshotAt: null, failed, scanCapped }),
        (err) => {
          const last = snapshotOf(w.address);
          return { positions: last?.positions || [], error: err?.message || "Couldn't load", done: true, token, snapshotAt: last?.at ?? null, failed: [], scanCapped: false };
        },
      ).then((entry) => {
        if (view.data.get(w.address)?.token !== token) return;
        view.data.set(w.address, entry);
        if (!entry.error) {
          if (!entry.failed.length && view.wallets.some((x) => x.address === w.address)) {
            view.snapshots.set(w.address, { at: Date.now(), positions: entry.positions });
            saveSnapshots(view.snapshots, view.wallets);
          }
          loadBins(entry.positions, fresh);
        }
        if (w.address === view.selected) onPaint();
        onDrawerPaint();
      });
    }
    if (!wallets.length || wallets.some((w) => w.address === view.selected)) onPaint();
  }
  function loadLogos(positions) {
    const mints = [...new Set(positions.flatMap((p) => [p?.mintX, p?.mintY]))].filter((m) => typeof m === "string" && m && !view.logosAsked.has(m));
    if (!mints.length) return;
    mints.forEach((m) => view.logosAsked.add(m));
    ask({ type: MSG.FETCH_TOKEN_LOGOS, mints }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch(() => null).then((reply) => {
      if (!reply?.success) {
        mints.forEach((m) => view.logosAsked.delete(m));
        return;
      }
      let found = false;
      for (const m of mints) {
        const url = reply.logos?.[m];
        if (typeof url === "string" && JUPITER_LOGO.test(url)) { view.logos.set(m, url); found = true; }
      }
      if (found) onPaint();
    });
  }
  function loadHoldings(address) {
    const token = {};
    view.holdingsAsked.set(address, token);
    ask({ type: MSG.FETCH_WALLET_HOLDINGS, wallet: address }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch(() => null).then((reply) => {
      if (view.holdingsAsked.get(address) !== token) return;
      view.holdingsAsked.delete(address);
      if (reply?.success && Number.isFinite(reply.sol) && Number.isFinite(reply.usdc)) view.holdings.set(address, { sol: reply.sol, usdc: reply.usdc });
      if (address === view.selected) onPaint();
    });
  }
  return { dropSnapshot, loadWallets, loadLogos, loadHoldings };
}
