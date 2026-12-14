
import { z } from "zod";
import { formatEther, type Address } from "viem";
import {
  BasisApiError,
  RESULT_ANY_TIME,
  TxNotConfirmedError,
  ValidationError,
  canonicalMarketTimes,
  type BasisClient,
  type MarketApproval,
  type MarketApprovalResponse,
  type MarketType,
} from "basis-sdk";
import { GuidedError } from "./errors.js";

const NOT_SENT = "Nothing was sent.";

export const END_TIME_NEEDED = `Set end_time (for an event, its start) or pass open_ended: true for a question with no date. ${NOT_SENT}`;

export const FROZEN_TEXT = `frozen: true (a presale phase) needs presale_tokens above 0, more than your seed buys. ${NOT_SENT}`;

/** Unix seconds as an ISO date. */
function iso(sec: bigint | number): string {
  return new Date(Number(sec) * 1000).toISOString();
}


/** end_time, open_ended and result_time, worded for the market's kind; outcome_close_times on public markets only. */
export function timeParams(kind: MarketType) {
  const firstStop = kind === "private" ? "the panel's first vote" : "the first proposal";
  return {
    end_time: z
      .union([z.string(), z.number()])
      .optional()
      .describe(
        "When predictions close: an ISO date (2026-12-31T23:59:00Z) or unix seconds, at least about 1 hour ahead and at most " +
          "1825 days. For an event, set end_time to its start. Required unless open_ended is true.",
      ),
    open_ended: z
      .boolean()
      .optional()
      .describe(
        `true: a question with no date. Predictions stay open until ${firstStop}, and ${kind === "private" ? "the panel can vote" : "a result can be proposed"} ` +
          "any time. Use it only for questions with no date. Default false: give end_time.",
      ),
    result_time: z
      .union([z.string(), z.number()])
      .optional()
      .describe(
        `Optional, with end_time: from when the result can come in${kind === "private" ? " (the panel's votes open then)" : ""}. A date after ` +
          "end_time: predictions close at end_time and the result waits until then (a race: close at its start, result at its finish). " +
          `A date before end_time, or "any_time": the result can come in from then, and ${firstStop} closes predictions. Default: at end_time.`,
      ),
  };
}

export function outcomeCloseTimesParam() {
  return z
    .array(z.union([z.string(), z.number()]))
    .min(2)
    .max(150)
    .optional()
    .describe(
      "Optional, one entry per outcome in their order: when predictions on that outcome close, an ISO date or unix seconds " +
        "before end_time, or 0 to close with the market at end_time (at least one outcome must). Each outcome's result can " +
        "come in from its own close. Only on one-winner markets with end_time and no result_time.",
    );
}


/** A date: ISO text or unix seconds (a value that is clearly milliseconds is read as such). */
export function parseDate(v: string | number, field: string): bigint {
  const bad = () => new ValidationError(field, `${field} must be an ISO date like 2026-12-31T18:00:00Z or unix seconds; got ${JSON.stringify(v)}. ${NOT_SENT}`);
  let sec: number;
  if (typeof v === "number") {
    if (!Number.isInteger(v) || v < 0) throw bad();
    sec = v;
  } else {
    const s = v.trim();
    if (/^\d+$/.test(s)) {
      sec = Number(s);
    } else {
      const ms = Date.parse(s);
      if (Number.isNaN(ms)) throw bad();
      sec = Math.floor(ms / 1000);
    }
  }
  if (!Number.isSafeInteger(sec)) throw bad();
  if (sec > 1e11) sec = Math.floor(sec / 1000);
  return BigInt(sec);
}

/** 0, "0" or an "open" word: no time given. */
function isNone(v: string | number): boolean {
  return typeof v === "number" ? v === 0 : /^(0|open|open-ended|none)$/i.test(v.trim());
}

export interface CreateTimesIn {
  end_time?: string | number;
  open_ended?: boolean;
  result_time?: string | number;
  outcome_close_times?: (string | number)[];
}

