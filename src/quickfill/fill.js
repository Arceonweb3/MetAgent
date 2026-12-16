import { ask as askBg, MSG, sleep } from "../shared/protocol.js";
import { MINTS } from "../shared/pools.js";
import { percentOfRaw, rawToDecimal } from "../shared/solana.js";
import {
  validateStrategy, checkDammPercent, poolSides, applyOffset,
  marketPriceOf, sameAmount, rangeWithinSnap, isStartControl,
} from "./validate.js";
import { FillError, dom } from "./selectors.js";

class Cancelled extends Error {}

const STEP_TIMEOUT_MS = 8000, POLL_MS = 60, DAMM_BALANCE_RETRY_MS = 500, DAMM_BALANCE_WINDOW_MS = 15000;
const MARKET_PRICE_GRACE_MS = 700, START_WAIT_MS = 3000;
const QUOTE_MINTS = { SOL: MINTS.WSOL, USDC: MINTS.USDC };

/** @type {{ cancelled: boolean } | null} */
let currentRun = null;

export function cancelRun() {
  if (currentRun) currentRun.cancelled = true;
  currentRun = null;
}

function startRun() {
  cancelRun();
  const run = { cancelled: false };
  currentRun = run;
  return run;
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
  try { return (await askBg(message, { timeoutMs: 15_000 })) || null; } catch { return null; }
}
async function bgRequest(type, params, failMsg) {
  const res = await ask({ type, ...params });
  if (!res?.success) throw new FillError(failMsg);
  return res;
}
const poolInfo = (kind, pool) => bgRequest(MSG.POOL_INFO, { kind, pool }, "Couldn't look up this pool. Try again.").then((r) => r.data);
const walletBalance = (wallet, mint) => bgRequest(MSG.WALLET_BALANCE, { wallet, mint }, "Couldn't read your wallet balance. Try again.");
const requireWallet = (s) => { if (!s.wallet) throw new FillError("Add your wallet address in settings first."); return s.wallet; };
function amountFromBalance(balance, percent, fallbackDecimals) {
  const raw = percentOfRaw(balance.raw, percent);
  return raw === "0" ? "" : rawToDecimal(raw, balance.decimals ?? fallbackDecimals ?? 0);
}

async function setAmount(run, getInput, value, stepName) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const input = await waitFor(run, getInput, `${stepName}: field not found`);
    dom.setInputValue(input, value);
    await pause(run, 180);
    if (sameAmount(getInput()?.value ?? "", value)) return;
  }
  throw new FillError(`${stepName}: the page didn't accept the value`);
}

async function clickOption(run, label, text) {
  const button = await waitFor(run, () => { const f = dom.fieldButton(label, text); return f && !f.disabled ? f : null; }, `${label}: "${text}" isn't available`);
  dom.safeClick(button);
  await pause(run, 120);
}

async function chooseDropdown(run, label, optionText) {
  const trigger = await waitFor(run, () => { const f = dom.dropdownTrigger(label); return f && !f.disabled ? f : null; }, `${label}: field isn't available`);
  if (dom.textOf(trigger) === optionText) return;
  const hasOptions = () => dom.dropdownOptions(dom.dropdownTrigger(label)).length > 0;
  if (!hasOptions()) dom.safeClick(trigger);
  await waitFor(run, hasOptions, `${label}: list didn't open`, 3000);
  const option = dom.dropdownOptions(dom.dropdownTrigger(label)).find((b) => dom.textOf(b) === optionText);
  if (!option) {
    const closeTrigger = dom.dropdownTrigger(label);
    if (closeTrigger) dom.safeClick(closeTrigger);
    throw new FillError(`${label}: ${optionText} isn't offered on this page`);
  }
  dom.safeClick(option);
  await waitFor(run, () => dom.textOf(dom.dropdownTrigger(label)) === optionText, `${label}: ${optionText} didn't apply`, 3000);
}

const rangeIsApplied = (label, percent, binStep) => rangeWithinSnap(dom.rangeInput(label)?.value, percent, binStep);

