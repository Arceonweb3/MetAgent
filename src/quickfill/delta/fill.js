/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Delta Liquidity Form Fill Runner
   Fills Delta's Ladder builder and CreatePoolModal step by step,
   verifies values read back, and enforces safety invariants:
   - dom.safeClick refuses submit, wallet, swap, and approve controls.
   - Auto-submit runs ONLY on Ladder pages when explicitly enabled
     on the strategy AND triggered by user click/hotkey (never on
     Create Pool).
   ────────────────────────────────────────────────────────────── */

import { ask as askBg, MSG, sleep } from "../../shared/protocol.js";
import { getChain } from "../../shared/chains.js";
import { percentOfRaw, rawToDecimal } from "../../shared/evm.js";
import {
  validateStrategy, applyOffset, sameDeltaAmount, pickDepositFields,
  rangeWithinSnapDelta, isStartControl,
} from "../validate.js";
import { FillError, dom } from "./selectors.js";

class Cancelled extends Error {}

const STEP_TIMEOUT_MS = 8000;
const POLL_MS = 60;
const START_WAIT_MS = 3000;

let currentRun = null;

export function cancelRun() {
  if (currentRun) currentRun.cancelled = true;
  currentRun = null;
}

function startRun() {
  cancelRun();
  currentRun = { cancelled: false };
  return currentRun;
}

async function pause(run, ms) {
  await sleep(ms);
  if (run.cancelled) throw new Cancelled();
}

async function waitFor(run, read, failMessage, timeoutMs = STEP_TIMEOUT_MS) {
  const deadline = performance.now() + timeoutMs;
  while (true) {
    if (run.cancelled) throw new Cancelled();
    const value = read();
    if (value) return value;
    if (performance.now() > deadline) throw new FillError(failMessage);
    await sleep(POLL_MS);
  }
}

async function ask(message) {
  try {
    return (await askBg(message)) || null;
  } catch {
    return null;
  }
}

async function walletBalance(chain, wallet, token) {
  const response = await ask({ type: MSG.WALLET_BALANCE, chain, wallet, token });
  if (!response?.success) throw new FillError("Couldn't read your EVM wallet balance. Try again.");
  return response;
}

async function tokenMeta(chain, token) {
  const response = await ask({ type: MSG.TOKEN_META, chain, token });
  return response?.success ? response.data : null;
}

function requireWallet(settings) {
  if (!settings.wallet) throw new FillError("Add your public 0x wallet address in MetAgent Settings first.");
  return settings.wallet;
}

function amountFromBalance(balance, percent) {
  const decimals = balance.decimals ?? 18;
  const raw = percentOfRaw(balance.raw, percent);
  return raw === "0" ? "" : rawToDecimal(raw, decimals);
}

async function setAmount(run, getInput, value, stepName) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const input = await waitFor(run, getInput, `${stepName}: field not found`);
    dom.setInputValue(input, value);
    await pause(run, 160);
    const current = getInput();
    if (current && sameDeltaAmount(current.value, value)) return;
  }
  throw new FillError(`${stepName}: the page didn't accept the value`);
}

function walletWarning(settings) {
  const shown = dom.connectedWalletShort();
  if (!shown || !settings.wallet) return "";
  const parts = shown.split(/\.\.\.|…/);
  if (parts.length !== 2) return "";
  const w = settings.wallet.toLowerCase();
  const same = w.startsWith(parts[0].toLowerCase()) && w.endsWith(parts[1].toLowerCase());
  return same ? "" : " Warning: connected wallet doesn't match your saved wallet.";
}

async function startPosition(run, ctx, summary) {
  const notStarted = (why) => new FillError(`${summary} Not started: ${why}`);
  if (ctx.settings.wallet) {
    if (!dom.connectedWalletShort()) throw notStarted("couldn't verify the connected wallet; submit it yourself.");
    if (walletWarning(ctx.settings)) throw notStarted("the connected wallet isn't your saved wallet.");
  }

  const ready = () => {
    const button = dom.startButton();
    return button && !button.disabled && isStartControl(dom.textOf(button)) ? button : null;
  };
  let button;
  try {
    button = await waitFor(run, ready, "", START_WAIT_MS);
  } catch (e) {
    if (e instanceof Cancelled) throw e;
    const shown = dom.startButton();
    const label = shown ? dom.textOf(shown) : "";
    if (!shown) throw notStarted("Delta's submit button wasn't found. Submit it yourself.");
    if (!isStartControl(label)) throw notStarted(`Delta's button says "${label}". Submit it yourself.`);
    throw notStarted(`Delta's "${label}" button is disabled. Check the form.`);
  }
  if (run.cancelled) throw new Cancelled();
  dom.startPosition(button);
  return `${summary} Submitted: approve in your wallet.`;
}