/** A market's times as sent: `endTime` 0 when open-ended; `eventEnd` and `optionCloses` in the one canonical form. */
export interface CreateTimes {
  endTime: bigint;
  openEnded: boolean;
  /** 0 = at the close; 1 (`RESULT_ANY_TIME`) = any time; else from then. */
  eventEnd: bigint;
  /** [] = every outcome closes with the market; else one per outcome, 0 = with the market. */
  optionCloses: bigint[];
}

/**
 * The create's times from the tool's inputs, checked before anything is read, reviewed or sent: exactly one of end_time
 * or open_ended: true (D1: an end time of 0 alone is refused); result_time only with end_time ("any_time", or a date
 * already past, is the canonical "any time"); outcome_close_times only on a dated one-winner market without
 * result_time, one per outcome, each before end_time, at least one with the market. `places` is the payout split's
 * length (1 = one winner). The clock rules (how far ahead) are the SDK's.
 */
export function createTimes(a: CreateTimesIn, kind: MarketType, outcomes: number, places: number): CreateTimes {
  if (a.open_ended === true) {
    if (a.end_time !== undefined && !isNone(a.end_time)) {
      throw new ValidationError("end_time", `Give end_time or open_ended: true, not both. ${END_TIME_NEEDED}`);
    }
    if (a.result_time !== undefined && !isNone(a.result_time)) {
      throw new ValidationError(
        "result_time",
        `result_time needs end_time: an open-ended market takes its result any time already. Leave result_time out, or set end_time instead of open_ended. ${NOT_SENT}`,
      );
    }
    if (a.outcome_close_times !== undefined) {
      throw new ValidationError("outcome_close_times", `outcome_close_times need end_time: outcomes can close on their own dates only on a market with an end time. ${NOT_SENT}`);
    }
    return { endTime: 0n, openEnded: true, eventEnd: 0n, optionCloses: [] };
  }
  if (a.end_time === undefined || isNone(a.end_time)) throw new ValidationError("end_time", END_TIME_NEEDED);
  const endTime = parseDate(a.end_time, "end_time");

  let eventEnd = 0n;
  if (a.result_time !== undefined && !isNone(a.result_time)) {
    if (typeof a.result_time === "string" && /^any[ _-]?time$/i.test(a.result_time.trim())) {
      eventEnd = RESULT_ANY_TIME;
    } else {
      eventEnd = parseDate(a.result_time, "result_time");
      if (eventEnd <= BigInt(Math.floor(Date.now() / 1000))) eventEnd = RESULT_ANY_TIME;
    }
  }

  let closes: bigint[] = [];
  if (a.outcome_close_times !== undefined) {
    if (kind === "private") throw new ValidationError("outcome_close_times", `Outcomes can't close on their own dates on a private market. ${NOT_SENT}`);
    if (a.outcome_close_times.length !== outcomes) {
      throw new ValidationError(
        "outcome_close_times",
        `outcome_close_times needs one entry per outcome (${outcomes}), in the outcomes' order; got ${a.outcome_close_times.length}. ${NOT_SENT}`,
      );
    }
    closes = a.outcome_close_times.map((v, i) => (isNone(v) ? 0n : parseDate(v, `outcome_close_times[${i}]`)));
  }
  const t = canonicalMarketTimes(endTime, eventEnd, closes, kind);
  if (t.optionCloses.length) {
    if (t.eventEnd !== 0n) {
      throw new ValidationError("outcome_close_times", `outcome_close_times can't go with result_time: each outcome's result comes in from its own close. ${NOT_SENT}`);
    }
    if (places !== 1) {
      throw new ValidationError("outcome_close_times", `outcome_close_times are for one-winner markets only (leave payout_split_percent out, or [100]). ${NOT_SENT}`);
    }
    t.optionCloses.forEach((c, i) => {
      if (c > endTime) {
        throw new ValidationError(
          "outcome_close_times",
          `outcome_close_times[${i}] (${iso(c)}) is after end_time (${iso(endTime)}): an outcome closes before end_time, or with it (0). ${NOT_SENT}`,
        );
      }
    });
    if (!t.optionCloses.includes(0n)) {
      throw new ValidationError("outcome_close_times", `At least one outcome must close with the market: give it 0 (it closes at end_time). ${NOT_SENT}`);
    }
  }
  return { endTime, openEnded: false, eventEnd: t.eventEnd, optionCloses: [...t.optionCloses] };
}