async function setRange(run, low, high, binStep) {
  const ends = [["Min Price", low], ["Max Price", high]];
  for (let attempt = 0; attempt < 5; attempt++) {
    for (const [label, percent] of ends) {
      if (rangeIsApplied(label, percent, binStep)) continue;
      const input = await waitFor(run, () => dom.rangeInput(label), `${label}: field not found`);
      dom.setInputValue(input, String(percent));
      dom.commitInput(input);
      await pause(run, 200);
    }
    await pause(run, 300);
    if (ends.every(([label, percent]) => rangeIsApplied(label, percent, binStep))) return;
  }
  const failed = ends.find(([label, percent]) => !rangeIsApplied(label, percent, binStep)) || ends[0];
  throw new FillError(`${failed[0]}: the page didn't accept ${failed[1]}%`);
}

async function selectBaseToken(run, mint) {
  const short = `${mint.slice(0, 4)}...${mint.slice(-4)}`;
  const field = await waitFor(run, () => dom.tokenField("Base Token"), "Base Token: field not found");
  if (dom.textOf(field).includes(short)) return;
  const trigger = await waitFor(run, () => dom.tokenPickerTrigger(dom.tokenField("Base Token")), "Base Token: picker not found");
  dom.safeClick(trigger);
  const search = await waitFor(run, dom.tokenDialogSearch, "Base Token: search didn't open", 3000);
  dom.setInputValue(search, mint);
  let row;
  try { row = await waitFor(run, () => dom.tokenDialogRow(mint), "Base Token: Meteora didn't find this token"); }
  catch (e) { dom.closeDialog(); throw e; }
  dom.safeClick(row);
  await waitFor(run, () => dom.textOf(dom.tokenField("Base Token")).includes(short), "Base Token: selection didn't apply");
}

async function selectQuoteToken(run, quote) {
  const short = `${QUOTE_MINTS[quote].slice(0, 4)}...${QUOTE_MINTS[quote].slice(-4)}`;
  const isSelected = () => dom.textOf(dom.tokenField("Quote Token")).includes(short);
  if (isSelected()) return;
  const pill = await waitFor(run, () => dom.fieldButton("Quote Token", quote), `Quote Token: ${quote} isn't available`);
  dom.safeClick(pill);
  await waitFor(run, isSelected, `Quote Token: ${quote} didn't apply`, 4000);
}

async function setInitialPrice(run, quote, offset) {
  const getInput = () => { const f = dom.fieldInput("Initial Price"); return f && !f.disabled ? f : null; };
  await waitFor(run, getInput, "Initial Price: field isn't available");
  const hasTypedPrice = () => { const raw = (getInput()?.value || "").replace(/,/g, "").trim(); return !!raw && Number(raw) > 0; };
  const graceUntil = performance.now() + MARKET_PRICE_GRACE_MS;
  const found = await waitFor(run, () => dom.marketPriceButton(quote) || (performance.now() >= graceUntil && hasTypedPrice() ? "typed" : null),
    "No market price for this token. Type the initial price, then press the hotkey again.", 5000);
  if (found === "typed") return { price: getInput()?.value ?? "", typed: true };
  const market = marketPriceOf(dom.textOf(found));
  if (!market) throw new FillError("Initial Price: couldn't read the market price");
  dom.safeClick(found);
  await waitFor(run, () => sameAmount(getInput()?.value ?? "", market), "Initial Price: market price didn't apply", 2000);
  if (Number(offset) === 0) return { price: market, typed: false };
  const adjusted = applyOffset(market, offset);
  await setAmount(run, getInput, adjusted, "Initial Price");
  return { price: adjusted, typed: false };
}

const priceText = ({ price, typed }, quote, offset) =>
  !typed ? `price ${price} ${quote}` : `your price ${price} ${quote}${Number(offset) !== 0 ? " (offset not applied)" : ""}`;

function walletWarning(settings) {
  const shown = dom.connectedWalletShort();
  if (!shown || !settings.wallet) return "";
  const [start, end] = shown.split("...");
  return settings.wallet.startsWith(start) && settings.wallet.endsWith(end) ? "" : " Warning: the connected wallet isn't your saved wallet.";
}

