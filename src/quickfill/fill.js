/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Form Fill Runner
   Fills Meteora's forms step by step, waiting for each control. It
   stops at the first failure and says which step failed. It only
   fills: dom.safeClick refuses every submit, wallet and lock control,
   so the user's wallet confirmation is always the last step.
   Meteora rules the steps depend on:
   - With Auto-Fill on, range and shape changes rewrite both amounts,
     so a fill turns it off.
   - Entering an amount resets the range a moment later, so the range
     is set after the amounts and checked again.
   - Time Scheduler with a 50% initial fee removes "Quote +
     Compounding" (qf.dammInitialFees), so fees are set before the
     collection mode.
   - Clicking a quote token, even the one already selected, clears
     Initial Price; the market-price button fills it a moment after
     the click, with exactly the price in the button's text.
   - "Permanently lock" and Start Time are never touched.
   Auto-start (opt-in per DLMM strategy, and for the DAMM v2 pool page;
   never on create pages, never on the automatic fill on page load):
   after the fill is read back, startPosition clicks the form's own
   submit button through dom.startPosition. The wallet still asks.
   After changing this file or selectors.js, test on the live site
   with the unpacked extension: the page can't be mocked meaningfully.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  const FillError = qf.FillError; // src/quickfill/selectors.js
  class Cancelled extends Error {}

  const STEP_TIMEOUT_MS = 8000;
  const POLL_MS = 60;
  const DAMM_BALANCE_RETRY_MS = 500;
  const DAMM_BALANCE_WINDOW_MS = 15000;
  const START_WAIT_MS = 3000; // Meteora enables its submit button a moment after the amounts change
  const QUOTE_MINTS = { SOL: MetAgent.MINTS.WSOL, USDC: MetAgent.MINTS.USDC };

  let currentRun = null;

  // A new run or a page change cancels whatever was still running
  qf.cancelRun = function() {
    if (currentRun) currentRun.cancelled = true;
    currentRun = null;
  };

  function startRun() {
    qf.cancelRun();
    currentRun = { cancelled: false };
    return currentRun;
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

  // ── Background requests ──
  async function ask(message) {
    try {
      return (await MetAgent.ask(message)) || null;
    } catch {
      return null; // The extension was reloaded or the background is unavailable
    }
  }

  async function poolInfo(kind, pool) {
    const response = await ask({ type: MetAgent.MSG.POOL_INFO, kind, pool });
    if (!response?.success) throw new FillError("Couldn't look up this pool. Try again.");
    return response.data;
  }

  async function walletBalance(wallet, mint) {
    const response = await ask({ type: MetAgent.MSG.WALLET_BALANCE, wallet, mint });
    if (!response?.success) throw new FillError("Couldn't read your wallet balance. Try again.");
    return response;
  }

  function requireWallet(settings) {
    if (!settings.wallet) throw new FillError("Add your wallet address in settings first.");
    return settings.wallet;
  }

  // The amount for a percentage of the wallet's balance, as a decimal string. "" when the balance is empty.
  function amountFromBalance(balance, percent, fallbackDecimals) {
    const decimals = balance.decimals ?? fallbackDecimals ?? 0;
    const raw = MetAgent.solana.percentOfRaw(balance.raw, percent);
    return raw === "0" ? "" : MetAgent.solana.rawToDecimal(raw, decimals);
  }

  // ── Form steps ──
  // Sets an amount and reads it back. The form can re-render while it loads, so it retries before failing.
  async function setAmount(run, getInput, value, stepName) {
    const { dom } = qf;
    for (let attempt = 0; attempt < 3; attempt++) {
      const input = await waitFor(run, getInput, `${stepName}: field not found`);
      dom.setInputValue(input, value);
      await pause(run, 180);
      const current = getInput();
      if (current && qf.sameAmount(current.value, value)) return;
    }
    throw new FillError(`${stepName}: the page didn't accept the value`);
  }

  // Button groups (Yes/No, Spot/Curve/Bid Ask) expose no selected state, so these are clicked but not read back
  async function clickOption(run, label, text) {
    const { dom } = qf;
    const button = await waitFor(run, () => {
      const found = dom.fieldButton(label, text);
      return found && !found.disabled ? found : null;
    }, `${label}: "${text}" isn't available`);
    dom.safeClick(button);
    await pause(run, 120);
  }

  async function chooseDropdown(run, label, optionText) {
    const { dom } = qf;
    const trigger = await waitFor(run, () => {
      const found = dom.dropdownTrigger(label);
      return found && !found.disabled ? found : null;
    }, `${label}: field isn't available`);

    if (dom.textOf(trigger) === optionText) return;

    const hasOptions = () => dom.dropdownOptions(dom.dropdownTrigger(label)).length > 0;
    if (!hasOptions()) dom.safeClick(trigger);
    await waitFor(run, hasOptions, `${label}: list didn't open`, 3000);

    const option = dom.dropdownOptions(dom.dropdownTrigger(label)).find((b) => dom.textOf(b) === optionText);
    if (!option) {
      dom.safeClick(dom.dropdownTrigger(label)); // Close the list again
      throw new FillError(`${label}: ${optionText} isn't offered on this page`);
    }
    dom.safeClick(option);
    await waitFor(run, () => dom.textOf(dom.dropdownTrigger(label)) === optionText, `${label}: ${optionText} didn't apply`, 3000);
  }

  function rangeIsApplied(label, percent, binStep) {
    return qf.rangeWithinSnap(qf.dom.rangeInput(label)?.value, percent, binStep);
  }

  // Entering an amount makes Meteora reset the range by itself a moment later (SOL only becomes
  // -42% / 0%), which can overwrite a value set too early. So both ends are set and re-checked
  // together until they hold.
  async function setRange(run, low, high, binStep) {
    const { dom } = qf;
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
    const failed = ends.find(([label, percent]) => !rangeIsApplied(label, percent, binStep));
    throw new FillError(`${failed[0]}: the page didn't accept ${failed[1]}%`);
  }

  async function selectBaseToken(run, mint) {
    const { dom } = qf;
    const short = `${mint.slice(0, 4)}...${mint.slice(-4)}`;
    const field = await waitFor(run, () => dom.tokenField("Base Token"), "Base Token: field not found");
    if (dom.textOf(field).includes(short)) return;

    const trigger = await waitFor(run, () => dom.tokenPickerTrigger(dom.tokenField("Base Token")), "Base Token: picker not found");
    dom.safeClick(trigger);
    const search = await waitFor(run, dom.tokenDialogSearch, "Base Token: search didn't open", 3000);
    dom.setInputValue(search, mint);
    let row;
    try {
      row = await waitFor(run, () => dom.tokenDialogRow(mint), "Base Token: Meteora didn't find this token");
    } catch (e) {
      dom.closeDialog();
      throw e;
    }
    dom.safeClick(row);
    await waitFor(run, () => {
      const current = dom.tokenField("Base Token");
      return current && dom.textOf(current).includes(short);
    }, "Base Token: selection didn't apply");
  }

  // Clicking a quote, even the one already selected, makes Meteora clear Initial Price, so a quote that
  // is already selected isn't clicked: a price the user typed stays.
  async function selectQuoteToken(run, quote) {
    const { dom } = qf;
    const mint = QUOTE_MINTS[quote];
    const short = `${mint.slice(0, 4)}...${mint.slice(-4)}`;
    const isSelected = () => {
      const field = dom.tokenField("Quote Token");
      return !!field && dom.textOf(field).includes(short);
    };
    if (isSelected()) return;
    const pill = await waitFor(run, () => dom.fieldButton("Quote Token", quote), `Quote Token: ${quote} isn't available`);
    dom.safeClick(pill);
    await waitFor(run, isSelected, `Quote Token: ${quote} didn't apply`, 4000);
  }

  /**
   * Initial Price from the page's market-price button (it is in the right quote unit), plus the offset.
   * The offset is applied to the price in the button's text, never to the field: the field changes a
   * moment after the click, so reading it right away can return the price that was there before.
   * Without a market price, a price the user typed is kept as is (no offset). Resolves { price, typed }.
   */
  async function setInitialPrice(run, quote, offset) {
    const { dom } = qf;
    const getInput = () => {
      const found = dom.fieldInput("Initial Price");
      return found && !found.disabled ? found : null;
    };
    await waitFor(run, getInput, "Initial Price: field isn't available");

    const found = await waitFor(run, () => dom.marketPriceButton(quote) || (getInput()?.value ? "typed" : null),
      "No market price for this token. Type the initial price, then press the hotkey again.", 5000);
    if (found === "typed") return { price: getInput().value, typed: true };

    const market = qf.marketPriceOf(dom.textOf(found));
    if (!market) throw new FillError("Initial Price: couldn't read the market price");
    dom.safeClick(found);
    await waitFor(run, () => qf.sameAmount(getInput()?.value ?? "", market), "Initial Price: market price didn't apply", 2000);
    if (Number(offset) === 0) return { price: market, typed: false };

    const adjusted = qf.applyOffset(market, offset);
    if (!adjusted) throw new FillError("Initial Price: couldn't apply the offset");
    await setAmount(run, getInput, adjusted, "Initial Price");
    return { price: adjusted, typed: false };
  }

  // "price 0.0031 SOL", or for a price the user typed "your price 0.5 SOL (offset not applied)"
  function priceText({ price, typed }, quote, offset) {
    if (!typed) return `price ${price} ${quote}`;
    return `your price ${price} ${quote}${Number(offset) !== 0 ? " (offset not applied)" : ""}`;
  }

  // ── Page runners ──
  // Wrong-wallet warning. A warning only: Meteora shows a short address, so this compares its two ends.
  function walletWarning(settings) {
    const shown = qf.dom.connectedWalletShort();
    if (!shown || !settings.wallet) return "";
    const [start, end] = shown.split("...");
    const same = settings.wallet.startsWith(start) && settings.wallet.endsWith(end);
    return same ? "" : " Warning: the connected wallet isn't your saved wallet.";
  }

  function assertPoolForm() {
    if (!qf.dom.createPositionTabActive()) throw new FillError("Open the Create Position tab first.");
  }

  // Auto-start: clicks the position form's submit button once the fill has been checked. It never starts
  // with the wrong wallet connected or an unticked risk box, and stops with the filled summary when
  // Meteora's button isn't ready, so the user can still check the form and start it by hand.
  async function startPosition(run, ctx, summary) {
    const { dom } = qf;
    const notStarted = (why) => new FillError(`${summary} Not started: ${why}`);
    if (walletWarning(ctx.settings)) throw notStarted("the connected wallet isn't your saved wallet.");
    const risk = dom.riskCheckbox();
    if (risk && risk.dataset.state !== "checked") throw notStarted("tick the unverified-token box, then start it yourself.");

    const ready = () => {
      const button = dom.startButton();
      return button && !button.disabled && qf.isStartControl(dom.textOf(button)) ? button : null;
    };
    let button;
    try {
      button = await waitFor(run, ready, "", START_WAIT_MS);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      const shown = dom.startButton();
      const label = shown ? dom.textOf(shown) : "";
      if (!shown) throw notStarted("Meteora's start button wasn't found. Start it yourself.");
      if (!qf.isStartControl(label)) throw notStarted(`Meteora's button says "${label}". Start it yourself.`);
      throw notStarted(`Meteora's "${label}" button is disabled. Check the form.`);
    }
    if (run.cancelled) throw new Cancelled();
    dom.startPosition(button);
    return `${summary} Started: approve it in your wallet.`;
  }

  async function fillDlmmPool(run, ctx, strategy) {
    const { dom } = qf;
    const { settings, route } = ctx;
    const info = await poolInfo("dlmm", route.pool);
    const { tokenSide, solSide } = qf.poolSides(info, MetAgent.TRUSTED_QUOTE_MINTS);

    let tokenAmount = "";
    if (Number(strategy.tokenPct) > 0) {
      const balance = await walletBalance(requireWallet(settings), tokenSide.mint);
      tokenAmount = amountFromBalance(balance, strategy.tokenPct, tokenSide.decimals);
      if (!tokenAmount) throw new FillError(`No ${tokenSide.symbol} in your wallet.`);
    }

    await waitFor(run, () => dom.amountInputs().length >= 2 || !dom.createPositionTabActive(), "The form didn't load.");
    assertPoolForm();

    // Auto-Fill would rewrite both amounts on every range or shape change
    const toggle = await waitFor(run, dom.autoFillToggle, "Auto-Fill: toggle not found");
    let autoFillNote = "";
    if (dom.autoFillIsOn(toggle)) {
      dom.safeClick(toggle);
      await waitFor(run, () => !dom.autoFillIsOn(dom.autoFillToggle()), "Auto-Fill: couldn't turn it off", 2000);
      autoFillNote = " Auto-Fill turned off.";
    }

    // Amounts first, as the form expects
    await setAmount(run, () => dom.amountInputForSymbol(tokenSide.symbol), tokenAmount, tokenSide.symbol);
    let skippedSol = "";
    if (solSide) {
      await setAmount(run, () => dom.amountInputForSymbol(solSide.symbol), Number(strategy.solAmount) > 0 ? strategy.solAmount : "", "SOL");
    } else if (Number(strategy.solAmount) > 0) {
      skippedSol = " SOL amount skipped: this pool has no SOL side.";
    }

    const lowTarget = Number(strategy.rangeDown) === 0 ? 0 : -Number(strategy.rangeDown);
    const highTarget = Number(strategy.rangeUp);
    await setRange(run, lowTarget, highTarget, info.binStep);
    await clickOption(run, "Strategy", strategy.shape);
    await pause(run, 200);

    // Everything must have survived the later steps
    await setRange(run, lowTarget, highTarget, info.binStep);
    const tokenInput = dom.amountInputForSymbol(tokenSide.symbol);
    if (!tokenInput || !qf.sameAmount(tokenInput.value, tokenAmount)) throw new FillError(`${tokenSide.symbol}: the amount changed while filling`);
    const low = dom.rangeInput("Min Price")?.value;
    const high = dom.rangeInput("Max Price")?.value;

    const parts = [];
    if (tokenAmount) parts.push(`${tokenAmount} ${tokenSide.symbol}`);
    if (solSide && Number(strategy.solAmount) > 0) parts.push(`${strategy.solAmount} SOL`);
    const bins = dom.totalBins();
    return `${strategy.name}: ${parts.join(" + ") || "no amounts"}, ${low} / ${high}${bins ? ` (${bins} bins)` : ""}, ${strategy.shape}.${autoFillNote}${skippedSol}${walletWarning(settings)}`;
  }

  async function fillDammPool(run, ctx, { retryUntilFunded }) {
    const { dom } = qf;
    const { settings, route } = ctx;
    const wallet = requireWallet(settings);
    const info = await poolInfo("damm", route.pool);
    const { tokenSide } = qf.poolSides(info, MetAgent.TRUSTED_QUOTE_MINTS);

    // Started before the form exists: on a fresh page this is usually done first
    let balance = await walletBalance(wallet, tokenSide.mint);
    let amount = amountFromBalance(balance, settings.dammPercent, tokenSide.decimals);

    const getInput = () => dom.amountInputForSymbol(tokenSide.symbol);
    await waitFor(run, () => getInput() || !dom.createPositionTabActive(), "The form didn't load.");
    assertPoolForm();

    // Right after a buy the balance can still be 0 until the transaction lands
    if (!amount && retryUntilFunded) {
      ctx.setStatus(`Waiting for your ${tokenSide.symbol} to arrive...`, "working");
      const deadline = performance.now() + DAMM_BALANCE_WINDOW_MS;
      while (!amount && performance.now() < deadline) {
        await pause(run, DAMM_BALANCE_RETRY_MS);
        try {
          balance = await walletBalance(wallet, tokenSide.mint);
          amount = amountFromBalance(balance, settings.dammPercent, tokenSide.decimals);
        } catch {
          // One failed read shouldn't end the wait
        }
      }
    }
    if (!amount) throw new FillError(`No ${tokenSide.symbol} in your wallet.`);

    await setAmount(run, getInput, amount, tokenSide.symbol);

    let riskNote = "";
    const allVerified = info.tokenX.verified && info.tokenY.verified;
    if (!allVerified) {
      const box = await waitFor(run, dom.riskCheckbox, "x", 1500).catch((e) => {
        if (e instanceof Cancelled) throw e;
        return null;
      });
      if (box && box.dataset.state !== "checked") {
        if (settings.autoTickRisk) {
          dom.safeClick(box);
          riskNote = " Risk box ticked.";
        } else {
          riskNote = " Tick the unverified-token box yourself.";
        }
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
    const { dom } = qf;
    const mint = requireCreateToken(ctx, strategy.quote);

    let baseAmount = "";
    if (Number(strategy.basePct) > 0) {
      const balance = await walletBalance(requireWallet(ctx.settings), mint);
      baseAmount = amountFromBalance(balance, strategy.basePct);
      if (!baseAmount) throw new FillError("No tokens of this kind in your wallet.");
    }

    await selectBaseToken(run, mint);
    await selectQuoteToken(run, strategy.quote);
    const price = await setInitialPrice(run, strategy.quote, "0");

    await setAmount(run, () => {
      const found = dom.fieldInput("Base Token Amount");
      return found && !found.disabled ? found : null;
    }, baseAmount, "Base Token Amount");

    // Fees before collection: the initial fee decides whether Quote + Compounding is offered at all
    await clickOption(run, "Base Fee Mode", strategy.feeMode);
    const usesScheduler = strategy.feeMode !== "Fixed";
    const usesInitialFee = strategy.feeMode === "Time Scheduler";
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
    }

    await clickOption(run, "Dynamic Fee", strategy.dynamicFee ? "Yes" : "No");

    // Everything that can be read back must have survived the later steps
    if (compounding) {
      const shown = dom.fieldInput("Compounding Fee")?.value;
      if (shown !== `${strategy.compoundPct}%`) throw new FillError(`Compounding Fee: the page shows ${shown || "nothing"}`);
    }
    if (!qf.sameAmount(dom.fieldInput("Base Token Amount")?.value ?? "", baseAmount)) throw new FillError("Base Token Amount: the amount changed while filling");

    const exists = dom.poolAlreadyExists() ? " Note: Meteora says this pool already exists." : "";
    return `${strategy.name}: ${priceText(price, strategy.quote, "0")}, ${baseAmount || "no"} base tokens, ${strategy.feeMode} ${strategy.feeTier}%.${exists} Check it, then confirm yourself.`;
  }

  // ── Entry points ──
  async function execute(ctx, work, startMessage) {
    const run = startRun();
    ctx.setStatus(startMessage, "working");
    try {
      const summary = await work(run);
      if (!run.cancelled) ctx.setStatus(summary, "ok");
      return true;
    } catch (e) {
      if (e instanceof Cancelled || run.cancelled) return false;
      // Only our own messages reach the status line. Anything else is a bug or a page change.
      if (e instanceof FillError) ctx.setStatus(e.message, "error");
      else {
        console.warn("[MetAgent Quick Fill] Fill failed:", e);
        ctx.setStatus("The fill stopped unexpectedly. Meteora's page may have changed.", "error");
      }
      return false;
    } finally {
      if (currentRun === run) currentRun = null;
    }
  }

  // Stored values are re-checked here, in case storage was edited outside the window
  function assertValid(kind, strategy) {
    const fields = Object.keys(qf.validateStrategy(kind, strategy));
    if (fields.length) throw new FillError(`This strategy has an invalid value (${fields[0]}). Edit it first.`);
  }

  // start: the user pressed the hotkey or clicked (only then may auto-start run). Create pages never start.
  qf.fillStrategy = function(ctx, slot, { start = false } = {}) {
    const { kind } = ctx.route;
    const key = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" }[kind];
    const strategy = ctx.settings[key]?.[slot];
    if (!strategy) return Promise.resolve(false);
    const runners = { dlmmPool: fillDlmmPool, createDlmm: fillCreateDlmm, createDamm: fillCreateDamm };
    const startAfter = start && kind === "dlmmPool" && strategy.autoStart === true;
    return execute(ctx, async (run) => {
      assertValid(key, strategy);
      const summary = await runners[kind](run, ctx, strategy);
      return startAfter ? startPosition(run, ctx, summary) : summary;
    }, `Filling "${strategy.name}"...`);
  };

  // start: as above. The automatic fill on page load never passes it.
  qf.fillDamm = function(ctx, { retryUntilFunded = false, start = false } = {}) {
    const startAfter = start && ctx.settings.dammAutoStart === true;
    return execute(ctx, async (run) => {
      const error = qf.checkDammPercent(ctx.settings.dammPercent);
      if (error) throw new FillError(`DAMM percentage: ${error}`);
      const summary = await fillDammPool(run, ctx, { retryUntilFunded });
      return startAfter ? startPosition(run, ctx, summary) : summary;
    }, "Filling...");
  };
})(MetAgent.qf);