/** A market's times, from a create or a live read. */
export interface TimesView {
  /** 0 = open-ended. */
  endTime: bigint;
  /** 0 = at the close. */
  eventEnd: bigint;
  /** The result can come in any time before the close. */
  resultAnyTime: boolean;
  /** Each outcome's close, own or the market's (0 also means the market's); empty when unknown. */
  closes: readonly bigint[];
}

/** An outcome closes on its own date (before the market's end time). */
export function ownClose(t: TimesView, i: number): bigint | null {
  const c = t.closes[i] ?? 0n;
  return t.endTime !== 0n && c !== 0n && c !== t.endTime ? c : null;
}

/**
 * When predictions close and when the result can come in, in words. Public: `resultFrom`; private: `votingOpens`
 * (the panel votes from the result time).
 */
export function timesOut(kind: MarketType, t: TimesView): Record<string, unknown> {
  const firstStop = kind === "private" ? "the panel's first vote" : "the first proposal";
  const key = kind === "private" ? "votingOpens" : "resultFrom";
  if (t.endTime === 0n) {
    return { predictionsClose: `open-ended: at ${firstStop}`, [key]: "any time" };
  }
  const own = t.closes.some((_, i) => ownClose(t, i) !== null);
  const early = t.resultAnyTime || (t.eventEnd > 0n && t.eventEnd < t.endTime);
  return {
    predictionsClose: iso(t.endTime),
    [key]: t.resultAnyTime ? "any time" : t.eventEnd > 0n ? iso(t.eventEnd) : own ? "each outcome from its own close" : iso(t.endTime),
    ...(early ? { note: `The result can come in before predictions close: ${firstStop} closes them.` } : {}),
    ...(own ? { ownCloses: "Some outcomes close before the market: see closes on each outcome." } : {}),
  };
}

/** The times a create sent, as the create's result shows them. */
export function sentTimes(kind: MarketType, t: CreateTimes, names: readonly string[]): Record<string, unknown> {
  const view: TimesView = { endTime: t.endTime, eventEnd: t.eventEnd, resultAnyTime: t.eventEnd === RESULT_ANY_TIME, closes: t.optionCloses };
  const out = timesOut(kind, view);
  if (t.optionCloses.length) {
    delete out.ownCloses;
    out.outcomeCloses = t.optionCloses.map((c, i) => ({ id: i, name: names[i] ?? null, closes: iso(c === 0n ? t.endTime : c) }));
  }
  return out;
}


/**
 * Payout split in percent ([70, 30]) to basis points ([7000, 3000]), checked by the market's rules before anything is
 * sent or reviewed: 1 to 10 places, fewer than the outcomes, each at least `outcomes` bps, never rising, summing
 * to 100.
 */