const assertPoolForm = () => { if (!dom.createPositionTabActive()) throw new FillError("Open the Create Position tab first."); };

async function startPosition(run, ctx, summary) {
  const notStarted = (why) => new FillError(`${summary} Not started: ${why}`);
  if (ctx.settings.wallet) {
    if (!dom.connectedWalletShort()) throw notStarted("couldn't verify the connected wallet; start it yourself.");
    if (walletWarning(ctx.settings)) throw notStarted("the connected wallet isn't your saved wallet.");
  }
  const risk = dom.riskCheckbox();
  if (risk && risk.dataset.state !== "checked") throw notStarted("tick the unverified-token box, then start it yourself.");
  let button;
  try {
    button = await waitFor(run, () => { const b = dom.startButton(); return b && !b.disabled && isStartControl(dom.textOf(b)) ? b : null; }, "", START_WAIT_MS);
  } catch (e) {
    if (e instanceof Cancelled) throw e;
    const shown = dom.startButton(), label = shown ? dom.textOf(shown) : "";
    if (!shown) throw notStarted("Meteora's start button wasn't found. Start it yourself.");
    if (!isStartControl(label)) throw notStarted(`Meteora's button says "${label}". Start it yourself.`);
    throw notStarted(`Meteora's "${label}" button is disabled. Check the form.`);
  }
  if (run.cancelled) throw new Cancelled();
  dom.startPosition(button);
  return `${summary} Started: approve it in your wallet.`;
}

async function fillDlmmPool(run, ctx, strategy) {
  const { settings, route } = ctx;
  const info = await poolInfo("dlmm", route.pool), { tokenSide, solSide } = poolSides(info);
  let tokenAmount = "";
  if (Number(strategy.tokenPct) > 0) {
    tokenAmount = amountFromBalance(await walletBalance(requireWallet(settings), tokenSide.mint), strategy.tokenPct, tokenSide.decimals);
    if (!tokenAmount) throw new FillError(`No ${tokenSide.symbol} in your wallet.`);
  }
  await waitFor(run, () => dom.amountInputs().length >= 2 || !dom.createPositionTabActive(), "The form didn't load.");
  assertPoolForm();
  const toggle = await waitFor(run, dom.autoFillToggle, "Auto-Fill: toggle not found");
  let autoFillNote = "";
  if (dom.autoFillIsOn(toggle)) {
    dom.safeClick(toggle);
    await waitFor(run, () => !dom.autoFillIsOn(dom.autoFillToggle()), "Auto-Fill: couldn't turn it off", 2000);
    autoFillNote = " Auto-Fill turned off.";
  }
  await setAmount(run, () => dom.amountInputForSymbol(tokenSide.symbol, tokenSide.mint), tokenAmount, tokenSide.symbol);
  let skippedSol = "";
  const solAmount = solSide && Number(strategy.solAmount) > 0 ? strategy.solAmount : "";
  if (solSide) await setAmount(run, () => dom.amountInputForSymbol(solSide.symbol, solSide.mint), solAmount, "SOL");
  else if (Number(strategy.solAmount) > 0) skippedSol = " SOL amount skipped: this pool has no SOL side.";

  const lowTarget = Number(strategy.rangeDown) === 0 ? 0 : -Number(strategy.rangeDown), highTarget = Number(strategy.rangeUp);
  await setRange(run, lowTarget, highTarget, info.binStep);
  await clickOption(run, "Strategy", strategy.shape);
  await pause(run, 200);
  await setRange(run, lowTarget, highTarget, info.binStep);

  for (const [label, sym, mint, wanted] of [[tokenSide.symbol, tokenSide.symbol, tokenSide.mint, tokenAmount], ...(solSide ? [["SOL", solSide.symbol, solSide.mint, solAmount]] : [])]) {
    if (!sameAmount(dom.amountInputForSymbol(sym, mint)?.value ?? "", wanted)) throw new FillError(`${label}: the amount changed while filling`);
  }
  const low = dom.rangeInput("Min Price")?.value, high = dom.rangeInput("Max Price")?.value;
  const parts = [];
  if (tokenAmount) parts.push(`${tokenAmount} ${tokenSide.symbol}`);
  if (solSide && Number(strategy.solAmount) > 0) parts.push(`${strategy.solAmount} SOL`);
  const bins = dom.totalBins();
  return `${strategy.name}: ${parts.join(" + ") || "no amounts"}, ${low} / ${high}${bins ? ` (${bins} bins)` : ""}, ${strategy.shape}.${autoFillNote}${skippedSol}${walletWarning(settings)}`;
}