async function setLadderRange(run, lowPct, highPct) {
  const ends = [["min", "Min price", lowPct], ["max", "Max price", highPct]];
  for (let attempt = 0; attempt < 4; attempt++) {
    for (const [side, label, target] of ends) {
      const inp = await waitFor(run, () => {
        const el = dom.rangePctInput(side);
        return el && !el.disabled ? el : null;
      }, `${label}: percentage field not found`);
      if (rangeWithinSnapDelta(inp.value, target)) continue;
      dom.setInputValue(inp, String(target));
      dom.commitInput(inp);
      await pause(run, 200);
    }
    await pause(run, 240);
    if (ends.every(([side, , target]) => rangeWithinSnapDelta(dom.rangePctInput(side)?.value, target))) return;
  }
  const failed = ends.find(([side, , target]) => !rangeWithinSnapDelta(dom.rangePctInput(side)?.value, target));
  throw new FillError(`${failed[1]}: the page didn't accept ${failed[2]}%`);
}

async function fillLadder(run, ctx, strategy) {
  const { settings, route } = ctx;
  const chain = getChain(route.chain);
  const maxBins = chain?.maxBins || 100;
  const requestedBins = Number(strategy.bins);
  const effectiveBins = Math.min(requestedBins, maxBins);
  const binClampNote = requestedBins > maxBins ? ` (clamped to ${maxBins} on ${chain?.name || "chain"})` : "";

  let tokenAmount = "";
  let tokenSymbol = "TOKEN";
  if (Number(strategy.tokenPct) > 0) {
    const wallet = requireWallet(settings);
    const [balance, meta] = await Promise.all([
      walletBalance(route.chain, wallet, route.token),
      tokenMeta(route.chain, route.token),
    ]);
    if (meta?.symbol) tokenSymbol = meta.symbol;
    tokenAmount = amountFromBalance(balance, strategy.tokenPct);
    if (!tokenAmount) throw new FillError(`No ${tokenSymbol} in your wallet on ${chain?.name || route.chain}.`);
  } else if (route.token) {
    const meta = await tokenMeta(route.chain, route.token);
    if (meta?.symbol) tokenSymbol = meta.symbol;
  }

  await waitFor(run, () => dom.depositFields().length >= 1, "The ladder builder didn't load.");

  // 1. Shape (Spot / Curve / Bid-Ask)
  const shapeBtn = await waitFor(run, () => {
    const b = dom.shapeButton(strategy.shape);
    return b && !b.disabled ? b : null;
  }, `Shape "${strategy.shape}" wasn't found`, 4000);
  dom.safeClick(shapeBtn);
  await pause(run, 150);

  // 2. Bins count
  const binsTarget = String(effectiveBins);
  if (dom.binsInput()) {
    let binsAccepted = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const binsEl = dom.binsInput();
      if (!binsEl || binsEl.disabled) break;
      dom.setInputValue(binsEl, binsTarget);
      dom.commitInput(binsEl);
      await pause(run, 160);
      const cur = dom.binsInput();
      if (cur && sameDeltaAmount(cur.value, binsTarget)) {
        binsAccepted = true;
        break;
      }
    }
    const finalBins = dom.binsInput();
    if (!binsAccepted && finalBins && !finalBins.disabled) {
      throw new FillError(`Bins: the page didn't accept ${binsTarget}`);
    }
  }

  // 3. Range below / above (%)
  const lowTarget = Number(strategy.rangeDown) === 0 ? 0 : -Number(strategy.rangeDown);
  const highTarget = Number(strategy.rangeUp);
  await setLadderRange(run, lowTarget, highTarget);

  // 4. Deposit amounts
  const quoteSymbols = chain?.trustedQuotes.map((q) => q.symbol) || ["ETH", "WETH", "USDG", "USDC"];
  const { quoteField, tokenField } = pickDepositFields(dom.depositFields(), tokenSymbol, quoteSymbols);
  if (tokenField?.label && tokenSymbol === "TOKEN") tokenSymbol = tokenField.label;

  const filledParts = [];
  if (Number(strategy.quoteAmount) > 0 && quoteField && !quoteField.off) {
    const quoteSym = quoteField.label || "Quote";
    await setAmount(run, () => {
      const { quoteField: qf } = pickDepositFields(dom.depositFields(), tokenSymbol, quoteSymbols);
      return qf && !qf.off ? qf.input : null;
    }, strategy.quoteAmount, quoteSym);
    filledParts.push(`${strategy.quoteAmount} ${quoteSym}`);
  }

  if (tokenAmount && tokenField && !tokenField.off) {
    await setAmount(run, () => {
      const { tokenField: tf } = pickDepositFields(dom.depositFields(), tokenSymbol, quoteSymbols);
      return tf && !tf.off ? tf.input : null;
    }, tokenAmount, tokenSymbol);
    filledParts.push(`${tokenAmount} ${tokenSymbol}`);
  }

  // Verify range survived deposit updates
  await setLadderRange(run, lowTarget, highTarget);
  const lowShown = dom.rangePctInput("min")?.value || `${lowTarget}%`;
  const highShown = dom.rangePctInput("max")?.value || `${highTarget}%`;

  return `${strategy.name}: ${filledParts.join(" + ") || "range set"}, ${lowShown} / ${highShown}, ${effectiveBins} bins${binClampNote}, ${strategy.shape}.${walletWarning(settings)}`;
}