export function splitToBps(split: number[] | undefined, outcomes: number): number[] | undefined {
  if (!split) return undefined;
  const field = "payout_split_percent";
  if (split.length >= outcomes) {
    throw new ValidationError(field, `payout_split_percent has ${split.length} places, but the market has ${outcomes} outcomes: it needs fewer places than outcomes. ${NOT_SENT}`);
  }
  const out: number[] = [];
  split.forEach((pct, i) => {
    const bps = Math.round(pct * 100);
    if (!Number.isFinite(pct) || Math.abs(bps - pct * 100) > 1e-6) {
      throw new ValidationError(field, `payout_split_percent[${i}] must be a percent with at most 2 decimals; got ${pct}. ${NOT_SENT}`);
    }
    if (bps < outcomes) {
      throw new ValidationError(field, `Each place must get at least ${outcomes / 100}% on a market of ${outcomes} outcomes; payout_split_percent[${i}] is ${pct}. ${NOT_SENT}`);
    }
    if (i > 0 && bps > out[i - 1]) {
      throw new ValidationError(field, `payout_split_percent must never rise: place ${i + 1} (${pct}%) is above place ${i} (${out[i - 1] / 100}%). ${NOT_SENT}`);
    }
    out.push(bps);
  });
  const sum = out.reduce((a, b) => a + b, 0);
  if (sum !== 10_000) throw new ValidationError(field, `payout_split_percent must add up to 100; it adds up to ${sum / 100}. ${NOT_SENT}`);
  return out;
}


/**
 * The outcome pictures keyed by the reviewed outcome names. The same names in another order: each picture follows its
 * name; names reworded in place: each picture follows its position; reworded and reordered: refused, since a picture
 * can't be matched to its outcome then.
 */
export function moveArt(art: Record<string, string>, given: readonly string[], reviewed: readonly string[]): Record<string, string> {
  const g = given.map((o) => o.trim());
  const r = reviewed.map((o) => o.trim());
  const moved: Record<string, string> = {};
  if (JSON.stringify([...g].sort()) === JSON.stringify([...r].sort())) {
    for (const [label, pic] of Object.entries(art)) moved[label.trim()] = pic;
    return moved;
  }
  if (r.some((o, i) => o !== g[i] && g.includes(o))) {
    throw new GuidedError(`BASIS review changed the order of the outcomes: pictures can't be matched. ${NOT_SENT}`);
  }
  for (const [label, pic] of Object.entries(art)) moved[r[g.indexOf(label.trim())]] = pic;
  return moved;
}

export interface ReviewRequest {
  name: string;
  symbol: string;
  description?: string;
  outcomes: readonly string[];
  times: CreateTimes;
  main: Address;
  /** Raw pair asset; left out = the floor. */
  seed?: bigint;
  /** Private: invite-only (its own seed floor). */
  privateEvent?: boolean;
}

export interface Reviewed {
  approval: MarketApproval;
  name: string;
  symbol: string;
  outcomes: string[];
  outcomeArt: Record<string, string>;
}

/**
 * BASIS review before the create, used when outcome pictures are given and review is on: the pictures are uploaded
 * keyed by the final outcome names, so each picture follows its outcome when the review rewords them. Sends the times
 * in the canonical form, the same values the create then sends with the approval.
 */
export async function reviewFirst(client: BasisClient, kind: MarketType, req: ReviewRequest, art: Record<string, string>): Promise<Reviewed> {
  const given = req.outcomes.map((o) => o.trim());
  let res: MarketApprovalResponse;
  try {
    res = await client.api.approveMarket({
      marketType: kind,
      name: req.name.trim(),
      symbol: req.symbol.trim(),
      description: req.description,
      outcomes: given,
      endTime: req.times.endTime,
      eventEnd: req.times.eventEnd,
      optionCloses: req.times.optionCloses,
      main: req.main,
      ...(kind === "private" ? { privateEvent: req.privateEvent } : {}),
      ...(req.seed !== undefined ? { seedAmount: req.seed } : {}),
    });
  } catch (e) {
    throw rewordCreate(e, kind, given.length);
  }
  if (!res.approved) {
    throw new GuidedError(
      `BASIS did not approve this market${res.category ? ` (${res.category})` : ""}: ${res.reason ?? "no reason given"}. ${NOT_SENT} Change the wording (draft_market can help) and try again.`,
    );
  }
  const reviewed = [...res.signed.outcomes];
  if (reviewed.length !== given.length) {
    throw new GuidedError(`BASIS review changed the number of outcomes (${given.length} to ${reviewed.length}). ${NOT_SENT} Check the outcomes and try again.`);
  }
  return {
    approval: { signature: res.signature, deadline: res.deadline, signed: res.signed },
    name: res.signed.name,
    symbol: res.signed.symbol,
    outcomes: reviewed,
    outcomeArt: moveArt(art, given, reviewed),
  };
}