async function fillDammPool(run, ctx, { retryUntilFunded }) {
  const { settings, route } = ctx, wallet = requireWallet(settings);
  const info = await poolInfo("damm", route.pool), { tokenSide } = poolSides(info);
  let amount = amountFromBalance(await walletBalance(wallet, tokenSide.mint), settings.dammPercent, tokenSide.decimals);
  const getInput = () => dom.amountInputForSymbol(tokenSide.symbol, tokenSide.mint);
  await waitFor(run, () => getInput() || !dom.createPositionTabActive(), "The form didn't load.");
  assertPoolForm();
  if (!amount && retryUntilFunded) {
    ctx.setStatus(`Waiting for your ${tokenSide.symbol} to arrive...`, "working");
    const deadline = performance.now() + DAMM_BALANCE_WINDOW_MS;
    while (!amount && performance.now() < deadline) {
      await pause(run, DAMM_BALANCE_RETRY_MS);
      try { amount = amountFromBalance(await walletBalance(wallet, tokenSide.mint), settings.dammPercent, tokenSide.decimals); } catch {}
    }
  }
  if (!amount) throw new FillError(`No ${tokenSide.symbol} in your wallet.`);
  await setAmount(run, getInput, amount, tokenSide.symbol);

  let riskNote = "";
  if (!(info.tokenX.verified && info.tokenY.verified)) {
    const box = await waitFor(run, dom.riskCheckbox, "", 1500).catch((e) => { if (e instanceof Cancelled) throw e; return null; });
    if (box && box.dataset.state !== "checked") {
      if (settings.autoTickRisk) {
        dom.safeClick(box);
        await waitFor(run, () => (dom.riskCheckbox() || box).dataset?.state === "checked", "Unverified-token box didn't tick. Tick it yourself.", 1500);
        riskNote = " Risk box ticked.";
      } else riskNote = " Tick the unverified-token box yourself.";
    }
  }
  return `${settings.dammPercent}% = ${amount} ${tokenSide.symbol}.${riskNote}${walletWarning(settings)}`;
}

function requireCreateToken(ctx, quote) {
  const mint = ctx.getToken();
  if (!mint) throw new FillError("Enter the token address in this window first.");
  if (mint === QUOTE_MINTS[quote]) throw new FillError("The token and the quote can't be the same.");
  return mint;
}

async function fillCreateDlmm(run, ctx, strategy) {
  const mint = requireCreateToken(ctx, strategy.quote);
  await selectBaseToken(run, mint);
  await selectQuoteToken(run, strategy.quote);
  const price = await setInitialPrice(run, strategy.quote, strategy.priceOffset);
  await chooseDropdown(run, "Base Fee", `${strategy.baseFee}%`);
  await chooseDropdown(run, "Bin Step", strategy.binStep);
  await clickOption(run, "Fee Collection Mode", strategy.feeMode);
  await clickOption(run, "Liquidity Mining Support", strategy.liquidityMining ? "Yes" : "No");
  return `${strategy.name}: ${priceText(price, strategy.quote, strategy.priceOffset)}, ${strategy.baseFee}% / bin ${strategy.binStep}. Check it, then confirm yourself.`;
}