async function fillCreatePool(run, ctx, strategy) {
  const { route } = ctx;
  const chain = getChain(route.chain);
  const modal = await waitFor(run, dom.createPoolModal, "Open the Create Pool modal first.", 5000);

  const useUsd = strategy.quote === "USD" || chain?.hasNativeQuote === false;
  const chainUsdSyms = (chain?.trustedQuotes || []).filter((q) => q.kind === "usd").map((q) => q.symbol);
  const quoteTargets = useUsd
    ? [...new Set([chain?.usdQuoteSymbol, ...chainUsdSyms, "USDG", "USDC", "USDT"].filter(Boolean))]
    : [...new Set([chain?.nativeSymbol, chain?.wrappedSymbol, "ETH", "WETH"].filter(Boolean))];
  const quoteBtn = await waitFor(run, () => {
    const b = dom.createPoolQuoteButton(modal, quoteTargets);
    return b && !b.disabled ? b : null;
  }, `Quote side "${quoteTargets[0]}" isn't available`, 3000);
  if (!quoteBtn.classList.contains("on")) {
    dom.safeClick(quoteBtn);
    await pause(run, 180);
  }

  const feeBtn = dom.createPoolFeeButton(modal, strategy.feeTier);
  if (feeBtn) {
    if (feeBtn.disabled) throw new FillError(`A ${strategy.feeTier}% pool already exists for this pair.`);
    if (!feeBtn.classList.contains("on")) {
      dom.safeClick(feeBtn);
      await pause(run, 150);
    }
  } else {
    const customTrigger = dom.createPoolCustomFeeTrigger(modal);
    if (!customTrigger) throw new FillError(`Fee tier ${strategy.feeTier}% isn't offered in this modal.`);
    dom.safeClick(customTrigger);
    await pause(run, 160);
    const customInput = await waitFor(run, () => dom.createPoolCustomFeeInput(modal), "Custom fee input didn't open", 2000);
    dom.setInputValue(customInput, String(strategy.feeTier));
    dom.commitInput(customInput);
    await pause(run, 150);
  }

  let priceNote = "";
  if (Number(strategy.priceOffset) !== 0) {
    const priceInput = dom.createPoolPriceInput(modal);
    if (priceInput && !priceInput.disabled && priceInput.value.trim()) {
      const adjusted = applyOffset(priceInput.value.trim(), strategy.priceOffset);
      if (adjusted) {
        dom.setInputValue(priceInput, adjusted);
        dom.commitInput(priceInput);
        priceNote = `, price ${strategy.priceOffset > 0 ? "+" : ""}${strategy.priceOffset}%`;
      }
    }
  }

  const chosenQuote = dom.textOf(quoteBtn).split(/\s+/)[0] || quoteTargets[0];
  return `${strategy.name}: ${chosenQuote}, ${strategy.feeTier}% fee${priceNote}. Check it, then create the pool yourself.`;
}

async function execute(ctx, work, startMessage) {
  const run = startRun();
  ctx.setStatus(startMessage, "working");
  try {
    const summary = await work(run);
    if (!run.cancelled) ctx.setStatus(summary, "ok");
    return true;
  } catch (e) {
    if (e instanceof Cancelled || run.cancelled) return false;
    if (e instanceof FillError) ctx.setStatus(e.message, "error");
    else {
      console.warn("[MetAgent Quick Fill] Delta fill failed:", e);
      ctx.setStatus("The fill stopped unexpectedly. Delta's page may have changed.", "error");
    }
    return false;
  } finally {
    if (currentRun === run) currentRun = null;
  }
}

function assertValid(kind, strategy) {
  const fields = Object.keys(validateStrategy(kind, strategy));
  if (fields.length) throw new FillError(`This strategy has an invalid value (${fields[0]}). Edit it in Settings first.`);
}

export function fillStrategy(ctx, slot, { start = false } = {}) {
  const { kind } = ctx.route;
  const strategy = ctx.settings[kind]?.[slot];
  if (!strategy) return Promise.resolve(false);
  const runners = { ladder: fillLadder, createPool: fillCreatePool };
  if (!runners[kind]) return Promise.resolve(false);
  // Create Pool NEVER auto-submits; only Ladder strategies with explicit autoStart === true may submit
  const startAfter = start && kind === "ladder" && strategy.autoStart === true;
  return execute(ctx, async (run) => {
    assertValid(kind, strategy);
    const summary = await runners[kind](run, ctx, strategy);
    return startAfter ? startPosition(run, ctx, summary) : summary;
  }, `Filling "${strategy.name}"...`);
}
