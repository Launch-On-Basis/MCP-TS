import { z } from "zod";
import { type Address } from "viem";
import { type BasisClient, type MarketApproval, type MarketType } from "basis-sdk";
export declare const END_TIME_NEEDED = "Set end_time (for an event, its start) or pass open_ended: true for a question with no date. Nothing was sent.";
export declare const FROZEN_TEXT = "frozen: true (a presale phase) needs presale_tokens above 0, more than your seed buys. Nothing was sent.";
export declare function timeParams(kind: MarketType): {
    end_time: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodNumber]>>;
    open_ended: z.ZodOptional<z.ZodBoolean>;
    result_time: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodNumber]>>;
};
export declare function outcomeCloseTimesParam(): z.ZodOptional<z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber]>>>;
export declare function parseDate(v: string | number, field: string): bigint;
export interface CreateTimesIn {
    end_time?: string | number;
    open_ended?: boolean;
    result_time?: string | number;
    outcome_close_times?: (string | number)[];
}
export interface CreateTimes {
    endTime: bigint;
    openEnded: boolean;
    eventEnd: bigint;
    optionCloses: bigint[];
}
export declare function createTimes(a: CreateTimesIn, kind: MarketType, outcomes: number, places: number): CreateTimes;
export interface TimesView {
    endTime: bigint;
    eventEnd: bigint;
    resultAnyTime: boolean;
    closes: readonly bigint[];
}
export declare function ownClose(t: TimesView, i: number): bigint | null;
export declare function timesOut(kind: MarketType, t: TimesView): Record<string, unknown>;
export declare function sentTimes(kind: MarketType, t: CreateTimes, names: readonly string[]): Record<string, unknown>;
export declare function splitToBps(split: number[] | undefined, outcomes: number): number[] | undefined;
export declare function moveArt(art: Record<string, string>, given: readonly string[], reviewed: readonly string[]): Record<string, string>;
export interface ReviewRequest {
    name: string;
    symbol: string;
    description?: string;
    outcomes: readonly string[];
    times: CreateTimes;
    main: Address;
    seed?: bigint;
    privateEvent?: boolean;
}
export interface Reviewed {
    approval: MarketApproval;
    name: string;
    symbol: string;
    outcomes: string[];
    outcomeArt: Record<string, string>;
}
export declare function reviewFirst(client: BasisClient, kind: MarketType, req: ReviewRequest, art: Record<string, string>): Promise<Reviewed>;
export declare function rewordCreate(e: unknown, kind: MarketType, outcomeCount: number): unknown;
