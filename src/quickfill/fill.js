import { ask as askBg, MSG, sleep } from "../shared/protocol.js";
import { MINTS } from "../shared/pools.js";
import { percentOfRaw, rawToDecimal } from "../shared/solana.js";
import {
  validateStrategy, checkDammPercent, poolSides, applyOffset,
  marketPriceOf, priceIsNear, presetMatches, feeMatches, proShapeName, CUSTOM_SHAPE, sameAmount, rangeWithinSnap, isStartControl,
} from "./validate.js";
import { FillError, dom } from "./selectors.js";

/** Page kind -> the settings list that holds its strategies. */
export const STRATEGY_KEYS = { dlmmPool: "dlmm", dlmmProPool: "dlmmPro", createDlmm: "createDlmm", createDlmmPro: "createDlmmPro", createDamm: "createDamm" };

class Cancelled extends Error {}

const STEP_TIMEOUT_MS = 8000, POLL_MS = 15, DAMM_BALANCE_RETRY_MS = 500, DAMM_BALANCE_WINDOW_MS = 15000;
const MARKET_PRICE_GRACE_MS = 700, START_WAIT_MS = 3000;
// Meteora moves the range about 0.3 s after a one-sided amount, so the last range check must come later than that
const LATE_RANGE_MS = 450, SETTLED_MS = 50, EXISTS_CHECK_MS = 1000;
const QUOTE_MINTS = { SOL: MINTS.WSOL, USDC: MINTS.USDC };

/** `careful` runs keep the full fixed pauses: auto-start submits the form, and DLMM Pro is untested with short ones.
 * @type {{ cancelled: boolean, careful: boolean } | null} */
let currentRun = null;

export function cancelRun() {
  if (currentRun) currentRun.cancelled = true;
  currentRun = null;
}

function startRun(careful) {
  cancelRun();
  const run = { cancelled: false, careful };
  currentRun = run;
  return run;
}

async function pause(run, ms) {
  await sleep(ms);
  if (run.cancelled) throw new Cancelled();
}

/** Returns once `ok` has held for a moment, or after `maxMs`. The caller still checks the result. */
async function settle(run, ok, maxMs) {
  if (run.careful) return pause(run, maxMs);
  const deadline = performance.now() + maxMs;
  /** @type {number | null} */ let since = null;
  while (performance.now() < deadline) {
    if (!ok()) since = null;
    else if (since == null) since = performance.now();
    else if (performance.now() - since >= SETTLED_MS) return;
    await pause(run, POLL_MS);
  }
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
    const accepted = () => sameAmount(getInput()?.value ?? "", value);
    await settle(run, accepted, 180);
    if (accepted()) return;
  }
  throw new FillError(`${stepName}: the page didn't accept the value`);
}

async function clickOption(run, label, text) {
  const button = await waitFor(run, () => { const f = dom.fieldButton(label, text); return f && !f.disabled ? f : null; }, `${label}: "${text}" isn't available`);
  dom.safeClick(button);
  await pause(run, run.careful ? 120 : 30);
}

async function chooseDropdown(run, label, optionText) {
  const trigger = await waitFor(run, () => { const f = dom.dropdownTrigger(label); return f && !f.disabled ? f : null; }, `${label}: field isn't available`);
  if (dom.textOf(trigger) === optionText) return;
  await pickFromMenu(run, label, () => dom.dropdownTrigger(label), (items) => items.find((i) => dom.textOf(i) === optionText), optionText);
  await waitFor(run, () => dom.textOf(dom.dropdownTrigger(label)) === optionText, `${label}: ${optionText} didn't apply`, 3000);
}

async function chooseFee(run, label, fee, scheduled) {
  const isSet = (el) => !!el && feeMatches(dom.textOf(el), fee, scheduled);
  const trigger = await waitFor(run, () => { const f = dom.dropdownTrigger(label); return f && !f.disabled ? f : null; }, `${label}: field isn't available`);
  if (isSet(trigger)) return;
  await pickFromMenu(run, label, () => dom.dropdownTrigger(label), (items) => items.find(isSet), `${fee}%`);
  await waitFor(run, () => isSet(dom.dropdownTrigger(label)), `${label}: ${fee}% didn't apply`, 3000);
}

async function pickFromMenu(run, label, getTrigger, choose, wanted) {
  dom.openMenu(getTrigger());
  await waitFor(run, () => dom.menuItems(getTrigger()).length > 0, `${label}: list didn't open`, 3000);
  const item = choose(dom.menuItems(getTrigger()));
  if (!item) {
    dom.closeMenu(getTrigger());
    throw new FillError(`${label}: ${wanted} isn't offered on this page`);
  }
  dom.safeClick(item);
  await waitFor(run, () => !dom.menuIsOpen(getTrigger()), `${label}: list didn't close`, 3000);
}