async function fillCreateDamm(run, ctx, strategy) {
  const mint = requireCreateToken(ctx, strategy.quote);
  let baseAmount = "";
  if (Number(strategy.basePct) > 0) {
    baseAmount = amountFromBalance(await walletBalance(requireWallet(ctx.settings), mint), strategy.basePct);
    if (!baseAmount) throw new FillError("No tokens of this kind in your wallet.");
  }
  await selectBaseToken(run, mint);
  await selectQuoteToken(run, strategy.quote);
  const price = await setInitialPrice(run, strategy.quote, "0");
  await setAmount(run, () => { const f = dom.fieldInput("Base Token Amount"); return f && !f.disabled ? f : null; }, baseAmount, "Base Token Amount");

  await clickOption(run, "Base Fee Mode", strategy.feeMode);
  const usesScheduler = strategy.feeMode !== "Fixed", usesInitialFee = strategy.feeMode === "Time Scheduler";
  await waitFor(run, () => dom.hasLabel("Scheduler Type") === usesScheduler && dom.hasLabel("Initial Fee") === usesInitialFee,
    `Base Fee Mode: ${strategy.feeMode} didn't apply`, 3000);
  if (usesScheduler) await clickOption(run, "Scheduler Type", strategy.schedulerType);
  if (usesInitialFee) await clickOption(run, "Initial Fee", `${strategy.initialFee}%`);
  await clickOption(run, "Fee Tier", `${strategy.feeTier}%`);
  await clickOption(run, "Fee Collection Mode", strategy.collection);
  const compounding = strategy.collection === "Quote + Compounding";
  await waitFor(run, () => dom.hasLabel("Compounding Fee") === compounding, `Fee Collection Mode: ${strategy.collection} didn't apply`, 3000);
  if (compounding) {
    const input = await waitFor(run, () => dom.fieldInput("Compounding Fee"), "Compounding Fee: field not found");
    dom.setInputValue(input, strategy.compoundPct);
    dom.commitInput(input);
    await pause(run, 200);
    const shown = dom.fieldInput("Compounding Fee")?.value;
    if (shown !== `${strategy.compoundPct}%`) throw new FillError(`Compounding Fee: the page shows ${shown || "nothing"}`);
  }
  await clickOption(run, "Dynamic Fee", strategy.dynamicFee ? "Yes" : "No");
  if (!sameAmount(dom.fieldInput("Base Token Amount")?.value ?? "", baseAmount)) throw new FillError("Base Token Amount: the amount changed while filling");
  const exists = dom.poolAlreadyExists() ? " Note: Meteora says this pool already exists." : "";
  return `${strategy.name}: ${priceText(price, strategy.quote, "0")}, ${baseAmount || "no"} base tokens, ${strategy.feeMode} ${strategy.feeTier}%.${exists} Check it, then confirm yourself.`;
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
    else { console.warn("[MetAgent Quick Fill] Fill failed:", e); ctx.setStatus("The fill stopped unexpectedly. Meteora's page may have changed.", "error"); }
    return false;
  } finally {
    if (currentRun === run) currentRun = null;
  }
}

function assertValid(kind, strategy) {
  const fields = Object.keys(validateStrategy(kind, strategy));
  if (fields.length) throw new FillError(`This strategy has an invalid value (${fields[0]}). Edit it first.`);
}

export function fillStrategy(ctx, slot, { start = false } = {}) {
  const { kind } = ctx.route, key = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" }[kind];
  const strategy = ctx.settings[key]?.[slot];
  if (!strategy) return Promise.resolve(false);
  const runners = { dlmmPool: fillDlmmPool, createDlmm: fillCreateDlmm, createDamm: fillCreateDamm };
  const startAfter = start && kind === "dlmmPool" && strategy.autoStart === true;
  return execute(ctx, async (run) => {
    assertValid(key, strategy);
    const summary = await runners[kind](run, ctx, strategy);
    return startAfter ? startPosition(run, ctx, summary) : summary;
  }, `Filling "${strategy.name}"...`);
}

export function fillDamm(ctx, { retryUntilFunded = false, start = false } = {}) {
  const startAfter = start && ctx.settings.dammAutoStart === true;
  return execute(ctx, async (run) => {
    const error = checkDammPercent(ctx.settings.dammPercent);
    if (error) throw new FillError(`DAMM percentage: ${error}`);
    const summary = await fillDammPool(run, ctx, { retryUntilFunded });
    return startAfter ? startPosition(run, ctx, summary) : summary;
  }, "Filling...");
}