/** "1 hour", "2 hours" or "90 s". */
function ahead(s: number): string {
  return s >= 3600 && s % 3600 === 0 ? `${s / 3600} hour${s === 3600 ? "" : "s"}` : `${s} s`;
}

/** SDK option names in a create refusal, as the tools' parameter names. */
function withNames(msg: string): string {
  return msg
    .replace(/\[basis-sdk\]\s*/g, "")
    .replace(/\boptionCloses\b/g, "outcome_close_times")
    .replace(/\beventEnd\b/g, "result_time")
    .replace(/\bopenEnded\b/g, "open_ended")
    .replace(/\bendTime\b/g, "end_time")
    .replace(/\btrancheBP \[10000\]/g, "payout_split_percent [100]")
    .replace(/\btrancheBP\b/g, "payout_split_percent")
    .replace(/\banswers?\b/g, (w) => (w === "answer" ? "outcome" : "outcomes"));
}

/**
 * A refused, busy or unconfirmed create (or its review) in the create tool's words, times as ISO dates. Anything not
 * worded here is returned as it is (each tool words the rest).
 */
export function rewordCreate(e: unknown, kind: MarketType, outcomeCount: number): unknown {
  const tool = kind === "private" ? "private_create_market" : "create_market";
  const what = kind === "private" ? "creator-managed" : "public";
  if (e instanceof TxNotConfirmedError && e.functionName === "approve") return e;
  if (e instanceof TxNotConfirmedError) {
    const find = kind === "private" ? "private_get_roles or get_market_list (type private, creator: your wallet)" : "get_market_list (creator: your wallet)";
    const retry = kind === "private" ? "private_retry_market_metadata" : "retry_market_metadata";
    return new GuidedError(
      `The market was sent but isn't confirmed yet: ${e.txHash}. Don't create it again. When get_transaction shows it confirmed, find the market with ${find} and add its picture and details with ${retry}.`,
      e.txHash,
    );
  }
  if (e instanceof BasisApiError && (e.code === "screening_slow" || e.code === "gate_busy")) {
    const s = e.retryAfter ? Math.ceil(e.retryAfter) : 30;
    return new GuidedError(`BASIS is still reviewing this market. ${NOT_SENT} Call ${tool} again with the same inputs in about ${s} s.`);
  }
  if (!(e instanceof ValidationError)) return e;
  const msg = e.message.replace(/\[basis-sdk\]\s*/g, "");
  const n = outcomeCount;
  let m: RegExpExecArray | null;
  switch (e.rule) {
    case "Approval expired": {
      const t = /expired at (\d+)/.exec(msg);
      return new ValidationError("market", `BASIS's approval of this market ran out${t ? ` at ${iso(Number(t[1]))}` : ""}, before it was sent. ${NOT_SENT} Call ${tool} again.`);
    }
    case "Invalid approval":
      return new ValidationError("market", `BASIS's approval doesn't match this market. ${NOT_SENT} Call ${tool} again.`);
    case "market rejected":
      return new ValidationError("market", `${withNames(msg)} ${NOT_SENT} Change the wording (draft_market can help) and try again.`);
    case "host paused":
      return new ValidationError("paused", `New ${what} markets are paused right now. ${NOT_SENT} Try again later.`);
    case "frozen needs presale":
      return new ValidationError("presale_tokens", FROZEN_TEXT);
    case "endTime": {
      if (/^(Set endTime|Give endTime)/.test(msg)) return new ValidationError("end_time", END_TIME_NEEDED);
      if ((m = /within 1825 days \((\d+)\); got (\d+)/.exec(msg))) {
        return new ValidationError("end_time", `end_time must be within 1825 days (by ${iso(Number(m[1]))}); got ${iso(Number(m[2]))}. ${NOT_SENT}`);
      }
      if ((m = /at least (\d+) s ahead[^(]*\((\d+)\); got (\d+)/.exec(msg))) {
        return new ValidationError("end_time", `end_time must be at least ${ahead(Number(m[1]))} ahead (${iso(Number(m[2]))} or later); got ${iso(Number(m[3]))}. ${NOT_SENT}`);
      }
      return new ValidationError(
        "end_time",
        `end_time must be from about 1 hour to 1825 days ahead (or pass open_ended: true for a question with no date). ${NOT_SENT}`,
      );
    }
    case "eventEnd": {
      if (/needs a dated market/.test(msg)) return new ValidationError("result_time", `result_time needs end_time (an open-ended market takes its result any time already). ${NOT_SENT}`);
      if ((m = /within 1825 days \((\d+)\); got (\d+)/.exec(msg))) {
        return new ValidationError("result_time", `result_time must be within 1825 days (by ${iso(Number(m[1]))}); got ${iso(Number(m[2]))}. ${NOT_SENT}`);
      }
      if (/milliseconds/.test(msg)) return new ValidationError("result_time", `result_time looks like milliseconds: pass unix seconds or an ISO date. ${NOT_SENT}`);
      return new ValidationError("result_time", `${withNames(msg)} ${NOT_SENT}`);
    }
    case "optionCloses": {
      if ((m = /at least (\d+) s ahead[^(]*\((\d+)\); got (\d+)/.exec(msg))) {
        return new ValidationError(
          "outcome_close_times",
          `Each of outcome_close_times must be 0 (with the market) or at least ${ahead(Number(m[1]))} ahead (${iso(Number(m[2]))} or later); got ${iso(Number(m[3]))}. ${NOT_SENT}`,
        );
      }
      if (/do not fit in one transaction/.test(msg)) {
        return new ValidationError(
          "outcome_close_times",
          `This many outcomes with their own close dates don't fit in one transaction with these outcome names: shorten the names (31 bytes or less each at 150 outcomes) or drop outcome_close_times. ${NOT_SENT}`,
        );
      }
      return new ValidationError("outcome_close_times", `${withNames(msg)} ${NOT_SENT}`);
    }
    case "trancheBP":
      return new ValidationError(
        "payout_split_percent",
        `payout_split_percent takes 1 to 10 places (no more than the ${n} outcomes), each at least ${n / 100}% on a market of ${n} outcomes, ` +
          `never rising from one place to the next, summing to 100. ${NOT_SENT}`,
      );
    case "insufficient balance": {
      const f = /creation fee is (\d+) wei of the native coin; the wallet holds (\d+)/.exec(msg);
      if (!f) return e;
      const eth = (wei: string) => `${formatEther(BigInt(wei))} ETH`;
      return new ValidationError("fee", `Not enough ETH for the creation fee: it is ${eth(f[1])}, and the wallet holds ${eth(f[2])}. ${NOT_SENT}`);
    }
    case "convert closed":
      return new ValidationError("seed", `New markets can't be seeded right now. ${NOT_SENT} Try again later.`);
    case "pair not active":
      return new ValidationError("main", `Trading on this main is paused right now, so no market can be created on it. ${NOT_SENT} Try another main (get_mains) or try again later.`);
    case "Trading is not enabled":
      return new ValidationError(
        "main",
        `Trading on this main hasn't opened yet, so no seeded market can be created on it. ${NOT_SENT} Try again once it opens, or use another main (get_mains).`,
      );
    case "ecosystem inactive":
    case "asset mismatch":
      return new ValidationError("main", `${kind === "private" ? "Creator-managed" : "Public"} markets can't be created on this main right now. ${NOT_SENT} Try another main (get_mains) or try again later.`);
    case "Signer unset":
    case "resolver unset":
    case "Not an approved host":
      return new ValidationError("market", `New ${what} markets can't be created right now. ${NOT_SENT} Try again later.`);
    default:
      return e;
  }
}