/** `scheduled` (DLMM Pro only): the fee is where a schedule ends, and presets don't carry those uneven fees. */
async function setPresetFees(run, baseFee, step, { stepLabel = "Bin Step", scheduled = false } = {}) {
  const isSet = (el) => !scheduled && presetMatches(dom.textOf(el), baseFee, step);
  const trigger = await waitFor(run, dom.feePresetTrigger, "Fee Preset: field not found");
  if (isSet(trigger)) return;
  if (dom.textOf(trigger) !== "Custom") {
    await pickFromMenu(run, "Fee Preset", dom.feePresetTrigger, (items) => items.find(isSet) || items.find((i) => dom.textOf(i) === "Custom"), "Custom");
    const shown = await waitFor(run, () => { const t = dom.feePresetTrigger(); return t && (isSet(t) || dom.textOf(t) === "Custom") ? t : null; }, "Fee Preset: selection didn't apply", 3000);
    if (isSet(shown)) return;
  }
  await chooseFee(run, scheduled ? "Ending Fee" : "Base Fee", baseFee, scheduled);
  await chooseDropdown(run, stepLabel, step);
}

async function openAdvanced(run) {
  const toggle = await waitFor(run, dom.advancedToggle, "Advanced: section not found");
  if (toggle.getAttribute("aria-expanded") !== "true") dom.safeClick(toggle);
  await waitFor(run, () => dom.advancedToggle()?.getAttribute("aria-expanded") === "true" && dom.hasLabel("Fee Collection Mode"), "Advanced: section didn't open");
}

const rangeIsApplied = (label, percent, binStep) => rangeWithinSnap(dom.rangeInput(label)?.value, percent, binStep);

async function setRange(run, low, high, binStep) {
  const ends = [["Min Price", low], ["Max Price", high]];
  for (let attempt = 0; attempt < 5; attempt++) {
    for (const [label, percent] of ends) {
      if (rangeIsApplied(label, percent, binStep)) continue;
      const input = await waitFor(run, () => { const f = dom.rangeInput(label); return f && !f.disabled ? f : null; }, `${label}: field not found or locked`);
      dom.setInputValue(input, String(percent));
      dom.commitInput(input);
      await settle(run, () => rangeIsApplied(label, percent, binStep), 200);
    }
    const bothApplied = () => ends.every(([label, percent]) => rangeIsApplied(label, percent, binStep));
    await settle(run, bothApplied, 300);
    if (bothApplied()) return;
  }
  const failed = ends.find(([label, percent]) => !rangeIsApplied(label, percent, binStep)) || ends[0];
  throw new FillError(`${failed[0]}: the page didn't accept ${failed[1]}%`);
}

/** Both return whether the selection changed. */
async function selectBaseToken(run, mint) {
  const short = `${mint.slice(0, 4)}...${mint.slice(-4)}`;
  const isSelected = () => dom.textOf(dom.tokenField("Base Token")).includes(short);
  await waitFor(run, () => dom.tokenField("Base Token"), "Base Token: field not found");
  if (isSelected()) return false;
  const trigger = await waitFor(run, () => dom.tokenPickerTrigger(dom.tokenField("Base Token")), "Base Token: picker not found");
  // A hotkey can interrupt fillLinkedToken with the picker already open, or just after it chose the row
  if (!dom.tokenDialogSearch()) dom.safeClick(trigger);
  const search = await waitFor(run, dom.tokenDialogSearch, "Base Token: search didn't open", 3000);
  dom.setInputValue(search, mint);
  let row;
  try { row = await waitFor(run, () => isSelected() || dom.tokenDialogRow(mint), "Base Token: Meteora didn't find this token"); }
  catch (e) { if (!(e instanceof Cancelled)) dom.closeDialog(); throw e; }
  if (row !== true) dom.safeClick(row);
  await waitFor(run, isSelected, "Base Token: selection didn't apply");
  return true;
}

async function selectQuoteToken(run, quote) {
  const short = `${QUOTE_MINTS[quote].slice(0, 4)}...${QUOTE_MINTS[quote].slice(-4)}`;
  const isSelected = () => dom.textOf(dom.tokenField("Quote Token")).includes(short);
  if (isSelected()) return false;
  const pill = await waitFor(run, () => dom.fieldButton("Quote Token", quote), `Quote Token: ${quote} isn't available`);
  dom.safeClick(pill);
  await waitFor(run, isSelected, `Quote Token: ${quote} didn't apply`, 4000);
  return true;
}

