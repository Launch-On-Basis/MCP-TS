
import { BUY_BLOCK_REASONS, ValidationError, type BuyBlockReason } from "basis-sdk";

export type MarketKind = "public" | "private";

function text(reason: BuyBlockReason, kind: MarketKind): string {
  switch (reason) {
    case "host paused":
      return kind === "private"
        ? "Predictions on creator-managed markets are paused right now. Try again later."
        : "Predictions on BASIS markets are paused right now. Try again later.";
    case "market resolved":
      return "This market is resolved, so predictions are over.";
    case "Betting closed":
      return (
        (kind === "private"
          ? "Predictions on this market have closed: its end time has passed, or the panel has started voting."
          : "Predictions on this outcome have closed: its own close time or the market's end time has passed.") +
        " Its listed shares can still be bought: see get_order_book and buy_multiple_orders."
      );
    case "Outcome proposed":
      return "A result has been proposed, so predictions are closed. Listed shares can still be bought while the order book is open.";
    case "voting started":
      return "The panel has started voting on this market, so predictions are closed. Listed shares can still be bought while the order book is open.";
    case "outcome":
      return `That outcome isn't on this market. See its outcomes with ${kind === "private" ? "private_get_market" : "get_market_info"}.`;
    case "not whitelisted":
      return "This market is in its presale phase and the wallet isn't on its whitelist. Ask the creator to add it.";
    case "not invited":
      return "This market is invite-only and the wallet isn't invited. Ask the creator to invite it.";
    case "convert closed":
      return "Predictions can't be processed right now. Try again later.";
    case "pair not active":
      return "Trading on the main this market runs on is paused right now, so predictions can't go through. Try again once it reopens.";
    case "Trading is not enabled":
      return "Trading on the main this market runs on hasn't opened yet, so predictions can't go through. Try again once it opens.";
    case "pair asset paused":
      return "The pair asset this market pays in (e.g. USDG) is paused by its issuer right now, so nothing can be paid in or out. Try again once it resumes.";
  }
}

export function isBlockReason(rule: string | null | undefined): rule is BuyBlockReason {
  return !!rule && (BUY_BLOCK_REASONS as readonly string[]).includes(rule);
}

/** The plain reason a prediction is blocked, or null when it isn't. */
export function blockText(reason: BuyBlockReason | null | undefined, kind: MarketKind): string | null {
  return reason ? text(reason, kind) : null;
}

/**
 * An SDK refusal of a prediction in plain words: a block reason, a zero amount, or a quote that gives no shares.
 * Anything else is returned unchanged.
 */
export function rewordPredictionRefusal(e: unknown, kind: MarketKind): unknown {
  if (!(e instanceof ValidationError)) return e;
  if (isBlockReason(e.rule)) return new ValidationError(e.rule, text(e.rule, kind));
  if (/must be above 0/i.test(e.message)) return new ValidationError(e.rule, "The amount must be more than 0.");
  if ((e.rule === "minShares" || e.rule === "minTokens" || e.rule === "MinSharesNotMet") && /is above .* now/.test(e.message)) {
    return new ValidationError(e.rule, "The minimum you asked for is more than this prediction gets right now, so it would be refused. Lower it, or leave it out.");
  }
  if (e.rule === "minShares" || /gives 0 shares/i.test(e.message)) {
    return new ValidationError(e.rule, "That amount is too small to get any shares. Predict a bigger amount.");
  }
  return e;
}