/** `pairChanged`: a price already in the field may belong to the previous pair, so it doesn't count as typed. */
async function setInitialPrice(run, quote, offset, pairChanged) {
  const priceInput = () => { const f = dom.initialPriceInput(); return f && !f.disabled && !f.closest("[inert]") ? f : null; };
  const unit = () => priceInput()?.getAttribute("aria-label") || "";
  const isQuoted = () => unit().startsWith(`Initial price in ${quote} per `);
  const getInput = () => (isQuoted() ? priceInput() : null);
  await waitFor(run, priceInput, "Initial Price: field isn't available");
  if (!isQuoted() && unit().endsWith(` per ${quote}`)) {
    const invert = dom.invertPriceButton();
    if (invert) dom.safeClick(invert);
  }
  await waitFor(run, isQuoted, `Initial Price: the page doesn't show the price in ${quote}`, 3000);
  const hasTypedPrice = () => { const raw = (getInput()?.value || "").replace(/,/g, "").trim(); return !!raw && Number(raw) > 0; };
  const graceUntil = performance.now() + MARKET_PRICE_GRACE_MS;
  const readMarket = () => { const b = dom.marketPriceButton(); return b && !b.disabled ? marketPriceOf(dom.marketPriceText(b), quote) : null; };
  const found = await waitFor(run, () => readMarket() || (!pairChanged && performance.now() >= graceUntil && hasTypedPrice() ? "typed" : null),
    "No market price for this token. Type the initial price, then press the hotkey again.", 5000);
  if (found === "typed") return { price: getInput()?.value ?? "", typed: true };
  const button = dom.marketPriceButton();
  if (!button) throw new FillError("Initial Price: couldn't read the market price");
  dom.safeClick(button);
  await pause(run, 200);
  const market = await waitFor(run, () => { const value = getInput()?.value, now = readMarket(); return now && priceIsNear(value, now) ? String(value).replace(/,/g, "") : null; },
    "Initial Price: market price didn't apply", 2000);
  if (Number(offset) === 0) return { price: market, typed: false };
  const adjusted = applyOffset(market, offset);
  if (!adjusted) throw new FillError("Initial Price: couldn't apply the offset");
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

/** DLMM Pro users pick, name and reorder these buttons, so a strategy is found by its name and never by its position. */
async function selectProShape(run, strategy) {
  const name = proShapeName(strategy), isCustom = strategy.shape === CUSTOM_SHAPE, saved = dom.savedCurveNames();
  if (!isCustom && saved.includes(name)) throw new FillError(`Strategy: you also have a curve named "${name}". Rename it on Meteora so they can't be mixed up.`);
  const named = () => dom.strategyChips().filter((c) => dom.chipName(c) === name);
  await waitFor(run, () => dom.strategyChips().length > 0, "Strategy: no buttons found. Add some under Manage on this page.");
  const found = named();
  if (found.length > 1 || saved.filter((n) => n === name).length > 1) throw new FillError(`Strategy: more than one curve is named "${name}". Rename one on Meteora.`);
  if (!found.length) {
    const known = !isCustom || saved.includes(name);
    throw new FillError(known ? `Strategy: "${name}" has no button on this page. Add it to your favorites under Manage.` : `Strategy: Meteora has no curve named "${name}" in this browser.`);
  }
  if (found[0].disabled) throw new FillError(`Strategy: "${name}" is disabled`);
  dom.safeClick(found[0]);
  await waitFor(run, () => { const now = named(); return now.length === 1 && now[0].getAttribute("aria-pressed") === "true"; }, `Strategy: "${name}" didn't apply`, 3000);
}

const assertProAccess = () => { if (dom.proAccessNotice()) throw new FillError("DLMM Pro is in private beta. Connect a whitelisted wallet first."); };

/** DLMM and DLMM Pro share this form. `info.binStep` is the tick spacing on DLMM Pro; both step prices in 0.01%. */
async function fillDlmmPool(run, ctx, strategy) {
  const { settings, route } = ctx, isPro = route.kind === "dlmmProPool", shapeName = isPro ? proShapeName(strategy) : strategy.shape;
  if (isPro) assertProAccess();
  const info = await poolInfo(isPro ? "dlmmPro" : "dlmm", route.pool), { tokenSide, solSide } = poolSides(info);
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

  const amountsSetAt = performance.now();

  const lowTarget = Number(strategy.rangeDown) === 0 ? 0 : -Number(strategy.rangeDown), highTarget = Number(strategy.rangeUp);
  await setRange(run, lowTarget, highTarget, info.binStep);
  if (isPro) await selectProShape(run, strategy);
  else await clickOption(run, "Strategy", strategy.shape);
  await pause(run, Math.max(200, LATE_RANGE_MS - (performance.now() - amountsSetAt)));
  await setRange(run, lowTarget, highTarget, info.binStep);

  for (const [label, sym, mint, wanted] of [[tokenSide.symbol, tokenSide.symbol, tokenSide.mint, tokenAmount], ...(solSide ? [["SOL", solSide.symbol, solSide.mint, solAmount]] : [])]) {
    if (sameAmount(dom.amountInputForSymbol(sym, mint)?.value ?? "", wanted)) continue;
    // DLMM Pro empties the token that a range on one side of the price can't hold
    const oneSided = isPro && (lowTarget === 0 || highTarget === 0);
    throw new FillError(oneSided ? `${label}: Meteora removed the amount. A range on one side of the price takes only one token.` : `${label}: the amount changed while filling`);
  }
  if (isPro) assertProAccess();
  const low = dom.rangeInput("Min Price")?.value, high = dom.rangeInput("Max Price")?.value;
  const parts = [];
  if (tokenAmount) parts.push(`${tokenAmount} ${tokenSide.symbol}`);
  if (solSide && Number(strategy.solAmount) > 0) parts.push(`${strategy.solAmount} SOL`);
  const bins = dom.totalBins();
  return `${strategy.name}: ${parts.join(" + ") || "no amounts"}, ${low} / ${high}${bins ? ` (${bins} bins)` : ""}, ${shapeName}.${autoFillNote}${skippedSol}${walletWarning(settings)}`;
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

/** Shows the finished fill at once. Meteora looks the pair up after the fees change, so an earlier read can miss its warning or see the previous fees' one. */
async function withExistsNote(run, ctx, summaryOf) {
  ctx.setStatus(summaryOf(""), "ok");
  await pause(run, EXISTS_CHECK_MS);
  return summaryOf(dom.poolAlreadyExists() ? " Note: Meteora says this pool already exists." : "");
}

async function fillCreateDlmm(run, ctx, strategy) {
  const mint = requireCreateToken(ctx, strategy.quote);
  const baseChanged = await selectBaseToken(run, mint), quoteChanged = await selectQuoteToken(run, strategy.quote);
  const price = await setInitialPrice(run, strategy.quote, strategy.priceOffset, baseChanged || quoteChanged);
  await setPresetFees(run, strategy.baseFee, strategy.binStep);
  await openAdvanced(run);
  await clickOption(run, "Fee Collection Mode", strategy.feeMode);
  if (!sameAmount(dom.initialPriceInput()?.value ?? "", price.price)) throw new FillError("Initial Price: the price changed while filling");
  const mining = strategy.liquidityMining ? " Liquidity mining skipped: Meteora's form no longer offers it." : "";
  return withExistsNote(run, ctx, (exists) => `${strategy.name}: ${priceText(price, strategy.quote, strategy.priceOffset)}, ${strategy.baseFee}% / bin ${strategy.binStep}.${mining}${exists} Check it, then confirm yourself.`);
}

async function fillCreateDlmmPro(run, ctx, strategy) {
  const mint = requireCreateToken(ctx, strategy.quote), scheduled = strategy.feeMode === "Time Scheduler";
  assertProAccess();
  const baseChanged = await selectBaseToken(run, mint), quoteChanged = await selectQuoteToken(run, strategy.quote);
  const price = await setInitialPrice(run, strategy.quote, strategy.priceOffset, baseChanged || quoteChanged);
  await openAdvanced(run);
  // The fee mode decides which fees exist, and those decide the tick spacings and everything below them
  await clickOption(run, "Base Fee Mode", strategy.feeMode);
  await waitFor(run, () => dom.hasLabel("Scheduler Type") === scheduled && dom.hasLabel("Starting Fee") === scheduled, `Base Fee Mode: ${strategy.feeMode} didn't apply`, 3000);
  if (scheduled) {
    await clickOption(run, "Scheduler Type", strategy.schedulerType);
    await clickOption(run, "Starting Fee", `${strategy.initialFee}%`);
  }
  await setPresetFees(run, strategy.baseFee, strategy.tickSpacing, { stepLabel: "Tick Spacing", scheduled });
  await clickOption(run, "Dynamic Fee", strategy.dynamicFee ? "Yes" : "No");
  await clickOption(run, "Fee Collection Mode", strategy.collection);
  await clickOption(run, "Liquidity Mining", strategy.liquidityMining ? "Yes" : "No");
  if (!sameAmount(dom.initialPriceInput()?.value ?? "", price.price)) throw new FillError("Initial Price: the price changed while filling");
  const fees = scheduled ? `${strategy.initialFee}% to ${strategy.baseFee}%` : `${strategy.baseFee}%`;
  return withExistsNote(run, ctx, (exists) => `${strategy.name}: ${priceText(price, strategy.quote, strategy.priceOffset)}, ${fees} / tick ${strategy.tickSpacing}.${exists} Check it, then confirm yourself.`);
}

async function fillCreateDamm(run, ctx, strategy) {
  const mint = requireCreateToken(ctx, strategy.quote);
  let baseAmount = "";
  if (Number(strategy.basePct) > 0) {
    baseAmount = amountFromBalance(await walletBalance(requireWallet(ctx.settings), mint), strategy.basePct);
    if (!baseAmount) throw new FillError("No tokens of this kind in your wallet.");
  }
  const baseChanged = await selectBaseToken(run, mint), quoteChanged = await selectQuoteToken(run, strategy.quote);
  const price = await setInitialPrice(run, strategy.quote, "0", baseChanged || quoteChanged);
  await setAmount(run, () => { const f = dom.baseAmountInput(); return f && !f.disabled ? f : null; }, baseAmount, "Base Token Amount");

  await openAdvanced(run);
  await clickOption(run, "Base Fee Mode", strategy.feeMode);
  const usesScheduler = strategy.feeMode !== "Fixed", usesInitialFee = strategy.feeMode === "Time Scheduler";
  await waitFor(run, () => dom.hasLabel("Scheduler Type") === usesScheduler && dom.hasLabel("Starting Fee") === usesInitialFee,
    `Base Fee Mode: ${strategy.feeMode} didn't apply`, 3000);
  if (usesScheduler) await clickOption(run, "Scheduler Type", strategy.schedulerType);
  if (usesInitialFee) await clickOption(run, "Starting Fee", `${strategy.initialFee}%`);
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
  if (!sameAmount(dom.baseAmountInput()?.value ?? "", baseAmount)) throw new FillError("Base Token Amount: the amount changed while filling");
  return withExistsNote(run, ctx, (exists) => `${strategy.name}: ${priceText(price, strategy.quote, "0")}, ${baseAmount || "no"} base tokens, ${strategy.feeMode} ${strategy.feeTier}%.${exists} Check it, then confirm yourself.`);
}

async function execute(ctx, work, startMessage, careful) {
  const run = startRun(careful);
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
  const { kind } = ctx.route, key = STRATEGY_KEYS[kind];
  const strategy = ctx.settings[key]?.[slot];
  if (!strategy) return Promise.resolve(false);
  const runners = { dlmmPool: fillDlmmPool, dlmmProPool: fillDlmmPool, createDlmm: fillCreateDlmm, createDlmmPro: fillCreateDlmmPro, createDamm: fillCreateDamm };
  const startAfter = start && kind === "dlmmPool" && strategy.autoStart === true;
  return execute(ctx, async (run) => {
    assertValid(key, strategy);
    const summary = await runners[kind](run, ctx, strategy);
    return startAfter ? startPosition(run, ctx, summary) : summary;
  }, `Filling "${strategy.name}"...`, startAfter || kind === "dlmmProPool" || kind === "createDlmmPro");
}

/** Puts the token from a MetAgent create link into the form. Leaves a token that is already chosen alone. */
export function fillLinkedToken(ctx, mint) {
  return execute(ctx, async (run) => {
    const field = await waitFor(run, () => dom.tokenField("Base Token"), "Base Token: field not found");
    if (!/Select token/.test(dom.textOf(field))) return "";
    await selectBaseToken(run, mint);
    return "Token added. Press a hotkey to fill the rest.";
  }, "Adding the token...", false);
}

export function fillDamm(ctx, { retryUntilFunded = false, start = false } = {}) {
  const startAfter = start && ctx.settings.dammAutoStart === true;
  return execute(ctx, async (run) => {
    const error = checkDammPercent(ctx.settings.dammPercent);
    if (error) throw new FillError(`DAMM percentage: ${error}`);
    const summary = await fillDammPool(run, ctx, { retryUntilFunded });
    return startAfter ? startPosition(run, ctx, summary) : summary;
  }, "Filling...", startAfter);
}
