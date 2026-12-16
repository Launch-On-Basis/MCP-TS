"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.marketsTools = void 0;
const zod_1 = require("zod");
const viem_1 = require("viem");
const basis_sdk_1 = require("basis-sdk");
const registry_js_1 = require("../registry.js");
const units_js_1 = require("../units.js");
const present_js_1 = require("../present.js");
const errors_js_1 = require("../errors.js");
const outcomes_js_1 = require("../outcomes.js");
const files_js_1 = require("../files.js");
const limits_js_1 = require("../limits.js");
const predict_js_1 = require("../predict.js");
const create_js_1 = require("../create.js");
function human(raw, decimals = 18) {
    if (raw === null || raw === undefined || raw === "")
        return null;
    try {
        return (0, viem_1.formatUnits)(typeof raw === "bigint" ? raw : BigInt(raw), decimals);
    }
    catch {
        return String(raw);
    }
}
function tokensText(raw) {
    const h = human(raw);
    return h === null ? null : `${h} market tokens`;
}
function pairText(raw, decimals, symbol) {
    if (raw === null || raw === undefined)
        return null;
    if (decimals === null || decimals === undefined)
        return `${String(raw)} (smallest units)`;
    const h = human(raw, decimals);
    return h === null ? null : `${h}${symbol ? ` ${symbol}` : ""}`;
}
function pctE18(v) {
    if (v === null || v === undefined || v === "")
        return null;
    try {
        const b = typeof v === "bigint" ? v : BigInt(v);
        return `${(Number(b / 10n ** 12n) / 1e4).toFixed(2)}%`;
    }
    catch {
        return null;
    }
}
const pctBps = (bps) => `${bps / 100}%`;
function usd(v) {
    if (v === null || v === undefined)
        return null;
    try {
        return `$${Number((0, viem_1.formatUnits)(BigInt(v), 18)).toFixed(2)}`;
    }
    catch {
        return null;
    }
}
function at(sec) {
    if (sec === null || sec === undefined)
        return null;
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0)
        return null;
    return new Date(n * 1000).toISOString();
}
function ends(sec) {
    if (sec === null || sec === undefined)
        return null;
    return Number(sec) === 0 ? "open-ended" : at(sec);
}
function liveTimes(live) {
    return { endTime: live.endTime, eventEnd: live.eventEnd, resultAnyTime: live.resultAnyTime, closes: live.optionCloses };
}
function capText(ceiling, symbol) {
    return ceiling === 0n ? "none: nothing can fill now" : `${human(ceiling)} ${symbol} per share`;
}
const PRICE_CAP_NOTE = "priceCap: the most a listed share of that outcome can be bought at now. While predictions on it are open it is the " +
    "live share price (an order listed at 0 fills at it); once they close it is just under what one share can be paid, " +
    "and orders listed at 0 stop filling.";
function setsText(live) {
    if (live.setsOpen)
        return "open: quote_set, mint_set, return_set and match_offers work now";
    if (live.resolved)
        return "closed (resolved)";
    if (live.endTime === 0n)
        return "not on this market (sets need an end time)";
    if (live.outcomes.length > basis_sdk_1.MAX_SET_OUTCOMES)
        return `not on this market (sets take at most ${basis_sdk_1.MAX_SET_OUTCOMES} outcomes)`;
    if (!live.bookOpen)
        return "stopped while the order book is stopped";
    return "open once predictions close (at the end time)";
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function marketOf(client, value, field = "market") {
    const market = (0, units_js_1.addr)(value, field);
    const ctx = await client.marketReader.marketContext(market);
    return {
        market,
        host: ctx.host,
        kind: ctx.kind,
        main: ctx.main,
        pairAsset: ctx.pairAsset,
        resolved: ctx.data.resolved,
        generalPot: ctx.data.generalPot,
        mod: ctx.kind === "private" ? client.privateMarkets : client.predictionMarkets,
    };
}
const ART_ID = /^(answers|coins|crypto|money|politics|flags|sports|weather|science|tech|entertainment|time|animals|shapes|glyphs)\/[a-z0-9][a-z0-9-]{0,47}$/;
function checkArt(art, labels) {
    const names = new Set(labels.map((l) => l.trim()));
    const seenIds = new Set();
    const seenNames = new Set();
    for (const [label, id] of Object.entries(art)) {
        const name = label.trim();
        if (!names.has(name))
            throw new basis_sdk_1.ValidationError("outcome_art", `outcome_art names "${label}", which isn't one of the outcomes.`);
        if (seenNames.has(name))
            throw new basis_sdk_1.ValidationError("outcome_art", `outcome_art names "${label}" twice.`);
        seenNames.add(name);
        if (!ART_ID.test(id))
            throw new basis_sdk_1.ValidationError("outcome_art", `outcome_art["${label}"] is "${id}", not a picture of BASIS's library (like "answers/yes").`);
        if (seenIds.has(id))
            throw new basis_sdk_1.ValidationError("outcome_art", `Picture ${id} is picked twice: each picture can be used once per market.`);
        seenIds.add(id);
    }
}
const MAX_LINK = 191;
const MAX_RAW_LINK = 2048;
const TG_PATH = /^(?:[A-Za-z0-9_]{4,32}|\+[A-Za-z0-9_-]{6,64}|joinchat\/[A-Za-z0-9_-]{6,64})$/;
const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const LINK_TEXT = {
    website: "website must be an https link, like https://example.com",
    telegram: "telegram must be a Telegram link or handle, like https://t.me/your_channel or @your_channel",
    x: "x must be an X handle or profile link, like @your_handle or https://x.com/your_handle",
};
function siteLink(field, raw) {
    if (field === "website") {
        const s = (/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`).trim();
        if (!s || s.length > MAX_RAW_LINK)
            return null;
        try {
            const url = new URL(s);
            return url.protocol === "https:" && url.hostname.includes(".") ? url.toString() : null;
        }
        catch {
            return null;
        }
    }
    if (field === "telegram") {
        const handle = /^@([A-Za-z0-9_]{4,32})$/.exec(raw);
        let path = handle ? handle[1] : null;
        if (!path) {
            const m = /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/([^?#]+?)\/?(?:[?#].*)?$/i.exec(raw);
            path = m ? m[1] : /^[A-Za-z0-9_]{4,32}$/.test(raw) ? raw : null;
        }
        return path && TG_PATH.test(path) ? `https://t.me/${path}` : null;
    }
    const m = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([^/?#]+)\/?(?:[?#].*)?$/i.exec(raw);
    const handle = m ? m[1] : raw.replace(/^@/, "");
    return X_HANDLE.test(handle) ? `https://x.com/${handle}` : null;
}
function checkLinks(links) {
    for (const field of ["website", "telegram", "x"]) {
        const raw = links[field]?.trim();
        if (!raw)
            continue;
        if (raw.length > MAX_RAW_LINK)
            throw new basis_sdk_1.ValidationError(field, `${field} is ${raw.length} characters; at most ${MAX_RAW_LINK}. Nothing was sent.`);
        const link = siteLink(field, raw);
        if (link === null)
            throw new basis_sdk_1.ValidationError(field, `${LINK_TEXT[field]}; got ${JSON.stringify(links[field])}. Nothing was sent.`);
        if (link.length > MAX_LINK) {
            throw new basis_sdk_1.ValidationError(field, `${field} is too long: ${link.length} characters as BASIS stores it (${link}), at most ${MAX_LINK}. Nothing was sent.`);
        }
    }
}
async function createCosts(client, info, outcomes, seedRaw) {
    const [sizes, fee] = await Promise.all([
        client.marketReader.marketSizes("public", info.main, outcomes),
        client.predictionMarkets.getCreationFee(info.main),
    ]);
    return { seed: seedRaw ?? sizes.minSeed, floor: sizes.minSeed, step: sizes.seedStep, fee };
}
async function precheckCreate(client, info, c) {
    const [paused, resolver] = await Promise.all([client.predictionMarkets.isPaused(), client.predictionMarkets.getResolver()]);
    if (paused) {
        throw new errors_js_1.GuidedError("New public markets are paused right now. Nothing was sent. Try again later.");
    }
    if ((0, basis_sdk_1.isZeroAddress)(resolver)) {
        throw new errors_js_1.GuidedError("New public markets can't be created right now. Nothing was sent. Try again later.");
    }
    if (c.seed < c.floor || (c.seed !== 0n && c.step > 0n && c.seed % c.step !== 0n)) {
        const f = (0, basis_sdk_1.pairAmount)(c.floor, info);
        const st = (0, basis_sdk_1.pairAmount)(c.step, info);
        throw new basis_sdk_1.ValidationError("seed", `seed must be at least ${f.formatted} ${f.symbol} and a multiple of ${st.formatted} ${st.symbol}${c.floor === 0n ? " (or 0)" : ""}; got ${(0, basis_sdk_1.pairAmount)(c.seed, info).formatted}. Nothing was sent.`);
    }
    const me = client.account;
    if (!me)
        return;
    const [held, eth] = await Promise.all([
        c.seed > 0n ? client.publicClient.readContract({ address: info.pairAsset, abi: viem_1.erc20Abi, functionName: "balanceOf", args: [me] }) : Promise.resolve(0n),
        c.fee > 0n ? client.publicClient.getBalance({ address: me }) : Promise.resolve(0n),
    ]);
    if (held < c.seed) {
        throw new errors_js_1.GuidedError(`Not enough ${info.pairSymbol} for the seed: it is ${(0, basis_sdk_1.pairAmount)(c.seed, info).formatted} ${info.pairSymbol}, and the wallet holds ${(0, basis_sdk_1.pairAmount)(held, info).formatted} ${info.pairSymbol}. Nothing was sent.`);
    }
    if (eth < c.fee) {
        throw new errors_js_1.GuidedError(`Not enough ETH for the creation fee: it is ${(0, viem_1.formatEther)(c.fee)} ETH, and the wallet holds ${(0, viem_1.formatEther)(eth)} ETH. Nothing was sent.`);
    }
}
async function unitsOf(client, token) {
    try {
        const t = await client.mains.tokenMeta(token);
        return { decimals: t.decimals, symbol: t.symbol };
    }
    catch {
        return undefined;
    }
}
const FIELD_NAMES = [
    [/\btrancheBP\b/g, "payout_split_percent"],
    [/\bpresaleTokens\b/g, "presale_tokens"],
    [/\bendTime\b/g, "end_time"],
    [/\beventEnd\b/g, "result_time"],
    [/\boptionCloses\b/g, "outcome_close_times"],
    [/\bopenEnded\b/g, "open_ended"],
    [/\baskPrices\b/g, "list_prices"],
    [/\boutcomeArt\b/g, "outcome_art"],
    [/\bpricePerShare\b/g, "price_per_share"],
    [/\bhostedImageUrl\b/g, "hosted_image_url"],
    [/\bimageUrl\b/g, "image_url"],
    [/\bimageFile\b/g, "image_file_path"],
    [/\btwitterx\b/g, "x"],
    [/\bminShares\b/g, "min_shares"],
    [/\(see minBetInput\)/g, "(quote_prediction shows the smallest amount)"],
    [/\bminBetInput\b/g, "quote_prediction"],
    [/\bSWAP\b/g, "BASIS"],
];
function reword(e, pair) {
    if (!(e instanceof basis_sdk_1.ValidationError))
        return e;
    const msg = e.message.replace(/\[basis-sdk\]\s*/g, "");
    const sh = (raw) => (0, viem_1.formatUnits)(BigInt(raw), 18);
    const pa = (raw) => (pair ? `${(0, viem_1.formatUnits)(BigInt(raw), pair.decimals)} ${pair.symbol}` : `${raw} of the smallest unit of the pair asset`);
    const out = (text) => new basis_sdk_1.ValidationError(e.rule, text);
    let m;
    if ((m = /converts to (\d+) market tokens, below the minimum bet of (\d+)/.exec(msg))) {
        return out(`That prediction converts to ${sh(m[1])} market tokens, below this market's smallest prediction of ${sh(m[2])} market tokens. ` +
            "Predict more (quote_prediction shows the smallest amount). Nothing was sent.");
    }
    if (/fee \(\d+ market tokens\) sells for less than one raw unit/.test(msg)) {
        return out("That prediction is too small: its fee would be worth less than the smallest unit of the pair asset. Predict more (quote_prediction shows the smallest amount). Nothing was sent.");
    }
    if (/^\d+ of \S+ converts to nothing/.test(msg)) {
        return out("That amount of the token you pay with converts to nothing here. Try a larger amount. Nothing was sent.");
    }
    if ((m = /With (\d+) slices of (\d+) market tokens/.exec(msg))) {
        return out(`Split into ${m[1]} slices, each slice (${sh(m[2])} market tokens) would sell for nothing. Use fewer slices. Nothing was sent.`);
    }
    if (/^fractionBps \d+ of \d+ rounds to 0/.test(msg)) {
        return out("That percent of what you're owed rounds to nothing. Redeem a larger percent. Nothing was sent.");
    }
    if ((m = /you hold (\d+), (\d+) are already listed, (\d+) requested/.exec(msg))) {
        return out(`Not enough free shares on this outcome: the wallet holds ${sh(m[1])}, ${sh(m[2])} are already listed in orders, and ${sh(m[3])} were asked for. ` +
            "See get_my_shares. Nothing was sent.");
    }
    if ((m = /at most the (\d+) shares left on order (\d+)/.exec(msg))) {
        return out(`shares must be above 0 and at most the ${sh(m[1])} shares left on order ${m[2]}. Nothing was sent.`);
    }
    if ((m = /The fill costs (\d+) \(raw pair asset\), above maxCost (\d+)/.exec(msg))) {
        return out(`The fill now costs ${pa(m[1])}, above the most this call would pay (${pa(m[2])}): the price moved. Check get_order_cost and try again. Nothing was sent.`);
    }
    if ((m = /the (fill|sweep) costs (\d+), you hold (\d+) \(raw\)/.exec(msg))) {
        return out(`Not enough ${pair?.symbol ?? "pair asset"} in the wallet: the ${m[1] === "fill" ? "fill" : "purchase"} costs ${pa(m[2])}, and it holds ${pa(m[3])}. Nothing was sent.`);
    }
    if ((m = /The creation fee is (\d+) wei of the native coin; the wallet holds (\d+)/.exec(msg))) {
        return out(`Not enough ETH for the creation fee: it is ${(0, viem_1.formatEther)(BigInt(m[1]))} ETH, and the wallet holds ${(0, viem_1.formatEther)(BigInt(m[2]))} ETH. Nothing was sent.`);
    }
    if ((m = /the offer locks (\d+) \(the price plus your fee\), you hold (\d+) \(raw\)/.exec(msg))) {
        return out(`Not enough ${pair?.symbol ?? "pair asset"} in the wallet: the offer locks ${pa(m[1])} (the price plus your fee), and it holds ${pa(m[2])}. Nothing was sent.`);
    }
    if (e.rule === "Price needed" && /so a listing can no longer follow the pool price/.test(msg)) {
        return out("Predictions on this outcome have closed, so an order at the live share price (0) would never fill: give price_per_share above 0 " +
            "(get_share_price shows the most a share can be bought at now). Nothing was sent.");
    }
    if (e.rule === "Price needed" && (m = /^Order (\d+) follows the pool price and can't be repriced/.exec(msg))) {
        return out(`Order ${m[1]} is listed at the live share price, so it can't be repriced: cancel it (cancel_order) and list the shares again with a price (list_order). Nothing was sent.`);
    }
    if (e.rule === "orderPrice" && (m = /^Order (\d+) follows the pool price/.exec(msg))) {
        return out(`Order ${m[1]} is listed at the live share price, and predictions on its outcome have closed: it no longer fills. Nothing was sent.`);
    }
    if (e.rule === "Betting closed" && /only listed shares can be bought/.test(msg)) {
        return out("Predictions on this outcome have closed: only listed shares can be bought, and none of these orders fills now. Nothing was sent.");
    }
    if (e.rule === "nothing to reprice") {
        const why = msg
            .replace(/^None of these orders would take a new price \(/, "")
            .replace(/\)\.?$/, "")
            .replace(/\b(\d+): /g, "order $1: ")
            .replace(/one unit of the main/g, "one unit of the market's main");
        return out(`None of these orders would take a new price (${why}). Nothing was sent.`);
    }
    if (e.rule === "market rejected")
        return out(`${msg} Nothing was sent. Change the wording (draft_market can help) and try again.`);
    let text = msg;
    for (const [re, name] of FIELD_NAMES)
        text = text.replace(re, name);
    return text === msg ? e : out(text);
}
async function refusal(client, pairAsset, e) {
    throw e instanceof basis_sdk_1.ValidationError ? reword(e, await unitsOf(client, pairAsset)) : e;
}
async function explainMinimum(client, m, input, bettor, e) {
    if (e instanceof basis_sdk_1.ValidationError && (e.rule === "minBet" || e.rule === "precision")) {
        let min = null;
        try {
            const r = await client.marketReader.minBetInput(m.host, m.market, input, bettor);
            const meta = await client.mains.tokenMeta(input);
            min = `${(0, viem_1.formatUnits)(r.minInput, meta.decimals)} ${meta.symbol}`;
        }
        catch {
            min = null;
        }
        if (min)
            throw new basis_sdk_1.ValidationError("amount", `That amount is below the smallest prediction on this market: about ${min}. Nothing was sent.`);
    }
    throw reword((0, predict_js_1.rewordPredictionRefusal)(e, m.kind));
}
function routeText(route, paid) {
    return route === "direct" ? `paid in ${paid} as it is` : `converted from ${paid} first`;
}
function uploadNote(t) {
    return t
        .replace(/\[basis-sdk\]\s*/g, "")
        .replace(/Finish it with retryMarketMetadata\(market, \.\.\.\); do not create the market again\./g, "Finish it with retry_market_metadata; don't create the market again.")
        .replace(/find it with client\.api\.getWalletMarkets or the host's events, then call retryMarketMetadata\./g, "find it with get_my_predictions or get_market_list (creator: your wallet), then run retry_market_metadata.")
        .replace(/\(no MarketCreated log in (0x[0-9a-fA-F]{64})\)/g, "(the creation record wasn't found in $1)")
        .replace(/retryMarketMetadata(\([^)]*\))?/g, "retry_market_metadata")
        .replace(/client\.api\.getWalletMarkets/g, "get_my_predictions")
        .replace(/\bhostedImageUrl\b/g, "hosted_image_url")
        .replace(/\bimageUrl\b/g, "image_url")
        .replace(/\bimageFile\b/g, "image_file_path");
}
function warningText(w) {
    const t = w
        .replace(/\[basis-sdk\]\s*/g, "")
        .replace(/^\w+ \w+ event not found in the logs of 0x[0-9a-fA-F]{64}(?::[^.]*)?\. The transaction is confirmed: do not resend it\./, "The transaction is confirmed, but some of its figures couldn't be read from it (they show as empty). Don't send it again.")
        .replace(/^Could not read frozen\(\) of the new market (0x[0-9a-fA-F]{40}) after tx 0x[0-9a-fA-F]{64}:.*The transaction is confirmed: do not resend it\.$/s, "The market $1 was created, but whether its presale phase is on couldn't be read. Don't create it again.")
        .replace(/^(?:[A-Za-z0-9]+\.)?buyOrdersAndContract left out orders? ([\d, ]+): the seller can't receive (\S+) right now[\s\S]*$/, (_m, ids, symbol) => `${ids.includes(",") ? "Orders" : "Order"} ${ids.trim()} ${ids.includes(",") ? "were" : "was"} left out: the seller can't receive ${symbol} right now (see skipped).`);
    return uploadNote(t);
}
function marketTxOut(client, r, extra) {
    const out = (0, present_js_1.txOut)(client, r, extra);
    if (Array.isArray(out.warnings))
        out.warnings = out.warnings.map((w) => (typeof w === "string" ? warningText(w) : w));
    return out;
}
function uploadOut(u, imageUrl) {
    if (u.code === "exists") {
        return { problem: "This market's details are already set (they can be set only once).", next: "Nothing more to do: the market keeps its first details." };
    }
    const problem = uploadNote((0, errors_js_1.errorText)(u.cause ?? u.message));
    if (u.stage === "market") {
        return {
            problem: "The market address couldn't be read from the transaction.",
            next: "Find the market with get_my_predictions or get_market_list (creator: your wallet), then run retry_market_metadata with it. Don't create it again.",
        };
    }
    if (u.stage === "image" || !imageUrl) {
        return { stage: "picture", problem, next: "Run retry_market_metadata with image_url or image_file_path (and the same details). Don't create the market again." };
    }
    return {
        stage: "details",
        problem,
        hostedImageUrl: imageUrl,
        next: `The picture is uploaded. Run retry_market_metadata with hosted_image_url "${imageUrl}" and the same details. Don't create the market again.`,
    };
}
function ordinal(n) {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const end = teen ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
    return `${n}${end}`;
}
function placesText(ranking, tieMask, nameOf) {
    const tied = (i) => i > 0 && i < ranking.length && ((tieMask >> BigInt(i)) & 1n) === 1n;
    let place = 1;
    return ranking.map((id, i) => {
        if (!tied(i))
            place = i + 1;
        return `${ordinal(place)}${tied(i) || tied(i + 1) ? " (tied)" : ""}: ${nameOf(id)} (#${id})`;
    });
}
function maskOf(v) {
    if (v === null || v === undefined || v === "")
        return 0n;
    try {
        return typeof v === "bigint" ? v : BigInt(v);
    }
    catch {
        return 0n;
    }
}
function resultOut(f, nameOf) {
    if (!f)
        return null;
    if (f.finalOutcome === basis_sdk_1.OUTCOME_INVALID || (Array.isArray(f.ranking) && f.ranking.length === 0)) {
        return { invalid: true, resolvedAt: at(f.resolvedAt) };
    }
    const ranking = f.ranking ?? (f.finalOutcome !== null ? [f.finalOutcome] : null);
    return {
        ranking: ranking ? placesText(ranking, maskOf(f.tieMask), nameOf) : null,
        ...(f.winners ? { winners: f.winners.map(nameOf) } : {}),
        resolvedAt: at(f.resolvedAt),
    };
}
function readRanking(names, entries, tied, places) {
    const ranking = entries.map((v, i) => (0, outcomes_js_1.resolveOutcome)(names, v, `ranking[${i}]`));
    let tieMask = 0n;
    if (tied?.length) {
        if (ranking.length < 2)
            throw new basis_sdk_1.ValidationError("tied", "tied needs at least two entries in ranking.");
        for (const i of tied) {
            if (!Number.isInteger(i) || i < 1 || i >= ranking.length) {
                throw new basis_sdk_1.ValidationError("tied", `tied takes positions 1 to ${ranking.length - 1} of ranking (0 is the first entry: nothing before it to tie with).`);
            }
            tieMask |= 1n << BigInt(i);
        }
    }
    for (let s = 0; s < ranking.length;) {
        let e = s + 1;
        while (e < ranking.length && ((tieMask >> BigInt(e)) & 1n) === 1n)
            e++;
        const group = ranking.slice(s, e).sort((a, b) => a - b);
        ranking.splice(s, group.length, ...group);
        s = e;
    }
    const paid = `exactly the ${places} paid place${places === 1 ? "" : "s"}`;
    try {
        (0, basis_sdk_1.validateRanking)(ranking, tieMask, names.length, places);
    }
    catch (e) {
        if (!(e instanceof basis_sdk_1.ValidationError))
            throw e;
        switch (e.rule) {
            case "rankingLength":
                throw new basis_sdk_1.ValidationError("ranking", `ranking must list ${paid} of this market, more only when a tie (tied) spans the last paid place; it lists ${ranking.length}. Nothing was quoted.`);
            case "tieBoundary":
                throw new basis_sdk_1.ValidationError("ranking", `ranking lists more than ${paid}: entries past the last paid place are allowed only when they tie with it (tied). Nothing was quoted.`);
            case "duplicate": {
                const d = /Outcome (\d+)/.exec(e.message);
                const id = d ? Number(d[1]) : -1;
                throw new basis_sdk_1.ValidationError("ranking", `ranking lists ${id >= 0 ? `${names[id] ?? "an outcome"} (#${id})` : "an outcome"} twice. Nothing was quoted.`);
            }
            default:
                throw e;
        }
    }
    return { ranking, tieMask };
}
const MAX_ROW_OUTCOMES = 12;
function marketRow(m) {
    const outs = m.outcomes ?? [];
    const nameOf = (id) => outs.find((o) => o.id === id)?.name ?? `outcome ${id}`;
    return {
        market: m.marketToken,
        name: m.name,
        symbol: m.symbol,
        type: m.hostKind,
        private: m.private,
        status: m.status,
        ends: ends(m.endTime),
        ...(m.deadline ? { stageEnds: at(m.deadline) } : {}),
        category: m.category,
        pairAsset: m.pairSymbol,
        outcomes: outs.slice(0, MAX_ROW_OUTCOMES).map((o) => ({ id: o.id, name: o.name, odds: pctE18(o.probabilityE18) })),
        ...(outs.length > MAX_ROW_OUTCOMES ? { moreOutcomes: outs.length - MAX_ROW_OUTCOMES } : {}),
        predictors: m.bettors,
        predictions: m.bets,
        orderFills: m.fills,
        volumeUsd: usd(m.volumeUsdE18),
        volume24hUsd: usd(m.volume24hUsdE18),
        pot: tokensText(m.pot),
        ...(m.resolved ? { resolution: m.resolution, result: resultOut(m.final, nameOf) } : {}),
        lastActivity: m.lastActivityAt,
    };
}
function orderRow(o, names, symbol) {
    return {
        orderId: o.orderId,
        market: o.marketToken,
        type: o.hostKind,
        seller: o.seller,
        outcome: o.outcomeId,
        ...(names ? { outcomeName: names[o.outcomeId] ?? null } : {}),
        sharesLeft: human(o.remaining),
        sharesListed: human(o.totalAmount),
        sharesFilled: human(o.filled),
        pricePerShare: o.marketPriced ? "live share price (fills only while predictions on the outcome are open)" : `${human(o.pricePerShare)}${symbol ? ` ${symbol}` : ""}`,
        status: o.status,
        fillableNow: o.fillable,
        ...(o.unfillableReason ? { whyNotFillable: o.unfillableReason } : {}),
        created: o.createdAt,
    };
}
function fillRow(f, names, pair) {
    const dec = f.pairDecimals ?? pair.decimals;
    return {
        time: f.blockTime,
        orderId: f.orderId,
        outcome: f.outcomeId,
        outcomeName: names[f.outcomeId] ?? null,
        buyer: f.buyer,
        seller: f.seller,
        shares: human(f.shares),
        baseCost: pairText(f.basePair, dec, pair.symbol),
        buyerPaid: pairText(f.buyerPaid, dec, pair.symbol),
        sellerGot: pairText(f.sellerNet, dec, pair.symbol),
        valueUsd: usd(f.valueUsdE18),
        tx: f.txHash,
    };
}
async function symbolsOf(client, assets) {
    const out = new Map();
    for (const a of new Set(assets.filter((x) => !!x).map((x) => x.toLowerCase()))) {
        try {
            out.set(a, (await client.mains.tokenMeta((0, units_js_1.addr)(a))).symbol);
        }
        catch {
        }
    }
    return out;
}
const STATUSES = [
    "active", "awaiting_proposal", "proposed", "proposed_closed", "voting", "veto_window", "disputed", "vetoed",
    "awaiting_finalize", "resolved", "invalidated",
];
const SORTS = { newest: "newest", ending: "ending", volume24h: "volume24h", volume: "volume", predictors: "bettors" };
const EVENT_ACTIONS = [
    "propose", "dispute", "vote", "veto", "resolve", "invalidate", "ranked_resolved", "resolver_resolved", "redeem",
    "no_winner_swept", "dispute_reset", "bonds_distributed", "bonds_lost", "bond_redirected", "early_reset", "vote_reopened",
    "order_created", "order_cancelled", "order_filled", "prediction_unplaced",
];
const ACTION_TO_API = { bonds_lost: "bonds_seized", prediction_unplaced: "bet_unplaced" };
const ACTION_FROM_API = { bonds_seized: "bonds_lost", bet_unplaced: "prediction_unplaced" };
function eventRow(e) {
    return {
        time: e.timestamp,
        action: ACTION_FROM_API[e.action] ?? e.action,
        wallet: e.wallet,
        market: e.marketToken,
        ...(e.outcomeId !== null ? { outcome: e.outcomeId } : {}),
        ...(e.ranking ? { ranking: e.ranking } : {}),
        ...(e.round !== null ? { round: e.round } : {}),
        ...(e.amount !== null ? { amount: typeof e.amountDecimals === "number" ? human(e.amount, e.amountDecimals) : `${e.amount} (smallest units)`, amountToken: e.amountAsset } : {}),
        ...(e.data ? { details: e.data } : {}),
        tx: e.txHash,
    };
}
function tradeRow(t, names) {
    return {
        time: t.timestamp,
        wallet: t.buyer,
        outcome: t.outcomeId,
        outcomeName: names[t.outcomeId] ?? null,
        shares: human(t.shares),
        paid: t.paid === null ? null : typeof t.inputDecimals !== "number" ? `${t.paid} (smallest units)` : human(t.paid, t.inputDecimals),
        paidWith: t.inputToken,
        value: pairText(t.valuePair, t.pairDecimals, t.pairSymbol),
        valueUsd: usd(t.valueUsdE18),
        fee: tokensText(t.fee),
        oddsAfter: pctE18(t.probabilityE18),
        tx: t.txHash,
    };
}
function positionRow(w) {
    const nz = (v) => v !== null && v !== undefined && v !== "0";
    const dec = w.pairDecimals;
    const sym = w.pairSymbol;
    return {
        market: w.marketToken,
        name: w.name,
        symbol: w.symbol,
        type: w.hostKind,
        status: w.status,
        resolved: w.resolved,
        outcomes: w.outcomes
            .filter((o) => nz(o.shares) || nz(o.cost))
            .map((o) => ({
            id: o.id,
            shares: human(o.shares),
            listedInOrders: human(o.sharesInOrders),
            paid: pairText(o.cost, dec, sym),
            costBasis: pairText(o.costBasis, dec, sym),
            paidUsd: usd(o.costUsdE18),
        })),
        ...(w.seed ? { seed: pairText(w.seed.amount, dec, sym) } : {}),
        soldOnBook: pairText(w.soldPair, dec, sym),
        redeemed: pairText(w.redeemed, dec, sym),
        lastActivity: w.lastActivityAt,
    };
}
function redeemRow(r) {
    const d = r.pairPayout.decimals;
    const s = r.pairPayout.symbol;
    const q = r.quote;
    return {
        market: r.market,
        type: r.kind,
        status: r.status,
        owed: tokensText(r.tokenPayout),
        sellsForInOneGo: r.pairPayout,
        ...(q
            ? {
                plan: {
                    recommendedSlices: q.recommendedSlices,
                    slicedSellsFor: pairText(q.slicedOut, d, s),
                    priceImpactOneGo: pctBps(q.impactSingleBps),
                    priceImpactSliced: pctBps(q.impactSlicedBps),
                    fitsInOneTransaction: q.fitsInOneTx,
                    ...(q.fitsInOneTx ? {} : { suggestedPercentNow: q.suggestedFractionBps / 100 }),
                },
            }
            : {}),
    };
}
const DRAFT_BUDGET_MS = 45_000;
const DRAFT_HOLD_MS = 16_000;
const jobTypes = new Map();
function rememberJob(id, type) {
    jobTypes.set(id, type);
    while (jobTypes.size > 50) {
        const oldest = jobTypes.keys().next().value;
        if (oldest === undefined)
            break;
        jobTypes.delete(oldest);
    }
}
function jobOf(v) {
    const j = v && typeof v === "object" ? v.job : undefined;
    if (!j || typeof j !== "object")
        return null;
    const job = j;
    return typeof job.id === "string" && typeof job.status === "string" ? job : null;
}
function createToolFor(type) {
    if (type === "private")
        return "private_create_market";
    if (type === "public")
        return "create_market";
    return "create_market (public market) or private_create_market (private market)";
}
function draftOut(res, marketType) {
    const r = (res && typeof res === "object" ? res : {});
    if (r.ok === false || r.refused === true) {
        return {
            status: "refused",
            category: r.category ?? null,
            reason: r.reason ?? null,
            ...(typeof r.cooldownMs === "number" && r.cooldownMs > 0 ? { tryAgainInSeconds: Math.ceil(r.cooldownMs / 1000) } : {}),
            next: "BASIS's writer won't draft this. Change the topic or wording and try again.",
        };
    }
    const type = r.marketType === "public" || r.marketType === "private" ? r.marketType : marketType;
    const out = { status: "done", ...(type ? { marketType: type } : {}) };
    for (const k of ["draft", "headline"]) {
        const v = r[k];
        if (v && typeof v === "object")
            Object.assign(out, v);
    }
    if (Array.isArray(r.outcomes))
        out.outcomes = r.outcomes;
    if (typeof r.description === "string")
        out.description = r.description;
    if (typeof r.cooldownMs === "number" && r.cooldownMs > 0)
        out.nextDraftInSeconds = Math.ceil(r.cooldownMs / 1000);
    out.next =
        `Check and edit the text, then call ${createToolFor(type)} with name, symbol, outcomes and description (plus ` +
            "end_time, the event's start, or open_ended: true for a question with no date, and an image). BASIS may still " +
            "review and reword the market when it is created.";
    return out;
}
function jobOut(job, marketType) {
    if (job.status === "done")
        return draftOut(job.result, marketType);
    if (job.status === "running") {
        return {
            status: "running",
            job_id: job.id,
            ...(typeof job.elapsedMs === "number" ? { elapsedSeconds: Math.round(job.elapsedMs / 1000) } : {}),
            next: "Still writing. Call get_market_draft with this job_id in a few seconds (or stop it with cancel_market_draft).",
        };
    }
    if (job.status === "cancelled")
        throw new errors_js_1.GuidedError("That draft was cancelled. Start a new one with draft_market.");
    throw new errors_js_1.GuidedError(`The AI writer could not finish this draft (${job.error ?? "no reason given"}). Try again, or draft in two shorter ` +
        'steps: part "headline", then part "answers".');
}
async function draftApi(call) {
    try {
        return await call();
    }
    catch (e) {
        if (!(e instanceof basis_sdk_1.BasisApiError))
            throw e;
        const wait = e.retryAfter ? Math.ceil(e.retryAfter) : undefined;
        switch (e.code) {
            case "drafting_slow":
            case "drafting_unavailable":
                throw new errors_js_1.GuidedError('The AI writer is slow or down right now. Try again in a minute, or draft in two shorter steps: part "headline", then part "answers".');
            case "job_not_found":
                throw new errors_js_1.GuidedError("That draft is gone (it ended more than 10 minutes ago, or the writer restarted). Start a new one with draft_market.");
            case "cooldown":
                throw new errors_js_1.GuidedError(`One draft per wallet every 30 s. Try again in about ${wait ?? 30} s.`);
            case "gate_busy":
                throw new errors_js_1.GuidedError(`The AI writer is busy. Try again in about ${wait ?? 5} s.`);
            case "gate_disabled":
                throw new errors_js_1.GuidedError("AI drafting is switched off on BASIS right now. Write the market yourself and call create_market (or private_create_market).");
            default:
                throw e;
        }
    }
}
async function followJob(client, job, firstWaitMs, marketType) {
    const end = Date.now() + DRAFT_BUDGET_MS;
    let current = job;
    if (current.status === "running" && firstWaitMs > 0)
        await sleep(Math.min(firstWaitMs, 5_000));
    while (current.status === "running" && end - Date.now() >= DRAFT_HOLD_MS) {
        const asked = Date.now();
        const next = jobOf(await draftApi(() => client.api.getDraftJob(current.id)));
        if (!next)
            break;
        current = next;
        if (current.status === "running" && Date.now() - asked < 1_000)
            await sleep(1_500);
    }
    return jobOut(current, marketType);
}
const draftShape = () => zod_1.z
    .enum(["binary", "single", "ranked"])
    .optional()
    .describe("binary: two answers; single: one winner among many; ranked: a podium (several places paid).");
const marketTypeParam = () => zod_1.z.enum(["public", "private"]).optional().describe("public (default) or private market.");
const marketParam = () => zod_1.z.string().describe("Market address (0x...), the market token. Find one with get_market_list or search_markets.");
const optOutcomeParam = (desc) => (0, outcomes_js_1.outcomeParam)(desc).optional();
const orderIdParam = () => registry_js_1.p.id("Order id on that market (from get_order_book, get_orders or list_order).");
const REDEEM_PAGE = 25;
const REDEEM_BATCH = 10;
const REDEEM_SCAN_PAGES = 10;
const MAX_REPRICE = 50;
const MAX_CANCELS = 20;
const PRICE_ONE = 10n ** 18n;
const sharePriceParam = (what) => zod_1.z
    .union([zod_1.z.string(), zod_1.z.number()])
    .describe(`${what} per share, in the market's pair asset (e.g. 0.42 for 0.42 USDG), 0.001 to 1,000,000.`);
function bookPrice(v, field) {
    const raw = (0, units_js_1.to18)(v, field);
    if (raw === 0n)
        throw new basis_sdk_1.ValidationError(field, `${field} must be above 0 (0.001 to 1,000,000 of the pair asset per share). Nothing was sent.`);
    return raw;
}
function marketPct(fraction) {
    return `${Number((Number(fraction) / 1e16).toFixed(6))}%`;
}
function publicOnly(m) {
    if (m.kind === "private") {
        throw new basis_sdk_1.ValidationError("market", "Sets and matching are for public markets only: this is a creator-managed (private) market. Nothing was sent.");
    }
}
function sharesRows(shares, names) {
    if (!shares)
        return null;
    return shares.flatMap((s, i) => (s > 0n ? [{ id: i, name: names[i] ?? null, shares: human(s) }] : []));
}
function setText(rule, message, names, input) {
    const msg = message.replace(/\[basis-sdk\]\s*/g, "");
    const nm = (i) => `${names[Number(i)] ?? "outcome"} (#${i})`;
    const sh = (raw) => (0, viem_1.formatUnits)(BigInt(raw), 18);
    let m;
    switch (rule) {
        case "Sets closed":
            if (/is a private market/.test(msg))
                return "Sets and matching are for public markets only.";
            if (/host is paused/.test(msg))
                return "Sets are paused right now. Try again later.";
            if (/it is resolved/.test(msg))
                return "This market is resolved, so sets are closed.";
            if (/open-ended/.test(msg))
                return "This market has no end time: sets are only on markets with an end time, once predictions close.";
            if ((m = /betting is open until (\d+)/.exec(msg)))
                return `Sets open once predictions close, at ${at(Number(m[1]))}.`;
            if (/book is stopped/.test(msg))
                return "Sets are stopped while the market might be voided (INVALID is proposed or backed by a vote).";
            if ((m = /it has (\d+) outcomes/.exec(msg)))
                return `This market has ${m[1]} outcomes: sets take at most ${basis_sdk_1.MAX_SET_OUTCOMES}.`;
            return "Sets aren't open on this market right now.";
        case "not whitelisted":
            return "This market is in its presale phase and the wallet isn't on its whitelist, so it can't mint sets.";
        case "min bet":
            return (m = /converts to (\d+) market tokens, under the minimum bet of (\d+)/.exec(msg))
                ? `That converts to ${sh(m[1])} market tokens, below this market's smallest prediction of ${sh(m[2])}: mint more.`
                : "That set is below this market's smallest prediction: mint more.";
        case "set too small":
            if ((m = /^Outcome (\d+) has no shares/.exec(msg)))
                return `${nm(m[1])} has no shares, so no set can be returned.`;
            if ((m = /take outcome (\d+)'s last share/.exec(msg)))
                return `A part return would take the last share of ${nm(m[1])}: return a little less, or the whole market.`;
            if ((m = /^Outcome (\d+) would get no shares/.exec(msg)))
                return `${nm(m[1])} would get no shares from this set: mint more.`;
            if (/nothing in its pot/.test(msg))
                return "This market's pot is empty, so no set can be minted.";
            if (/make no set to return/.test(msg)) {
                return "Your unlocked shares make no set to return: you hold none of an outcome, or every share of it is listed. Buy or unlist that outcome first.";
            }
            if (/paid nothing/.test(msg))
                return `This return would be paid nothing: return more${/slices/.test(msg) ? ", or use fewer slices" : ""}.`;
            return "That set is too small.";
        case "Set shares":
            return (m = /takes (\d+) shares of outcome (\d+); (\d+) of yours are unlocked/.exec(msg))
                ? `Returning this set takes ${sh(m[1])} shares of ${nm(m[2])}; ${sh(m[3])} of yours are unlocked. Cancel listings first (cancel_order), or return less.`
                : "Not enough unlocked shares of an outcome for this set: cancel listings first (cancel_order), or return less.";
        case "leaves dust":
            return (m = /leave (\d+) market tokens in the pot, under one unit of the main \((\d+)\)/.exec(msg))
                ? `This return would leave ${sh(m[1])} market tokens in the pot, under one unit of the market's main (${sh(m[2])}): return a little less, or the whole market (max).`
                : "This return would leave too little in the pot: return a little less, or the whole market (max).";
        case "fraction":
            return "percent must be above 0 and at most 100 (the whole market).";
        case "Frozen":
            return "The market token is still in its presale: offers can't be matched into sets until it ends.";
        case "one price per option":
            return `list_prices needs one price per outcome (${names.length}, in their order), 0 to keep that piece.`;
        case "order too small":
            return (m = /The pieces? of outcomes? ([\d, ]+) would be worth/.exec(msg))
                ? `The piece of ${m[1].split(/,\s*/).map(nm).join(", ")} would be worth under one unit of the market's main at the price given, and the whole mint would fail: keep it (price 0), raise the price, or mint more.`
                : null;
        case "minTokens":
            return "That set is too small to send: mint more.";
        case "minOut":
            return "That return is too small to send: return more.";
        case "quote":
            return "That amount converts to nothing on this market now: mint more, or pay with the market's pair asset.";
        case "input":
            return "pay_with must be the market's pair asset, its main, or the market token.";
        case "slices 1-25":
            return "slices must be 1 to 25.";
        case "insufficient balance":
            return (m = /The set needs (\d+) raw units of \S+?;? the wallet holds (\d+)/.exec(msg)) && input
                ? `Not enough ${input.symbol} in the wallet: the set needs ${(0, viem_1.formatUnits)(BigInt(m[1]), input.decimals)} ${input.symbol}, and it holds ${(0, viem_1.formatUnits)(BigInt(m[2]), input.decimals)}.`
                : null;
        default:
            return null;
    }
}
function blockedText(b, names) {
    return b ? (setText(b.reason, b.message, names) ?? b.message.replace(/\[basis-sdk\]\s*/g, "")) : null;
}
function setRefusal(e, names, input) {
    if (e instanceof basis_sdk_1.ValidationError) {
        const t = setText(e.rule, e.message, names, input);
        if (t)
            throw new basis_sdk_1.ValidationError(e.rule, `${t} Nothing was sent.`);
    }
    throw reword(e);
}
const BOOK_BLOCK_RULES = new Set([
    "Sets closed", "not whitelisted", "order too small", "pair unit", "host paused", "market resolved", "Book closed",
    "Unlocked shares", "no buy offers", "bundle", "above ceiling", "set too small", "ask", "no ask", "one ask per option",
    "asks above the bundle",
]);
function bookBlockText(b, names, pair) {
    const msg = b.message.replace(/\[basis-sdk\]\s*/g, "");
    const rule = b.reason ?? b.rule ?? "";
    const nm = (i) => `${names[Number(i)] ?? "outcome"} (#${i})`;
    const sh = (raw) => (0, viem_1.formatUnits)(BigInt(raw), 18);
    const pa = (raw) => `${(0, viem_1.formatUnits)(BigInt(raw), pair.decimals)} ${pair.symbol}`;
    let m;
    switch (rule) {
        case "Sets closed":
            if (/host is paused/.test(msg))
                return "Offers against outcomes are paused right now. Try again later.";
            if (/it is resolved/.test(msg))
                return "This market is resolved.";
            if (/open-ended/.test(msg))
                return "This market has no end time: offers against outcomes are only on markets with an end time, once predictions close.";
            if ((m = /betting is open until (\d+)/.exec(msg)))
                return `Offers against outcomes open once predictions close, at ${at(Number(m[1]))}.`;
            if (/book is stopped/.test(msg))
                return "Stopped while the market might be voided (INVALID is proposed or backed by a vote).";
            if (/podium/.test(msg))
                return "This market pays by place: offers against outcomes need a market with one winner.";
            if ((m = /it has (\d+) outcomes/.exec(msg)))
                return `This market has ${m[1]} outcomes: offers against outcomes take at most ${basis_sdk_1.MAX_SET_OUTCOMES}.`;
            return "Offers against outcomes aren't open on this market right now.";
        case "not whitelisted":
            return "This market is in its presale phase and the wallet isn't on its whitelist.";
        case "Book closed":
            return "Buy offers take no sales while the market might be voided (INVALID is proposed or backed by a vote).";
        case "Unlocked shares":
            return (m = /holds (\d+) unlisted shares of outcome (\d+) \(raw\), below the (\d+) to sell/.exec(msg))
                ? `The wallet holds ${sh(m[1])} unlisted shares of ${nm(m[2])}, fewer than the ${sh(m[3])} to sell. Listed shares are locked: cancel those orders (cancel_order) to sell them here.`
                : "Not enough unlisted shares of this outcome. Listed shares are locked: cancel those orders (cancel_order) to sell them here.";
        case "no buy offers":
            return "No buy offer on this outcome takes a sale now (none at or under the outcome's price cap, or only your own). List the shares with list_order instead.";
        case "bundle":
            if ((m = /has (\d+) units of payout left \(raw\); (\d+) can't fill/.exec(msg)))
                return `The offer has ${sh(m[1])} market tokens of payout left: fill at most that (leave payout out for all of it).`;
            if ((m = /money pays for (\d+) units of payout now \(raw\)/.exec(msg)))
                return `The offer's locked money pays for ${sh(m[1])} market tokens of payout now: fill less.`;
            return "That offer is closed (filled or cancelled), or doesn't exist.";
        case "above ceiling":
            return (m = /pays ([\d.]+) per unit, above the ([\d.]+) a unit fills at now/.exec(msg))
                ? `The offer's price (${m[1]} ${pair.symbol} per market token of payout) is above what a unit fills at now (${m[2]} ${pair.symbol}): it waits until the market token's price rises.`
                : "The offer's price is above what a unit fills at now: it waits until the market token's price rises.";
        case "set too small":
            return "This market is empty: there are no shares to buy.";
        case "one ask per option":
            return (m = /pays on (\d+) outcomes/.exec(msg))
                ? `order_ids needs one sell order for each of the ${m[1]} outcomes the offer pays on, in outcome order.`
                : "order_ids needs one sell order for each outcome the offer pays on, in outcome order.";
        case "ask":
            return (m = /^Sell order (\d+) can't fill outcome (\d+)'s leg \((\d+) shares/.exec(msg))
                ? `Sell order ${m[1]} can't fill ${nm(m[2])}'s part (${sh(m[3])} shares): it must be open, on that outcome, listed with a price, not the offer buyer's own, and hold enough.`
                : "One of the orders can't fill its outcome's part: it must be open, on that outcome, listed with a price, not the offer buyer's own, and hold enough.";
        case "no ask":
            return (m = /on outcome (\d+) holds the (\d+) shares/.exec(msg))
                ? `No sell order with a price on ${nm(m[1])} holds the ${sh(m[2])} shares its part needs (the offer buyer's own don't count). List some with list_order, or fill less.`
                : "An outcome has no sell order that can fill its part: list some with list_order, or fill less.";
        case "asks above the bundle":
            return (m = /cost (\d+) together \(raw\), above the (\d+) offer/.exec(msg))
                ? `The orders cost ${pa(m[1])} together, more than the offer pays (${pa(m[2])}): pick cheaper orders, or wait for some.`
                : "The orders cost more than the offer pays: pick cheaper orders, or wait for some.";
        default:
            return msg;
    }
}
function earnBackOut(paid, collected, left) {
    return {
        mintFeesPaid: paid,
        earnedBack: collected,
        leftToEarnBack: left,
        meaning: "While leftToEarnBack is above 0, the fee buyers pay on your sales on this market goes to you, up to that amount.",
    };
}
function mintCostOut(q) {
    return {
        valueNow: q.spotValue,
        ...(q.costBps !== null ? { costPercent: q.costBps / 100 } : {}),
        shareOfPotAfter: `${q.shareOfPotBps / 100}%`,
    };
}
function mintWarnings(q) {
    const out = [];
    if (q.largeSet)
        out.push("This set is over 5% of the pot: several smaller mints lose far less to price impact than one large one.");
    if (q.highCost && q.costBps !== null)
        out.push(`The fee plus the mint's own price impact cost about ${q.costBps / 100}% of what you pay.`);
    return out;
}
exports.marketsTools = [
    (0, registry_js_1.tool)({
        name: "draft_market",
        toolset: "markets",
        title: "Draft a market (AI)",
        description: "Let BASIS's AI writer draft a prediction market: a whole market from a topic (part all), or one piece: headline " +
            "(question, ticker, rules), answers (the outcomes for a question) or rules (resolution rules for a question). " +
            "Nothing is created: check the text, then pass it to create_market (or private_create_market for a private market). " +
            "Each call uses the wallet's AI drafting allowance (one draft every 30 s). A draft can take a minute or more: if it " +
            "is still being written, read it later with get_market_draft, or stop it with cancel_market_draft.",
        input: {
            part: zod_1.z.enum(["all", "headline", "answers", "rules"]).optional().describe("What to draft. Default all."),
            topic: zod_1.z.string().optional().describe("For all and headline: what the market is about, 1 to 400 characters."),
            question: zod_1.z.string().optional().describe("For answers and rules: the market question, 1 to 200 characters."),
            description: zod_1.z.string().optional().describe("For answers: the rules so far (optional, up to 2000 characters)."),
            outcomes: zod_1.z.array(zod_1.z.string()).max(150).optional().describe("For rules: the answers so far (optional, up to 150)."),
            count: zod_1.z.number().int().min(1).max(150).optional().describe("For all and answers: how many answers to write (1 to 150)."),
            shape: draftShape(),
            market_type: marketTypeParam(),
        },
        write: true,
        sendsTx: false,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const part = args.part ?? "all";
            const marketType = args.market_type ?? "public";
            const need = (v, field) => {
                if (!v || !v.trim())
                    throw new basis_sdk_1.ValidationError(field, `Pass ${field} for part "${part}".`);
                return v.trim();
            };
            let start;
            try {
                start = await draftApi(() => {
                    switch (part) {
                        case "headline":
                            return client.api.draftMarketHeadline({ topic: need(args.topic, "topic"), marketType, shape: args.shape, async: true });
                        case "answers":
                            return client.api.draftMarketAnswers({
                                name: need(args.question, "question"), description: args.description, marketType, count: args.count, shape: args.shape, async: true,
                            });
                        case "rules":
                            return client.api.draftMarketDescription({ name: need(args.question, "question"), outcomes: args.outcomes, marketType, shape: args.shape, async: true });
                        default:
                            return client.api.draftMarket({ topic: need(args.topic, "topic"), marketType, outcomeCount: args.count, shape: args.shape, async: true });
                    }
                });
            }
            catch (e) {
                if (e instanceof basis_sdk_1.BasisApiError && e.code === "job_running") {
                    const id = e.body?.jobId;
                    if (typeof id === "string") {
                        return {
                            status: "running",
                            job_id: id,
                            next: "This wallet already has a draft being written. Read it with get_market_draft (or stop it with cancel_market_draft), then start a new one.",
                        };
                    }
                }
                throw e;
            }
            const job = jobOf(start);
            if (!job)
                return draftOut(start, marketType);
            rememberJob(job.id, marketType);
            const pollAfter = Number(start.pollAfterMs);
            return followJob(client, job, Number.isFinite(pollAfter) && pollAfter > 0 ? pollAfter : 0, marketType);
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_draft",
        toolset: "markets",
        title: "Read a market draft",
        description: "Read a market draft that was still being written (job_id from draft_market): the text when done, else that it is " +
            "still running. Drafts are kept for 10 minutes after they finish. Stop one with cancel_market_draft.",
        input: { job_id: zod_1.z.string().describe("job_id from draft_market.") },
        run: async ({ job_id }, ctx) => {
            const client = await ctx.client();
            const id = job_id.trim();
            const job = jobOf(await draftApi(() => client.api.getDraftJob(id)));
            if (!job)
                throw new errors_js_1.GuidedError("BASIS answered without the draft. Try again in a few seconds.");
            return followJob(client, job, 0, jobTypes.get(id));
        },
    }),
    (0, registry_js_1.tool)({
        name: "cancel_market_draft",
        toolset: "markets",
        title: "Cancel a market draft",
        description: "Stop a market draft that is still being written (job_id from draft_market). It still counts as one draft and " +
            "starts the 30 s wait before the next. A draft that already finished is shown instead.",
        input: { job_id: zod_1.z.string().describe("job_id from draft_market.") },
        write: true,
        sendsTx: false,
        destructive: true,
        run: async ({ job_id }, ctx) => {
            const client = await ctx.client();
            const id = job_id.trim();
            const job = jobOf(await draftApi(() => client.api.cancelDraftJob(id)));
            if (!job)
                throw new errors_js_1.GuidedError("BASIS answered without the draft. Try again in a few seconds.");
            if (job.status === "cancelled") {
                jobTypes.delete(id);
                return { status: "cancelled", job_id: id, next: "Start a new draft with draft_market after the 30 s wait." };
            }
            return jobOut(job, jobTypes.get(id));
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_creation_rules",
        toolset: "markets",
        title: "Market creation rules",
        description: "What creating a public market on a main needs right now: the minimum seed and seed step (pair asset), the creation " +
            "fee (ETH), whether BASIS reviews new markets, the time rules and the text limits. Check it before create_market.",
        input: { main: registry_js_1.p.main() },
        run: async ({ main }, ctx) => {
            const client = await ctx.client();
            const info = await (0, units_js_1.resolveMain)(client, main);
            const pm = client.predictionMarkets;
            const [minSeed, sizes, fee, review, paused] = await Promise.all([
                pm.getMinSeed(info.main),
                client.marketReader.marketSizes("public", info.main, 2),
                pm.getCreationFee(info.main),
                pm.isGatingEnabled(),
                pm.isPaused(),
            ]);
            return {
                main: info.symbol,
                pairAsset: info.pairSymbol,
                minSeed,
                seedStep: (0, basis_sdk_1.pairAmount)(sizes.seedStep, info),
                creationFee: `${(0, viem_1.formatEther)(fee)} ETH`,
                basisReview: review
                    ? "on: BASIS reviews each new market before it is created and may reword its text (create_market asks for the review itself)"
                    : "off: new markets are created as written",
                newMarketsPaused: paused,
                limits: {
                    name: "1 to 200 characters",
                    symbol: "1 to 16 letters or digits",
                    outcomes: "2 to 150, each up to 120 characters",
                    description: "up to 2000 characters",
                    endTime: "required unless open_ended: true; from about 1 hour to 1825 days ahead (for an event, its start)",
                    openEnded: "true only for a question with no date: predictions stay open until the first proposal",
                    resultTime: "optional, with end_time: a date after it (the result waits until then), a date before it or any_time (the result can come in from then, and the first proposal closes predictions)",
                    outcomeCloseTimes: "optional, one per outcome: a date before end_time or 0 (with the market, at least one); one-winner markets with end_time and no result_time only",
                    payoutSplitPercent: "1 to 10 places in percent, fewer places than outcomes, never rising, summing to 100, each at least (outcomes / 100)% (default [100]: one winner)",
                    seed: "at least minSeed and a multiple of seedStep",
                },
            };
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_opening_pool",
        toolset: "markets",
        title: "Opening pool",
        description: "The opening pool a new market of N outcomes starts with on a main: the starting weight per outcome and in total " +
            "(market tokens; a bigger pool moves less on the first predictions), the smallest prediction, and the seed floor.",
        input: {
            outcomes: zod_1.z.number().int().min(2).max(150).describe("Number of outcomes, 2 to 150."),
            main: registry_js_1.p.main(),
            market_type: marketTypeParam(),
        },
        run: async ({ outcomes, main, market_type }, ctx) => {
            const client = await ctx.client();
            const info = await (0, units_js_1.resolveMain)(client, main);
            const s = await client.marketReader.marketSizes(market_type ?? "public", info.main, outcomes);
            return {
                main: info.symbol,
                pairAsset: info.pairSymbol,
                type: s.kind,
                outcomes,
                perOutcome: tokensText(s.perOutcome),
                totalPool: tokensText(s.totalPool),
                minPrediction: tokensText(s.minBet),
                minSeed: (0, basis_sdk_1.pairAmount)(s.minSeed, info),
                seedStep: (0, basis_sdk_1.pairAmount)(s.seedStep, info),
                ...(s.minSeedPrivateEvent !== undefined ? { minSeedInviteOnly: (0, basis_sdk_1.pairAmount)(s.minSeedPrivateEvent, info) } : {}),
            };
        },
    }),
    (0, registry_js_1.tool)({
        name: "create_market",
        toolset: "markets",
        title: "Create a public market",
        description: "Create a public prediction market. For an event, set end_time to its start. Use open_ended only for questions " +
            "with no date. When BASIS review is on (get_market_creation_rules), BASIS reviews the market first and may reword " +
            "it (a refusal says why and nothing is sent); then the market opens with your seed and its picture and details are " +
            "uploaded. You pay the seed in the main's pair asset plus the creation fee in ETH. Draft the wording with " +
            "draft_market; private markets are made with private_create_market. The result is settled with " +
            "get_market_resolution_status, propose_outcome, dispute_outcome, veto_outcome and finalize_market.",
        input: {
            name: zod_1.z.string().describe('The question, e.g. "Will BTC close above $100k on 31 Dec 2026?" (up to 200 characters).'),
            symbol: zod_1.z.string().describe("Ticker of the market token, 1 to 16 letters or digits."),
            outcomes: zod_1.z.array(zod_1.z.string()).min(2).max(150).describe('The possible answers, 2 to 150, each up to 120 characters, e.g. ["Yes", "No"].'),
            ...(0, create_js_1.timeParams)("public"),
            outcome_close_times: (0, create_js_1.outcomeCloseTimesParam)(),
            description: zod_1.z
                .string()
                .optional()
                .describe("Resolution rules: what decides each answer and which source counts (up to 2000 characters). BASIS may review it."),
            image_url: zod_1.z.string().optional().describe("Market picture: an https link (resized to 512x512 when the server can). Give this or image_file_path."),
            image_file_path: registry_js_1.p.imageFile(),
            seed: registry_js_1.p.optAmount("Your opening stake, in the main's pair asset (e.g. USDG). It gives you the same number of shares on every outcome. Default: the minimum (get_market_creation_rules); must be a multiple of the seed step."),
            main: registry_js_1.p.main(),
            payout_split_percent: zod_1.z
                .array(zod_1.z.number())
                .min(1)
                .max(10)
                .optional()
                .describe("How the pot is split by finishing place, in percent: e.g. [70, 30] for 1st and 2nd. Fewer places than outcomes, never rising, summing to 100. Default [100]: one winning outcome."),
            outcome_art: zod_1.z
                .record(zod_1.z.string(), zod_1.z.string())
                .optional()
                .describe('Optional outcome pictures from BASIS\'s library: { "<outcome>": "<category>/<name>" }, e.g. { "Yes": "answers/yes", "No": "answers/no" }. ' +
                "Categories: answers, coins, crypto, money, politics, flags, sports, weather, science, tech, entertainment, time, animals, shapes, glyphs. " +
                "Each picture once; an unknown picture name just shows no picture. If review rewords the outcomes, each picture stays with its outcome. Set once with the market."),
            frozen: registry_js_1.p.bool("Start with a presale phase: only wallets you whitelist (whitelist_market_wallets) can predict until the presale sells out or you open it with unfreeze_market. Needs presale_tokens, more than your seed buys. Default false."),
            presale_tokens: zod_1.z.number().int().min(0).optional().describe("Presale size of the market token in whole tokens (needed with frozen). Default 0."),
            website: zod_1.z.string().optional().describe("Website link (optional)."),
            telegram: zod_1.z.string().optional().describe("Telegram link or handle (optional)."),
            x: zod_1.z.string().optional().describe("X handle or profile link (optional)."),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            if (!args.image_url && !args.image_file_path) {
                throw new basis_sdk_1.ValidationError("image_url", "A market needs a picture: give image_url (an https link) or image_file_path (a local png, jpeg, gif or webp).");
            }
            if (args.image_url && args.image_file_path)
                throw new basis_sdk_1.ValidationError("image_url", "Give image_url or image_file_path, not both.");
            if (args.frozen && !args.presale_tokens)
                throw new basis_sdk_1.ValidationError("presale_tokens", create_js_1.FROZEN_TEXT);
            checkLinks({ website: args.website, telegram: args.telegram, x: args.x });
            const imageUrl = args.image_url ? (0, files_js_1.httpsLink)(args.image_url, "image_url") : undefined;
            const pm = client.predictionMarkets;
            const info = await (0, units_js_1.resolveMain)(client, args.main);
            const imageFile = args.image_file_path
                ? (await (0, files_js_1.readLocalImage)(args.image_file_path, "image_file_path")).bytes
                : imageUrl
                    ? (await (0, files_js_1.imageFromUrl)(client, imageUrl, "image_url")).bytes
                    : undefined;
            const trancheBP = (0, create_js_1.splitToBps)(args.payout_split_percent, args.outcomes.length);
            const times = (0, create_js_1.createTimes)(args, "public", args.outcomes.length, trancheBP?.length ?? 1);
            const seedRaw = args.seed === undefined ? undefined : (0, units_js_1.toPairRaw)(info, args.seed, "seed");
            const art = args.outcome_art && Object.keys(args.outcome_art).length ? args.outcome_art : undefined;
            if (art)
                checkArt(art, args.outcomes);
            const reviewBeforeCreate = art !== undefined && (await pm.isGatingEnabled());
            const capped = ctx.config.maxSpendUsd !== undefined;
            if (reviewBeforeCreate || capped) {
                const costs = await createCosts(client, info, args.outcomes.length, seedRaw);
                if (reviewBeforeCreate)
                    await precheckCreate(client, info, costs);
                if (capped) {
                    await (0, limits_js_1.checkSpendTotal)(client, [
                        { token: info.pairAsset, raw: costs.seed },
                        { token: viem_1.zeroAddress, raw: costs.fee },
                    ]);
                }
            }
            let name = args.name;
            let symbol = args.symbol;
            let outcomes = args.outcomes;
            let outcomeArt = art;
            let approval;
            if (art && reviewBeforeCreate) {
                const rv = await (0, create_js_1.reviewFirst)(client, "public", { name, symbol, description: args.description, outcomes, times, main: info.main, ...(seedRaw !== undefined ? { seed: seedRaw } : {}) }, art);
                ({ approval, name, symbol, outcomes, outcomeArt } = rv);
            }
            let r;
            try {
                r = await pm.createMarketWithMetadata({
                    name,
                    symbol,
                    outcomes,
                    endTime: times.endTime,
                    openEnded: times.openEnded,
                    eventEnd: times.eventEnd,
                    optionCloses: times.optionCloses,
                    trancheBP,
                    main: info.main,
                    frozen: args.frozen,
                    presaleTokens: args.presale_tokens,
                    seed: seedRaw,
                    description: args.description,
                    approval,
                    imageFile,
                    website: args.website,
                    telegram: args.telegram,
                    twitterx: args.x,
                    outcomeArt,
                });
            }
            catch (e) {
                const created = (0, create_js_1.rewordCreate)(e, "public", outcomes.length);
                if (created !== e || e instanceof basis_sdk_1.TxNotConfirmedError)
                    throw created;
                return refusal(client, info.pairAsset, e);
            }
            const { approval: used, uploadError, sharesPerOutcome, sent, ...rest } = r;
            const extra = {
                type: "public",
                basisReview: used ? "approved" : "not required",
                sharesPerOutcome: human(sharesPerOutcome),
                times: (0, create_js_1.sentTimes)("public", times, sent?.outcomes ?? outcomes),
            };
            if (sent) {
                const changed = {};
                if (sent.name !== args.name.trim())
                    changed.name = sent.name;
                if (sent.symbol !== args.symbol.trim())
                    changed.symbol = sent.symbol;
                const outs = sent.outcomes.flatMap((o, i) => (o !== (args.outcomes[i] ?? "").trim() ? [{ id: i, was: args.outcomes[i], now: o }] : []));
                if (outs.length)
                    changed.outcomes = outs;
                if (Object.keys(changed).length) {
                    extra.rewordedByReview = changed;
                    if (art && outs.length) {
                        extra.outcomePictures = approval
                            ? "Each picture was kept with its outcome under the reviewed name."
                            : "Pictures were set for the names you gave; any outcome whose name changed shows no picture.";
                    }
                }
            }
            if (uploadError) {
                extra.uploadProblem = uploadOut(uploadError, r.imageUrl);
                extra.next = "The market exists. Finish its picture and details with retry_market_metadata (see uploadProblem); don't create it again.";
            }
            else {
                extra.next =
                    "Share the market address. Predict with predict. After it closes, follow the result with get_market_resolution_status " +
                        "(propose_outcome, dispute_outcome, veto_outcome, finalize_market).";
            }
            return (0, present_js_1.userContent)(marketTxOut(client, rest, extra));
        },
    }),
    (0, registry_js_1.tool)({
        name: "retry_market_metadata",
        toolset: "markets",
        title: "Finish a market's picture and details",
        description: "Upload a market's picture and details when create_market (or private_create_market) reported an upload problem " +
            "(the market itself exists: never create it again). Creator only, public or private market. Give exactly one " +
            "image source. Details can be set only once per market.",
        input: {
            market: marketParam(),
            image_url: zod_1.z.string().optional().describe("An https link to the picture."),
            image_file_path: registry_js_1.p.imageFile(),
            hosted_image_url: zod_1.z.string().optional().describe("Or the picture link an earlier upload already made (hostedImageUrl in that result), when only the details failed."),
            description: zod_1.z.string().optional().describe("Resolution rules text."),
            outcome_art: zod_1.z.record(zod_1.z.string(), zod_1.z.string()).optional().describe('Outcome pictures, as in create_market: { "Yes": "answers/yes" }, keyed by the market\'s outcome names.'),
            website: zod_1.z.string().optional().describe("Website link."),
            telegram: zod_1.z.string().optional().describe("Telegram link or handle."),
            x: zod_1.z.string().optional().describe("X handle or profile link."),
        },
        write: true,
        sendsTx: false,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const sources = [args.image_url, args.image_file_path, args.hosted_image_url].filter((v) => v !== undefined && v !== "");
            if (sources.length !== 1)
                throw new basis_sdk_1.ValidationError("image_url", "Give exactly one of image_url, image_file_path or hosted_image_url.");
            const m = await marketOf(client, args.market);
            const imageFile = args.image_file_path
                ? (await (0, files_js_1.readLocalImage)(args.image_file_path, "image_file_path")).bytes
                : args.image_url
                    ? (await (0, files_js_1.imageFromUrl)(client, args.image_url, "image_url")).bytes
                    : undefined;
            let r;
            try {
                r = await m.mod.retryMarketMetadata(m.market, {
                    imageFile,
                    hostedImageUrl: args.hosted_image_url,
                    description: args.description,
                    outcomeArt: args.outcome_art,
                    website: args.website,
                    telegram: args.telegram,
                    twitterx: args.x,
                });
            }
            catch (e) {
                throw reword(e);
            }
            if (r.uploadError) {
                return {
                    market: m.market,
                    status: r.uploadError.code === "exists" ? "already set" : "not finished",
                    ...uploadOut(r.uploadError, r.imageUrl),
                };
            }
            return { market: m.market, status: "done", imageUrl: r.imageUrl, metadata: r.metadata };
        },
    }),
    (0, registry_js_1.tool)({
        name: "quote_prediction",
        toolset: "markets",
        title: "Quote a prediction",
        description: "Preview a prediction without sending it: the shares an amount buys on one outcome, the minimum kept after " +
            "slippage, the fee rate, and whether the wallet can predict on this market now. A quote, not a payout: see " +
            "get_potential_payout. Public or private market. Send it with predict.",
        input: {
            market: marketParam(),
            outcome: (0, outcomes_js_1.outcomeParam)(),
            amount: registry_js_1.p.amount("How much to pay, in the market's pair asset (e.g. USDG), or in pay_with's own units when set."),
            pay_with: zod_1.z.string().optional().describe("The token you pay with, instead of the pair asset: the market's main, any BASIS token (0x address), or a main/pair symbol."),
            slippage_percent: registry_js_1.p.slippage(),
            wallet: registry_js_1.p.wallet("Who would predict (fees and invite lists depend on it). Default: this server's wallet."),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            const input = args.pay_with ? await (0, units_js_1.resolveToken)(client, args.pay_with, "pay_with") : m.pairAsset;
            const raw = await (0, units_js_1.toTokenRaw)(client, input, args.amount);
            const bettor = args.wallet ? (0, units_js_1.addr)(args.wallet, "wallet") : client.account;
            const meta = await client.mains.tokenMeta(input);
            const base = { market: m.market, type: m.kind, outcome: { id: outcome, name: names[outcome] }, pay: `${(0, viem_1.formatUnits)(raw, meta.decimals)} ${meta.symbol}` };
            if (bettor) {
                const check = await m.mod.checkBuy(m.market, outcome, { buyer: bettor, input });
                if (!check.canBet) {
                    return (0, present_js_1.userContent)({ ...base, canPredictNow: false, reason: (0, predict_js_1.blockText)(check.reason, m.kind) ?? "Predictions can't be made on this market right now." });
                }
            }
            let q;
            try {
                q = await client.marketReader.quoteBet({ market: m.market, outcome, input, amount: raw, host: m.host, bettor, slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent) });
            }
            catch (e) {
                return explainMinimum(client, m, input, bettor, e);
            }
            return (0, present_js_1.userContent)({
                ...base,
                canPredictNow: bettor ? true : "unknown (no wallet given)",
                shares: human(q.shares),
                minShares: human(q.minShares),
                marketTokensIn: tokensText(q.tokens),
                marketTokensToPot: tokensText(q.netToken),
                feePercent: q.feeBps / 100,
                route: routeText(q.route, meta.symbol),
                note: "A quote at the current state: the shares can change before you send. predict sets its minimum from a fresh quote.",
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "predict",
        toolset: "markets",
        title: "Predict",
        description: "Predict on an outcome: buy its shares with the market's pair asset (e.g. USDG) or another token. Preview it with " +
            "quote_prediction. The minimum shares come from a fresh quote minus slippage. Public or private market. Once " +
            "predictions on an outcome close, its listed shares can still be bought (buy_multiple_orders). Shares are sold on " +
            "the order book (list_order) until the result; then redeem_market pays out what the result gives them, if anything.",
        input: {
            market: marketParam(),
            outcome: (0, outcomes_js_1.outcomeParam)(),
            amount: registry_js_1.p.amount("How much to pay, in the market's pair asset (e.g. USDG), or in pay_with's own units when set."),
            pay_with: zod_1.z
                .string()
                .optional()
                .describe("The token you pay with, instead of the pair asset: the market's main, any BASIS token (0x address), or a main/pair symbol. It is converted on the way in."),
            slippage_percent: registry_js_1.p.slippage(),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            const input = args.pay_with ? await (0, units_js_1.resolveToken)(client, args.pay_with, "pay_with") : m.pairAsset;
            const raw = await (0, units_js_1.toTokenRaw)(client, input, args.amount);
            await (0, limits_js_1.checkSpend)(client, input, raw);
            let r;
            try {
                r = await m.mod.buy(m.market, outcome, raw, { input: args.pay_with ? input : undefined, slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent) });
            }
            catch (e) {
                return explainMinimum(client, m, input, client.account, e);
            }
            const { input: _paidIn, deadline: _sendBy, ...sent } = r;
            return (0, present_js_1.userContent)(marketTxOut(client, sent, {
                market: m.market,
                type: m.kind,
                outcome: { id: outcome, name: names[outcome] },
                paidWith: r.amount.symbol,
                shares: human(r.shares),
                minShares: human(r.minShares),
                next: "See the position with get_my_shares. Sell any time before the result with list_order; after it, use redeem_market.",
            }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "redeem_market",
        toolset: "markets",
        title: "Redeem a resolved market",
        description: "Redeem a resolved market, public or private: sells what the result gives your shares (or your refund if it " +
            "resolved INVALID) into the pair asset. A big amount may be paid in parts: if some is still owed, call it again. " +
            "Check first with get_redeemables.",
        input: {
            market: marketParam(),
            percent: zod_1.z
                .number()
                .optional()
                .describe("Share of what you're owed to redeem now, above 0 up to 100. Default: all of it, or the part that fits in one transaction."),
            slices: zod_1.z.number().int().min(1).max(25).optional().describe("Sell in this many equal steps in one transaction (1 to 25) to soften price impact. Default: the recommended count."),
            slippage_percent: registry_js_1.p.slippage(),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            let fractionBps;
            if (args.percent !== undefined) {
                if (!Number.isFinite(args.percent) || args.percent <= 0 || args.percent > 100) {
                    throw new basis_sdk_1.ValidationError("percent", "percent must be above 0 and at most 100.");
                }
                fractionBps = Math.max(1, Math.round(args.percent * 100));
            }
            let r;
            try {
                r = await m.mod.redeem(m.market, { fractionBps, slices: args.slices, slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent) });
            }
            catch (e) {
                return refusal(client, m.pairAsset, e);
            }
            const extra = { market: m.market, type: m.kind, percentRedeemed: r.fractionBps / 100 };
            if (r.remaining && r.remaining.raw > 0n)
                extra.next = "Part is still owed: call redeem_market again for the rest.";
            return marketTxOut(client, r, extra);
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_redeemables",
        toolset: "markets",
        title: "Redeemable markets",
        description: "What a wallet can redeem now, per resolved market (public or private): the market tokens owed, what they sell for " +
            "in one go, and the suggested split for big amounts. Without markets it checks the wallet's resolved markets on " +
            "BASIS, 25 per page (page), with the total. Redeem with redeem_market; for a market not yet resolved see get_potential_payout.",
        input: {
            wallet: registry_js_1.p.wallet(),
            markets: zod_1.z.array(zod_1.z.string()).min(1).max(REDEEM_PAGE).optional().describe("Market addresses to check, up to 25. Default: the wallet's resolved markets on BASIS."),
            page: registry_js_1.p.page(),
        },
        run: async ({ wallet, markets, page }, ctx) => {
            const client = await ctx.client();
            const who = (0, units_js_1.walletOrSelf)(client, wallet);
            let refs;
            let total = null;
            let scanCut = false;
            const pg = page ?? 1;
            if (markets && markets.length) {
                if (page !== undefined)
                    throw new basis_sdk_1.ValidationError("page", "page goes with the default list (without markets).");
                refs = markets.map((v, i) => ({ market: (0, units_js_1.addr)(v, `markets[${i}]`) }));
            }
            else {
                const all = [];
                for (let n = 1; n <= REDEEM_SCAN_PAGES; n++) {
                    const r = await client.api.getWalletMarkets(who, { page: n, limit: 100 });
                    for (const w of r.data) {
                        if (w.resolved === true || w.status === "resolved" || w.status === "invalidated") {
                            all.push({
                                market: (0, units_js_1.addr)(w.marketToken, "market"),
                                ...(w.hostKind === "public" || w.hostKind === "private" ? { host: w.hostKind } : {}),
                            });
                        }
                    }
                    if (!r.pagination.hasMore)
                        break;
                    if (n === REDEEM_SCAN_PAGES)
                        scanCut = true;
                }
                total = all.length;
                refs = all.slice((pg - 1) * REDEEM_PAGE, pg * REDEEM_PAGE);
                if (!refs.length) {
                    return {
                        wallet: who,
                        redeemable: [],
                        totalResolvedMarkets: total,
                        note: total ? `There are only ${Math.ceil(total / REDEEM_PAGE)} page(s) of resolved markets.` : "No resolved markets with a position for this wallet.",
                    };
                }
            }
            const rows = [];
            for (let i = 0; i < refs.length; i += REDEEM_BATCH) {
                rows.push(...(await client.marketReader.getRedeemables(refs.slice(i, i + REDEEM_BATCH), who)));
            }
            const owed = rows.filter((r) => r.tokenPayout > 0n);
            const skipped = rows.filter((r) => r.skipped).map((r) => ({ market: r.market, why: r.skipped }));
            const pages = total !== null ? Math.ceil(total / REDEEM_PAGE) : null;
            return {
                wallet: who,
                redeemable: owed.map(redeemRow),
                checked: rows.length,
                nothingOwed: rows.length - owed.length - skipped.length,
                ...(skipped.length ? { skipped } : {}),
                ...(total !== null ? { page: pg, pages, totalResolvedMarkets: total } : {}),
                ...(pages !== null && pg < pages ? { next: `Call again with page: ${pg + 1} for the next ${REDEEM_PAGE} markets.` } : {}),
                ...(scanCut ? { note: "Only the wallet's latest 1000 markets on BASIS were looked at: pass markets to check older ones." } : {}),
            };
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_info",
        toolset: "markets",
        title: "Market info (live)",
        description: "Live state of one market from the chain, public or private: when predictions close and when the result can come " +
            "in, outcomes with odds, shares out, stakes, whether predictions on each have closed and its price cap, the pot and " +
            "what it sells for, status, whether the order book and sets are open, payout split, the result with ties, and this " +
            "wallet's shares. Rules text and volume: get_market_detail; proposals and disputes: get_market_resolution_status.",
        input: { market: marketParam() },
        run: async ({ market }, ctx) => {
            const client = await ctx.client();
            const mk = (0, units_js_1.addr)(market, "market");
            const live = await client.marketReader.getMarketLive(mk);
            const mod = live.kind === "private" ? client.privateMarkets : client.predictionMarkets;
            const me = client.account;
            const ranked = live.resolved && live.status !== "invalid";
            const [info, split, mine, tieMask] = await Promise.all([
                client.mains.get(live.main),
                mod.getTrancheBP(mk),
                me ? client.marketReader.getAllUserShares(live.host, mk, me) : Promise.resolve(null),
                ranked ? mod.getFinalTieMask(mk) : Promise.resolve(0n),
            ]);
            const nameOf = (id) => live.outcomes.find((o) => o.outcomeId === id)?.name ?? `outcome ${id}`;
            const times = liveTimes(live);
            const next = live.resolved
                ? "Redeem with redeem_market (check first with get_redeemables)."
                : live.kind === "private"
                    ? "Quote with quote_prediction, then predict. Its voters settle the result with private_vote and private_finalize."
                    : "Quote with quote_prediction, then predict. After it closes, see get_market_resolution_status; the result is " +
                        "settled with propose_outcome, dispute_outcome, veto_outcome and finalize_market.";
            return (0, present_js_1.userContent)({
                market: mk,
                name: live.marketName,
                type: live.kind,
                main: info.symbol,
                pairAsset: info.pairSymbol,
                creator: live.creator,
                created: at(live.creationTime),
                ...(0, create_js_1.timesOut)(live.kind, times),
                status: live.status,
                ...(live.resolved ? { result: live.status === "invalid" ? "INVALID (refunds)" : placesText(live.finalRanking, tieMask, nameOf) } : {}),
                paused: live.paused,
                presalePhase: live.frozen,
                ...(live.kind === "private" ? { inviteOnly: live.isPrivate } : {}),
                orderBook: live.bookOpen
                    ? "open: listed shares and buy offers fill"
                    : live.resolved
                        ? "closed (resolved)"
                        : "stopped: nothing fills while the host is paused or the market might be voided (INVALID proposed or backed by a vote)",
                ...(live.kind === "public" ? { sets: setsText(live) } : {}),
                payoutSplit: split.map(pctBps),
                outcomes: live.outcomes.map((o) => {
                    const own = (0, create_js_1.ownClose)(times, o.outcomeId);
                    return {
                        id: o.outcomeId,
                        name: o.name,
                        odds: pctE18(o.oddsE18),
                        sharesOut: human(o.circulatingShares),
                        staked: tokensText(o.totalCost),
                        ...(own !== null ? { closes: at(own) } : {}),
                        ...(live.resolved ? { inResult: o.hasWon } : { predictionsClosed: o.closed, priceCap: capText(o.ceiling, info.pairSymbol) }),
                    };
                }),
                ...(live.resolved ? {} : { priceCapNote: PRICE_CAP_NOTE }),
                pot: tokensText(live.pot),
                potSellsFor: live.potValue,
                generalPot: tokensText(live.generalPot),
                oneMarketTokenSellsFor: live.tokenSellValue,
                minPrediction: tokensText(live.sizes.minBet),
                ...(mine ? { yourShares: mine.flatMap((s, i) => (s > 0n ? [{ id: i, name: nameOf(i), shares: human(s) }] : [])) } : {}),
                next,
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_my_shares",
        toolset: "markets",
        title: "Shares in a market",
        description: "A wallet's shares on each outcome of one market (public or private), with how many are listed in orders and how " +
            "many are free to list. Shares are sold on the order book: list them with list_order. Positions across every " +
            "market are in get_my_predictions.",
        input: {
            market: marketParam(),
            outcome: optOutcomeParam('One outcome only: its name, or its id as "#0". Default: every outcome with shares.'),
            wallet: registry_js_1.p.wallet(),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const who = (0, units_js_1.walletOrSelf)(client, args.wallet);
            const [names, shares] = await Promise.all([m.mod.getOptionNames(m.market), client.marketReader.getAllUserShares(m.host, m.market, who)]);
            const ids = args.outcome !== undefined
                ? [(0, outcomes_js_1.resolveOutcome)(names, args.outcome)]
                : shares.flatMap((s, i) => (s > 0n ? [i] : []));
            const locked = await Promise.all(ids.map((i) => ((shares[i] ?? 0n) > 0n ? client.orderBook.getLockedShares(m.market, i, who, { host: m.kind }) : Promise.resolve(0n))));
            const rows = ids.map((i, k) => {
                const held = shares[i] ?? 0n;
                const lk = locked[k];
                return { id: i, name: names[i], shares: human(held), listedInOrders: human(lk), freeToList: human(held > lk ? held - lk : 0n) };
            });
            return (0, present_js_1.userContent)({
                market: m.market,
                wallet: who,
                type: m.kind,
                resolved: m.resolved,
                outcomes: rows,
                ...(rows.length === 0 ? { note: "No shares on this market." } : {}),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_potential_payout",
        toolset: "markets",
        title: "Potential payout",
        description: "What a wallet's shares would get if the market resolved now with a given result: per outcome it holds (one-winner " +
            "markets), or for a finishing order you pass (ranking: exactly the paid places, tied for shared places), plus the " +
            "refund if it resolved INVALID. Estimates at today's prices, not a promise. On a resolved market it shows what is " +
            "owed (redeem with redeem_market).",
        input: {
            market: marketParam(),
            outcome: optOutcomeParam('If this outcome wins: its name, or its id as "#0". Default: each outcome the wallet holds.'),
            ranking: zod_1.z
                .array((0, outcomes_js_1.outcomeParam)())
                .min(1)
                .max(150)
                .optional()
                .describe('A finishing order, first place first: each outcome a name or its id as "#0". List exactly the paid places ' +
                "(payoutSplit in get_market_info), more only when a tie spans the last paid place."),
            tied: zod_1.z
                .array(zod_1.z.number().int())
                .max(149)
                .optional()
                .describe("With ranking only: positions in it (0 = first entry) that share a place with the entry before them, e.g. [1] puts the first two level."),
            wallet: registry_js_1.p.wallet(),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            if (args.tied?.length && !args.ranking)
                throw new basis_sdk_1.ValidationError("tied", "tied goes with ranking only.");
            if (args.outcome !== undefined && args.ranking)
                throw new basis_sdk_1.ValidationError("outcome", "Give outcome or ranking, not both.");
            const m = await marketOf(client, args.market);
            const who = (0, units_js_1.walletOrSelf)(client, args.wallet);
            const names = await m.mod.getOptionNames(m.market);
            if (m.resolved) {
                const q = await client.marketReader.quoteRedeemValue(m.host, m.market, who);
                return {
                    market: m.market,
                    wallet: who,
                    status: "resolved",
                    owed: tokensText(q.tokenPayout),
                    sellsForNow: q.pairPayout,
                    next: q.tokenPayout > 0n ? "Redeem it with redeem_market." : "Nothing to redeem on this market for this wallet.",
                };
            }
            const split = await m.mod.getTrancheBP(m.market);
            const nameOf = (id) => names[id] ?? `outcome ${id}`;
            const scenarios = [];
            if (args.ranking) {
                const { ranking, tieMask } = readRanking(names, args.ranking, args.tied, split.length);
                const q = await client.marketReader.quoteScenario(m.host, m.market, ranking, tieMask, who);
                scenarios.push({ ifResult: placesText(ranking, tieMask, nameOf), marketTokens: tokensText(q.tokenPayout), sellsForNow: q.pairPayout });
            }
            else {
                if (split.length > 1) {
                    throw new basis_sdk_1.ValidationError("ranking", `This market pays ${split.length} places (${split.map(pctBps).join(", ")}). Pass ranking: exactly ${split.length} outcomes in finishing order (with tied for shared places).`);
                }
                let ids;
                if (args.outcome !== undefined) {
                    ids = [(0, outcomes_js_1.resolveOutcome)(names, args.outcome)];
                }
                else {
                    const shares = await client.marketReader.getAllUserShares(m.host, m.market, who);
                    ids = shares.flatMap((s, i) => (s > 0n ? [i] : []));
                }
                const quotes = await Promise.all(ids.map((i) => client.marketReader.quoteScenario(m.host, m.market, [i], 0n, who)));
                ids.forEach((i, k) => scenarios.push({ ifWins: `${nameOf(i)} (#${i})`, marketTokens: tokensText(quotes[k].tokenPayout), sellsForNow: quotes[k].pairPayout }));
            }
            const invalid = await client.marketReader.quoteInvalidRefund(m.host, m.market, who);
            return (0, present_js_1.userContent)({
                market: m.market,
                wallet: who,
                payoutSplit: split.map(pctBps),
                scenarios,
                ifInvalid: { marketTokens: tokensText(invalid.tokenPayout), sellsForNow: invalid.pairPayout },
                ...(scenarios.length === 0 ? { note: "This wallet holds no shares here: pass outcome to see what an outcome would pay its current shares." } : {}),
                caveat: "If the market resolved now, at today's prices. These move with later predictions and with the market token's price; not a promise.",
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_general_pot",
        toolset: "markets",
        title: "General pot",
        description: "A market's general pot: the market tokens held outside the outcome pools (part of what is shared out at " +
            "resolution), and what they sell for now in the pair asset. The whole pot is in get_market_info.",
        input: { market: marketParam() },
        run: async ({ market }, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, market);
            const value = m.generalPot > 0n
                ? await client.marketReader.valueInPairAsset(m.host, m.market, m.generalPot)
                : (0, basis_sdk_1.pairAmount)(0n, await client.mains.get(m.main));
            return { market: m.market, type: m.kind, generalPot: tokensText(m.generalPot), sellsForNow: value };
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_list",
        toolset: "markets",
        title: "List markets",
        description: "List prediction markets on BASIS, filtered by stage (status), main, public/private, creator, category or end " +
            "date, sorted by newest, ending soon, volume or predictors. Paged. To find markets by words, use search_markets.",
        input: {
            status: zod_1.z.enum(STATUSES).optional().describe("Stage: active, awaiting_proposal, proposed, voting, resolved, invalidated, ..."),
            type: zod_1.z.enum(["public", "private"]).optional().describe("public or private markets only."),
            main: registry_js_1.p.main("Only markets on this main (key, address or symbol)."),
            creator: zod_1.z.string().optional().describe("Only markets made by this wallet (0x...)."),
            category: zod_1.z.string().optional().describe("Only this category."),
            resolved: registry_js_1.p.bool("true: only resolved or invalidated; false: only the rest."),
            ends_before: zod_1.z.union([zod_1.z.string(), zod_1.z.number()]).optional().describe("Ends before this time (ISO date or unix seconds)."),
            ends_after: zod_1.z.union([zod_1.z.string(), zod_1.z.number()]).optional().describe("Ends after this time (ISO date or unix seconds)."),
            sort: zod_1.z.enum(["newest", "ending", "volume24h", "volume", "predictors"]).optional().describe("Default newest."),
            page: registry_js_1.p.page(),
            limit: registry_js_1.p.limit(100, 20),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const r = await client.api.getMarkets({
                status: args.status,
                host: args.type,
                main: args.main ? (await (0, units_js_1.resolveMain)(client, args.main)).main : undefined,
                creator: args.creator ? (0, units_js_1.addr)(args.creator, "creator") : undefined,
                category: args.category,
                resolved: args.resolved,
                endsBefore: args.ends_before,
                endsAfter: args.ends_after,
                sort: args.sort ? SORTS[args.sort] : undefined,
                page: args.page,
                limit: args.limit,
            });
            return (0, present_js_1.userContent)({ markets: r.data.map(marketRow), pagination: r.pagination });
        },
    }),
    (0, registry_js_1.tool)({
        name: "search_markets",
        toolset: "markets",
        title: "Search markets",
        description: "Find prediction markets by words in their question or ticker, or by address. Paged. To filter and sort, use get_market_list.",
        input: {
            query: zod_1.z.string().describe("Words from the question or ticker, or an address."),
            status: zod_1.z.enum(STATUSES).optional().describe("Only markets at this stage."),
            page: registry_js_1.p.page(),
            limit: registry_js_1.p.limit(100, 20),
        },
        run: async ({ query, status, page, limit }, ctx) => {
            const client = await ctx.client();
            if (!query.trim())
                throw new basis_sdk_1.ValidationError("query", "query must not be empty.");
            const r = await client.api.getTokens({ search: query.trim(), isPrediction: true, predictionStatus: status, page, limit });
            const rows = r.data
                .filter((t) => t.kind === null || t.kind === "market" || t.kind === "marketPrivate")
                .map((t) => ({
                market: t.address,
                name: t.name,
                symbol: t.symbol,
                type: t.kind === "marketPrivate" ? "private" : t.kind === "market" ? "public" : null,
                status: t.predictionStatus,
                pairAsset: t.pairSymbol,
                image: t.image,
                created: t.createdAt,
                lastActivity: t.lastActivityAt,
                trades24h: t.trades24h,
                volume24hUsd: usd(t.volume24hUsdE18),
            }));
            return (0, present_js_1.userContent)({ markets: rows, pagination: r.pagination });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_detail",
        toolset: "markets",
        title: "Market detail",
        description: "One market as BASIS lists it: the rules text, picture, category, lifecycle stage (active, awaiting proposal, " +
            "voting, resolved...), when predictions close and the result can come in, the result with ties, outcomes with odds " +
            "as of the last indexed prediction, payout split, seed, volume and counts. The live chain state (each outcome's " +
            "price cap, whether predictions on it have closed) is in get_market_info.",
        input: { market: marketParam() },
        run: async ({ market }, ctx) => {
            const client = await ctx.client();
            const mk = (0, units_js_1.addr)(market, "market");
            const d = await client.api.getMarket(mk);
            const nameOf = (id) => d.options.find((o) => o.id === id)?.name ?? d.outcomes.find((o) => o.id === id)?.name ?? `outcome ${id}`;
            const [t, bookOpen] = await Promise.all([
                client.marketReader.getTimes(mk, d.hostKind).catch(() => null),
                d.resolved ? Promise.resolve(false) : client.orderBook.isBookOpen(mk, { host: d.hostKind }).catch(() => null),
            ]);
            const times = t ? { endTime: t.endTime, eventEnd: t.eventEnd, resultAnyTime: t.resultAnyTime, closes: t.optionCloses } : null;
            return (0, present_js_1.userContent)({
                market: d.marketToken,
                name: d.name,
                symbol: d.symbol,
                type: d.hostKind,
                private: d.private,
                category: d.category,
                image: d.image,
                rules: d.description,
                creator: d.creator,
                pairAsset: d.pairSymbol,
                created: at(d.creationTime),
                ...(times ? (0, create_js_1.timesOut)(d.hostKind, times) : { ends: ends(d.endTime) }),
                status: d.status,
                ...(d.deadline ? { stageEnds: at(d.deadline) } : {}),
                resolved: d.resolved,
                ...(d.resolved ? { resolution: d.resolution, result: resultOut(d.final, nameOf) } : {}),
                ...(!d.resolved && bookOpen !== null ? { orderBook: bookOpen ? "open" : "stopped (paused, or the market might be voided)" } : {}),
                payoutSplit: d.trancheBP ? d.trancheBP.map(pctBps) : null,
                outcomes: d.outcomes.map((o) => {
                    const own = times ? (0, create_js_1.ownClose)(times, o.id) : null;
                    return {
                        id: o.id,
                        name: o.name,
                        odds: pctE18(o.probabilityE18),
                        sharesOut: human(o.circulatingShares),
                        staked: tokensText(o.totalCost),
                        ...(own !== null ? { closes: at(own) } : {}),
                        ...(d.resolved ? { inResult: o.hasWon } : {}),
                    };
                }),
                pot: tokensText(d.pot),
                generalPot: tokensText(d.generalPot),
                seed: {
                    amount: pairText(d.seed.amount, d.pairDecimals, d.pairSymbol),
                    marketTokens: tokensText(d.seed.token),
                    sharesPerOutcome: human(d.seed.sharesPerOutcome),
                    usd: usd(d.seedUsdE18),
                },
                volumeUsd: usd(d.volumeUsdE18),
                volume24hUsd: usd(d.volume24hUsdE18),
                predictors: d.bettors,
                predictions: d.bets,
                orderFills: d.fills,
                ...(d.invitedCount !== null && d.invitedCount !== undefined ? { invitedCount: d.invitedCount } : {}),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_trades",
        toolset: "markets",
        title: "Market predictions",
        description: "A market's predictions, newest first: wallet, outcome, shares, value, fee and the odds after each one. " +
            "Cursor-paged. Order book fills are in get_order_fills; every kind of market activity is in get_market_events.",
        input: {
            market: marketParam(),
            outcome: optOutcomeParam('Only this outcome: its name, or its id as "#0".'),
            limit: registry_js_1.p.limit(100, 20),
            cursor: registry_js_1.p.cursor(),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcomeId = args.outcome !== undefined ? (0, outcomes_js_1.resolveOutcome)(names, args.outcome) : undefined;
            const r = await client.api.getMarketTrades(m.market, { outcomeId, limit: args.limit, cursor: args.cursor });
            return (0, present_js_1.userContent)({ market: m.market, trades: r.data.map((t) => tradeRow(t, names)), pagination: r.pagination });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_odds_history",
        toolset: "markets",
        title: "Odds history",
        description: "How a market's odds moved over time, per outcome, in time buckets. Returns the latest points. The odds now are in get_market_info.",
        input: {
            market: marketParam(),
            interval: zod_1.z.enum(["raw", "5m", "15m", "1h", "4h", "1d"]).optional().describe("Bucket size; raw = every prediction. Default 1h."),
            from: zod_1.z.union([zod_1.z.string(), zod_1.z.number()]).optional().describe("Start (ISO date or unix seconds)."),
            to: zod_1.z.union([zod_1.z.string(), zod_1.z.number()]).optional().describe("End (ISO date or unix seconds)."),
            points: zod_1.z.number().int().min(1).max(1000).optional().describe("How many of the latest points to return (default 100)."),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const [names, r] = await Promise.all([
                m.mod.getOptionNames(m.market),
                client.api.getMarketOdds(m.market, { interval: args.interval, from: args.from, to: args.to }),
            ]);
            const label = (id) => `${id}: ${names[id] ?? "?"}`;
            const series = r.series.slice(-(args.points ?? 100)).map((s) => ({
                time: at(s.time),
                odds: Object.fromEntries(s.probabilities.map((x) => [label(x.outcomeId), pctE18(x.probabilityE18)])),
            }));
            return (0, present_js_1.userContent)({
                market: m.market,
                interval: r.interval,
                ...(r.initial ? { opening: Object.fromEntries(r.initial.map((x) => [label(x.outcomeId), pctE18(x.probabilityE18)])) } : {}),
                points: series,
                ...(r.truncated || r.series.length > series.length ? { note: "Only the latest points are shown: narrow from/to or use a bigger interval." } : {}),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_events",
        toolset: "markets",
        title: "Market activity",
        description: "Market activity, newest first: proposals, disputes, votes, results, redemptions and order book events. For one " +
            "market, one wallet, every market (all_markets), or with none of them this wallet. Cursor-paged. Predictions alone " +
            "are in get_market_trades, fills alone in get_order_fills.",
        input: {
            market: zod_1.z.string().optional().describe("Only this market (0x...)."),
            wallet: zod_1.z.string().optional().describe("Only this wallet's actions (0x...)."),
            all_markets: registry_js_1.p.bool("Every market's events (not with market or wallet)."),
            action: zod_1.z.enum(EVENT_ACTIONS).optional().describe("Only this kind of event."),
            limit: registry_js_1.p.limit(100, 20),
            cursor: registry_js_1.p.cursor(),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const params = { limit: args.limit, cursor: args.cursor };
            if (args.action)
                params.action = ACTION_TO_API[args.action] ?? args.action;
            if (args.all_markets) {
                if (args.market || args.wallet)
                    throw new basis_sdk_1.ValidationError("all_markets", "all_markets can't be combined with market or wallet.");
                params.scope = "all";
            }
            if (args.market)
                params.marketToken = (0, units_js_1.addr)(args.market, "market");
            if (args.wallet)
                params.wallet = (0, units_js_1.addr)(args.wallet, "wallet");
            const r = await client.api.getMarketEvents(params);
            return (0, present_js_1.userContent)({ mode: r.mode, events: r.data.map(eventRow), pagination: r.pagination });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_market_holders",
        toolset: "markets",
        title: "Market holders",
        description: "Who holds shares in a market, largest first, with what they paid and the totals per outcome. Paged.",
        input: {
            market: marketParam(),
            outcome: optOutcomeParam('Only this outcome: its name, or its id as "#0".'),
            page: registry_js_1.p.page(),
            limit: registry_js_1.p.limit(100, 20),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcomeId = args.outcome !== undefined ? (0, outcomes_js_1.resolveOutcome)(names, args.outcome) : undefined;
            const h = await client.api.getMarketHolders(m.market, { outcomeId, page: args.page, limit: args.limit });
            return (0, present_js_1.userContent)({
                market: m.market,
                perOutcome: h.outcomes.map((o) => ({ id: o.outcomeId, name: names[o.outcomeId] ?? null, holders: o.holders, totalShares: human(o.totalShares) })),
                holders: h.data.map((d) => ({
                    wallet: d.wallet,
                    outcome: d.outcomeId,
                    outcomeName: names[d.outcomeId] ?? null,
                    shares: human(d.shares),
                    paid: pairText(d.costPair, h.pairDecimals, h.pairSymbol),
                    paidUsd: usd(d.costUsdE18),
                })),
                pagination: h.pagination,
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_my_predictions",
        toolset: "markets",
        title: "Prediction positions",
        description: "A wallet's positions across prediction markets: shares per outcome, what was paid, book sales and redemptions. " +
            "Latest activity first, paged. One market in detail (free to list, outcome names): get_my_shares.",
        input: {
            wallet: registry_js_1.p.wallet(),
            status: zod_1.z.enum(STATUSES).optional().describe("Only markets at this stage."),
            page: registry_js_1.p.page(),
            limit: registry_js_1.p.limit(100, 20),
        },
        run: async ({ wallet, status, page, limit }, ctx) => {
            const client = await ctx.client();
            const who = (0, units_js_1.walletOrSelf)(client, wallet);
            const r = await client.api.getWalletMarkets(who, { status, page, limit });
            return (0, present_js_1.userContent)({ wallet: who, positions: r.data.map(positionRow), pagination: r.pagination });
        },
    }),
    (0, registry_js_1.tool)({
        name: "list_order",
        toolset: "markets",
        title: "Sell shares (list an order)",
        description: "Sell shares: list them on the market's order book at a price per share in the pair asset. The buyer pays the fee: " +
            "you get the whole price. 0 sells at the live share price when filled, only while predictions on the outcome are " +
            "open: once they close a price is needed, and an order at 0 stops filling. The shares stay yours but locked until " +
            "filled or cancelled (cancel_order); change the price with reprice_orders. Public or private market. Price it with " +
            "get_share_price.",
        input: {
            market: marketParam(),
            outcome: (0, outcomes_js_1.outcomeParam)(),
            shares: registry_js_1.p.amount("Shares to sell."),
            price_per_share: zod_1.z
                .union([zod_1.z.string(), zod_1.z.number()])
                .describe("Price per share in the market's pair asset (e.g. 0.42 USDG), 0.001 to 1,000,000; or 0 for the live share price at fill time " +
                "(only while predictions on the outcome are open). The order must be worth at least one unit of the market's main. See get_share_price."),
        },
        write: true,
        destructive: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const [names, meta] = await Promise.all([m.mod.getOptionNames(m.market), client.mains.tokenMeta(m.pairAsset)]);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            let r;
            try {
                r = await client.orderBook.listOrder(m.market, outcome, (0, units_js_1.to18)(args.shares, "shares"), String(args.price_per_share), { host: m.kind });
            }
            catch (e) {
                throw reword(e, { decimals: meta.decimals, symbol: meta.symbol });
            }
            return (0, present_js_1.userContent)(marketTxOut(client, r, {
                market: m.market,
                outcome: { id: outcome, name: names[outcome] },
                amount: `${human(r.amount)} shares`,
                pricePerShare: r.pricePerShare === 0n ? "live share price at fill time" : `${human(r.pricePerShare)} ${meta.symbol}`,
                next: "Change its price with reprice_orders, or cancel it any time with cancel_order (the orderId above).",
            }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "cancel_order",
        toolset: "markets",
        title: "Cancel an order",
        description: "Cancel one of your open orders on a market (also after the result). The unfilled shares are unlocked. Your orders: get_my_orders.",
        input: { market: marketParam(), order_id: orderIdParam() },
        write: true,
        destructive: true,
        run: async ({ market, order_id }, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, market);
            return marketTxOut(client, await client.orderBook.cancelOrder(m.market, (0, units_js_1.uint)(order_id, "order_id"), { host: m.kind }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "buy_order",
        toolset: "markets",
        title: "Buy from one order",
        description: "Buy shares from one order on the book, paying in the market's pair asset: the price plus your fee (the buyer pays " +
            "the fee; the seller gets the whole price). The most you pay is set from a fresh quote plus slippage. An order fills " +
            "only at or below its outcome's price cap (get_share_price); one listed at the live price stops filling once " +
            "predictions on its outcome close. Check with get_order_cost; several orders with one budget: buy_multiple_orders.",
        input: {
            market: marketParam(),
            order_id: orderIdParam(),
            shares: registry_js_1.p.amount("Shares to buy from this order."),
            slippage_percent: registry_js_1.p.slippage(),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const id = (0, units_js_1.uint)(args.order_id, "order_id");
            const fill = (0, units_js_1.to18)(args.shares, "shares");
            const slippageBps = (0, units_js_1.slippageToBps)(args.slippage_percent);
            let r;
            try {
                let maxCost;
                if (ctx.config.maxSpendUsd !== undefined) {
                    const c = await client.orderBook.getBuyOrderCost(m.market, id, fill, client.account, { host: m.kind });
                    if (c.totalCostToBuyer.raw > 0n) {
                        maxCost = (0, basis_sdk_1.maxWithSlippage)(c.totalCostToBuyer.raw, slippageBps ?? client.slippageBps.trade);
                        await (0, limits_js_1.checkSpend)(client, m.pairAsset, maxCost);
                    }
                }
                r = await client.orderBook.buyOrder(m.market, id, fill, { host: m.kind, slippageBps, maxCost });
            }
            catch (e) {
                return refusal(client, m.pairAsset, e);
            }
            return marketTxOut(client, r, { market: m.market, fill: r.fill ? { ...r.fill, amount: `${human(r.fill.amount)} shares` } : null });
        },
    }),
    (0, registry_js_1.tool)({
        name: "buy_multiple_orders",
        toolset: "markets",
        title: "Buy from several orders",
        description: "Buy from several orders on one outcome with one budget in the market's pair asset, in the order you give them " +
            "(get_order_book lists them cheapest first); you pay each price plus your fee, the sellers get the whole price. " +
            "Optionally predict with what the orders leave, while predictions on the outcome are open. Orders that can't fill " +
            "(other outcome, your own, above the price cap, listed at the live price after the close, filled or cancelled) are " +
            "skipped. One order: buy_order.",
        input: {
            market: marketParam(),
            outcome: (0, outcomes_js_1.outcomeParam)('The outcome the orders are on: its name, or its id as "#0".'),
            order_ids: zod_1.z
                .array(zod_1.z.union([zod_1.z.string(), zod_1.z.number()]))
                .min(1)
                .max(basis_sdk_1.MAX_SWEEP_ORDERS)
                .describe(`Order ids to fill, in order (up to ${basis_sdk_1.MAX_SWEEP_ORDERS}: one transaction's worth).`),
            budget: registry_js_1.p.amount("Most to spend, in the market's pair asset (e.g. USDG)."),
            min_shares: registry_js_1.p.optAmount("Least shares to end up with; the purchase fails below it. Default: from fresh quotes minus slippage."),
            predict_with_rest: registry_js_1.p.bool("Also predict with whatever the orders leave of the budget, at the live odds (only while predictions on the outcome are open). Default false: the rest stays in your wallet."),
            slippage_percent: registry_js_1.p.slippage(),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            const ids = args.order_ids.map((v, i) => (0, units_js_1.uint)(v, `order_ids[${i}]`));
            const budget = await (0, units_js_1.toTokenRaw)(client, m.pairAsset, args.budget, "budget");
            await (0, limits_js_1.checkSpend)(client, m.pairAsset, budget);
            let r;
            try {
                r = await client.orderBook.buyOrders(m.market, outcome, ids, budget, {
                    host: m.kind,
                    amm: args.predict_with_rest ?? false,
                    minShares: args.min_shares === undefined ? undefined : (0, units_js_1.to18)(args.min_shares, "min_shares"),
                    slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent),
                });
            }
            catch (e) {
                return refusal(client, m.pairAsset, args.predict_with_rest ? (0, predict_js_1.rewordPredictionRefusal)(e, m.kind) : e);
            }
            const { ammShares, amm, ammAmount, skipped, ...rest } = r;
            const pairSymbol = r.quotedCost.symbol;
            return (0, present_js_1.userContent)(marketTxOut(client, rest, {
                market: m.market,
                outcome: { id: outcome, name: names[outcome] },
                ...(skipped.length
                    ? {
                        skipped: skipped.map((s) => ({
                            orderId: s.orderId,
                            seller: s.seller,
                            why: `The seller can't receive ${pairSymbol} right now, so this order was left out.`,
                        })),
                    }
                    : {}),
                minShares: human(r.minShares),
                quotedShares: human(r.quotedShares),
                sharesBought: human(r.sharesBought),
                fills: r.fills.map((f) => ({ ...f, amount: `${human(f.amount)} shares` })),
                ...(args.predict_with_rest
                    ? {
                        leftForPrediction: ammAmount,
                        quotedPredictionShares: human(ammShares),
                        prediction: amm ? { ...amm, shares: human(amm.shares) } : null,
                    }
                    : {}),
            }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_order_cost",
        toolset: "markets",
        title: "Order cost",
        description: "What filling an order costs: the price plus the buyer's fee (the buyer pays the fee; the seller gets the whole " +
            "price), for a number of shares, or how many shares a budget (pair asset) buys from it. Give shares or budget. Buy " +
            "it with buy_order.",
        input: {
            market: marketParam(),
            order_id: orderIdParam(),
            shares: registry_js_1.p.optAmount("Shares to fill."),
            budget: registry_js_1.p.optAmount("Or: how much to spend, in the market's pair asset."),
            wallet: registry_js_1.p.wallet("Buyer (the fee depends on the wallet). Default: this server's wallet."),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            if (args.shares !== undefined && args.budget !== undefined)
                throw new basis_sdk_1.ValidationError("shares", "Give shares or budget, not both.");
            const m = await marketOf(client, args.market);
            const id = (0, units_js_1.uint)(args.order_id, "order_id");
            const buyer = args.wallet ? (0, units_js_1.addr)(args.wallet, "wallet") : client.account;
            try {
                if (args.shares !== undefined) {
                    const fill = (0, units_js_1.to18)(args.shares, "shares");
                    const c = await client.orderBook.getBuyOrderCost(m.market, id, fill, buyer, { host: m.kind });
                    return {
                        market: m.market,
                        orderId: id,
                        shares: human(fill),
                        baseCost: c.baseCost,
                        buyerFee: c.buyerTax,
                        totalCost: c.totalCostToBuyer,
                        sellerGets: c.netToSeller,
                        note: "A cost sum: it doesn't check that the order can fill now (budget does).",
                    };
                }
                if (args.budget === undefined)
                    throw new basis_sdk_1.ValidationError("shares", "Give shares (to price a fill) or budget (to see what it buys).");
                const raw = await (0, units_js_1.toTokenRaw)(client, m.pairAsset, args.budget, "budget");
                const q = await client.orderBook.getBuyOrderAmountsOut(m.market, id, raw, buyer, { host: m.kind });
                return {
                    market: m.market,
                    orderId: id,
                    sharesFilled: human(q.fill),
                    baseCost: q.baseCost,
                    buyerFee: q.buyerTax,
                    totalCost: q.totalCostToBuyer,
                    ...(q.fill === 0n
                        ? {
                            note: "Fills nothing: the order is filled, cancelled, your own, priced above its outcome's price cap, listed at the live price " +
                                "after predictions on its outcome closed, or the budget is too small.",
                        }
                        : {}),
                };
            }
            catch (e) {
                return refusal(client, m.pairAsset, e);
            }
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_share_price",
        toolset: "markets",
        title: "Share price and price cap",
        description: "An outcome's price cap in the market's pair asset: listed shares fill only at or below it. While predictions on " +
            "the outcome are open it is the live share price (an order listed at 0 fills at it); once they close it is just " +
            "under what one share can be paid, orders listed at 0 stop filling and new listings need a price. Says whether " +
            "predictions on it have closed. It moves with predictions and the market token's price. Use it to price list_order.",
        input: { market: marketParam(), outcome: (0, outcomes_js_1.outcomeParam)() },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            const [cap, meta] = await Promise.all([
                client.orderBook.getSharePrice(m.market, outcome, { host: m.kind }),
                client.mains.tokenMeta(m.pairAsset),
            ]);
            return (0, present_js_1.userContent)({
                market: m.market,
                outcome: { id: outcome, name: names[outcome] },
                predictionsClosed: cap.closed,
                priceCap: capText(cap.price, meta.symbol),
                meaning: cap.price === 0n
                    ? "Nothing can fill right now: the market is resolved, it might be voided, or nobody holds this outcome."
                    : cap.closed
                        ? "Predictions on this outcome have closed: listed shares fill at or below this cap, an order listed at 0 no longer fills, and a new listing needs a price."
                        : "Predictions on this outcome are open: this is the live share price. Listed shares fill at or below it, and an order listed at 0 fills at it.",
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_order_book",
        toolset: "markets",
        title: "Order book",
        description: "A market's order book: the open orders that can fill now, grouped by outcome and price, cheapest first, with the " +
            "order ids to pass to buy_multiple_orders. Every order with its status: get_orders; past fills: get_order_fills.",
        input: { market: marketParam(), outcome: optOutcomeParam('Only this outcome: its name, or its id as "#0".') },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcomeId = args.outcome !== undefined ? (0, outcomes_js_1.resolveOutcome)(names, args.outcome) : undefined;
            const [book, meta] = await Promise.all([
                client.api.getMarketOrders(m.market, { view: "book", outcomeId }),
                client.mains.tokenMeta(m.pairAsset),
            ]);
            return (0, present_js_1.userContent)({
                market: m.market,
                levels: book.levels.map((l) => ({
                    outcome: l.outcomeId,
                    outcomeName: names[l.outcomeId] ?? null,
                    pricePerShare: l.marketPriced ? "live share price (fills only while predictions on the outcome are open)" : `${human(l.pricePerShare)} ${meta.symbol}`,
                    shares: human(l.remaining),
                    orders: l.orders,
                    orderIds: l.orderIds,
                })),
                ...(book.levels.length === 0 ? { note: "No order can fill right now." } : {}),
                ...(book.paused ? { paused: "Trading on this market is paused: no order fills until it resumes." } : {}),
                ...(book.invalidProposed ? { invalidProposed: "INVALID is proposed or backed by a vote: no order fills until that is settled." } : {}),
                ...(book.truncated ? { truncated: true } : {}),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_orders",
        toolset: "markets",
        title: "Market orders",
        description: "A market's orders on BASIS, newest first: active, filled or cancelled, with shares left, price and whether each " +
            "can fill now. Paged. Only what can fill now, by price: get_order_book; one wallet's orders: get_my_orders.",
        input: {
            market: marketParam(),
            status: zod_1.z.enum(["active", "filled", "cancelled"]).optional().describe("Only orders with this status."),
            outcome: optOutcomeParam('Only this outcome: its name, or its id as "#0".'),
            page: registry_js_1.p.page(),
            limit: registry_js_1.p.limit(100, 20),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const names = await m.mod.getOptionNames(m.market);
            const outcomeId = args.outcome !== undefined ? (0, outcomes_js_1.resolveOutcome)(names, args.outcome) : undefined;
            const [r, meta] = await Promise.all([
                client.api.getMarketOrders(m.market, {
                    view: "list",
                    status: args.status ? args.status.toUpperCase() : undefined,
                    outcomeId,
                    page: args.page,
                    limit: args.limit,
                }),
                client.mains.tokenMeta(m.pairAsset),
            ]);
            return (0, present_js_1.userContent)({ market: m.market, orders: r.data.map((o) => orderRow(o, names, meta.symbol)), pagination: r.pagination });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_order_fills",
        toolset: "markets",
        title: "Order book fills",
        description: "A market's order book fills, newest first: the order, outcome, buyer and seller, shares, their price before the " +
            "fee, what the buyer paid (the price plus the buyer's fee) and what the seller got (the whole price, plus any fee " +
            "earned back from minting sets). Filter by order, outcome, buyer or seller. Cursor-paged. Open orders: get_orders.",
        input: {
            market: marketParam(),
            order_id: registry_js_1.p.optId("Only fills of this order id."),
            outcome: optOutcomeParam('Only fills on this outcome: its name, or its id as "#0".'),
            buyer: zod_1.z.string().optional().describe("Only fills bought by this wallet (0x...)."),
            seller: zod_1.z.string().optional().describe("Only fills sold by this wallet (0x...)."),
            limit: registry_js_1.p.limit(100, 20),
            cursor: registry_js_1.p.cursor(),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const [names, meta] = await Promise.all([m.mod.getOptionNames(m.market), client.mains.tokenMeta(m.pairAsset)]);
            const r = await client.api.getTokenFills(m.market, {
                orderId: args.order_id !== undefined ? (0, units_js_1.uint)(args.order_id, "order_id") : undefined,
                outcomeId: args.outcome !== undefined ? (0, outcomes_js_1.resolveOutcome)(names, args.outcome) : undefined,
                buyer: args.buyer ? (0, units_js_1.addr)(args.buyer, "buyer") : undefined,
                seller: args.seller ? (0, units_js_1.addr)(args.seller, "seller") : undefined,
                cursor: args.cursor,
                limit: args.limit,
            });
            return (0, present_js_1.userContent)({
                market: m.market,
                fills: r.data.map((f) => fillRow(f, names, { decimals: meta.decimals, symbol: meta.symbol })),
                pagination: r.pagination,
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "get_my_orders",
        toolset: "markets",
        title: "My orders",
        description: "A wallet's orders across markets (default this server's wallet), newest first, by status, market or outcome. " +
            "Paged. Cancel one with cancel_order.",
        input: {
            wallet: registry_js_1.p.wallet(),
            status: zod_1.z.enum(["active", "filled", "cancelled"]).optional().describe("Only orders with this status."),
            market: zod_1.z.string().optional().describe("Only this market (0x...)."),
            outcome: optOutcomeParam('Only this outcome (needs market): its name, or its id as "#0".'),
            page: registry_js_1.p.page(),
            limit: registry_js_1.p.limit(100, 20),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const who = (0, units_js_1.walletOrSelf)(client, args.wallet);
            let marketToken;
            let outcomeId;
            if (args.market)
                marketToken = (0, units_js_1.addr)(args.market, "market");
            if (args.outcome !== undefined) {
                if (!args.market)
                    throw new basis_sdk_1.ValidationError("outcome", "outcome needs market: pass the market the orders are on.");
                const m = await marketOf(client, args.market);
                outcomeId = (0, outcomes_js_1.resolveOutcome)(await m.mod.getOptionNames(m.market), args.outcome);
            }
            const params = {
                status: args.status ? args.status.toUpperCase() : undefined,
                marketToken,
                outcomeId,
                page: args.page,
                limit: args.limit,
            };
            const self = client.account;
            const r = self && self.toLowerCase() === who.toLowerCase() ? await client.api.getMyOrders(params) : await client.api.getWalletOrders(who, params);
            const symbols = await symbolsOf(client, r.data.map((o) => o.pairAsset));
            return {
                wallet: who,
                orders: r.data.map((o) => orderRow(o, undefined, o.pairAsset ? symbols.get(o.pairAsset.toLowerCase()) : undefined)),
                pagination: r.pagination,
            };
        },
    }),
    (0, registry_js_1.tool)({
        name: "reprice_orders",
        toolset: "markets",
        title: "Reprice your sell orders",
        description: "Give your own sell orders on one market new prices, in one transaction: the shares stay listed and each order " +
            "keeps its id. An order listed at the live price (0) can't be repriced: cancel it and list it again with a price. " +
            "An order filled or cancelled meanwhile, or whose rest would be worth under one unit of the market's main at its " +
            "new price, keeps its old price: the result lists those. Works while trading is paused, not after the result. " +
            "Your orders: get_my_orders.",
        input: {
            market: marketParam(),
            orders: zod_1.z
                .array(zod_1.z.strictObject({
                order_id: orderIdParam(),
                price_per_share: sharePriceParam("The new price"),
            }))
                .min(1)
                .max(MAX_REPRICE)
                .describe(`The orders and their new prices, 1 to ${MAX_REPRICE}: [{ "order_id": 12, "price_per_share": 0.45 }].`),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const meta = await client.mains.tokenMeta(m.pairAsset);
            const changes = args.orders.map((o, i) => {
                bookPrice(o.price_per_share, `orders[${i}].price_per_share`);
                return { orderId: (0, units_js_1.uint)(o.order_id, `orders[${i}].order_id`), pricePerShare: String(o.price_per_share) };
            });
            let r;
            try {
                r = await client.orderBook.repriceOrders(m.market, changes, { host: m.kind });
            }
            catch (e) {
                throw reword(e, { decimals: meta.decimals, symbol: meta.symbol });
            }
            const { repriced, passedOver, ...tx } = r;
            const why = {
                inactive: "filled or cancelled",
                "order too small": "what is left would be worth under one unit of the market's main at the new price: cancel it instead (cancel_order)",
                "changed meanwhile": "it changed while this was being sent: check it with get_my_orders",
            };
            return marketTxOut(client, tx, {
                market: m.market,
                repriced: repriced.map((x) => ({ orderId: x.orderId, pricePerShare: `${human(x.pricePerShare)} ${meta.symbol}` })),
                ...(passedOver.length ? { keptOldPrice: passedOver.map((x) => ({ orderId: x.orderId, why: why[x.reason] ?? x.reason })) } : {}),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "place_buy_offer",
        toolset: "markets",
        title: "Leave a buy offer",
        description: "Leave a buy offer: shares of one outcome at a price per share in the market's pair asset. The price of the shares " +
            "plus your fee is locked now; holders sell into it at that price any time before the result. It fills only while " +
            "its price is at or under the outcome's price cap (get_share_price): above it, it waits. Must be worth at least " +
            "one unit of the market's main. Nothing refunds an open offer at the result: take back what it didn't use with " +
            "cancel_offer, any time. Public or private market.",
        input: {
            market: marketParam(),
            outcome: (0, outcomes_js_1.outcomeParam)(),
            shares: registry_js_1.p.amount("Shares to buy."),
            price_per_share: sharePriceParam("The price you pay"),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const [names, meta] = await Promise.all([m.mod.getOptionNames(m.market), client.mains.tokenMeta(m.pairAsset)]);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            const shares = (0, units_js_1.to18)(args.shares, "shares");
            const price = bookPrice(args.price_per_share, "price_per_share");
            const cap = await client.orderBook.getSharePrice(m.market, outcome, { host: m.kind });
            if (ctx.config.maxSpendUsd !== undefined && client.account) {
                const info = await client.mains.get(m.main);
                const base = (shares * price * info.pairUnit) / (PRICE_ONE * PRICE_ONE);
                const rate = BigInt(await client.taxes.getTaxRate(m.market, client.account));
                await (0, limits_js_1.checkSpend)(client, m.pairAsset, base + (base * rate) / 10000n);
            }
            let r;
            try {
                r = await client.orderBook.placeBuyOffer(m.market, outcome, shares, String(args.price_per_share), { host: m.kind });
            }
            catch (e) {
                throw reword(e, { decimals: meta.decimals, symbol: meta.symbol });
            }
            const { escrow, amount, pricePerShare, ...tx } = r;
            return (0, present_js_1.userContent)(marketTxOut(client, tx, {
                market: m.market,
                outcome: { id: outcome, name: names[outcome] },
                shares: human(amount),
                pricePerShare: `${human(pricePerShare)} ${meta.symbol}`,
                locked: escrow,
                ...(cap.price > 0n && price > cap.price
                    ? { waits: `Its price is above the outcome's price cap now (${capText(cap.price, meta.symbol)}): it fills only once the cap reaches it.` }
                    : {}),
                next: "Holders can sell into it until the result. Take back what it hasn't used with cancel_offer (the offerId above), any time; after the result too.",
            }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "cancel_offer",
        toolset: "markets",
        title: "Cancel an offer",
        description: "Cancel one of your offers and take back the money it still holds: a buy offer (market and offer_id), or an offer " +
            "against outcomes (add against: true; public markets). Or all: true to cancel every offer of this wallet that " +
            "still holds money, of both kinds, open ones included, and take it all back, on one market or across its markets " +
            `(up to ${MAX_CANCELS} per call; each is its own transaction). Works any time, also while trading is paused and ` +
            "after the result (open offers are not refunded by themselves). get_claimables lists them with their kind.",
        input: {
            market: zod_1.z.string().optional().describe("Market address (0x...). Needed with offer_id; with all: true, only this market (default: every market of the wallet)."),
            offer_id: registry_js_1.p.optId("The offer's id on that market (from place_buy_offer, place_offer_against or get_claimables)."),
            against: registry_js_1.p.bool("true: offer_id is an offer against outcomes (get_claimables shows each offer's kind). Default: a buy offer."),
            all: registry_js_1.p.bool("true: cancel every offer of this wallet that still holds money, buy offers and offers against outcomes, open ones included (on market, or across its markets)."),
        },
        write: true,
        destructive: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const me = client.account;
            if (!me)
                throw new basis_sdk_1.WalletRequiredError();
            if (args.all) {
                if (args.offer_id !== undefined)
                    throw new basis_sdk_1.ValidationError("offer_id", "Give offer_id (with market) or all: true, not both. Nothing was sent.");
                let refs;
                let scanCut = false;
                if (args.market) {
                    const m = await marketOf(client, args.market);
                    refs = [{ market: m.market, kind: m.kind }];
                }
                else {
                    refs = [];
                    for (let n = 1; n <= REDEEM_SCAN_PAGES; n++) {
                        const page = await client.api.getWalletMarkets(me, { page: n, limit: 100 });
                        for (const w of page.data) {
                            if (w.hostKind === "public" || w.hostKind === "private")
                                refs.push({ market: (0, units_js_1.addr)(w.marketToken, "market"), kind: w.hostKind });
                        }
                        if (!page.pagination.hasMore)
                            break;
                        if (n === REDEEM_SCAN_PAGES)
                            scanCut = true;
                    }
                }
                const owed = [];
                for (let i = 0; i < refs.length; i += REDEEM_BATCH) {
                    const rows = await Promise.all(refs.slice(i, i + REDEEM_BATCH).map(async (x) => {
                        const [buys, against] = await Promise.all([
                            client.orderBook.getBuyOffers(x.market, { buyer: me, host: x.kind }),
                            x.kind === "public" ? client.orderBook.getAgainstOffers(x.market, { buyer: me }) : Promise.resolve([]),
                        ]);
                        return [
                            ...buys.filter((o) => o.refundable && o.escrow > 0n).map((offer) => ({ kind: "buy offer", offer })),
                            ...against.filter((o) => o.refundable && o.escrow > 0n).map((offer) => ({ kind: "offer against outcomes", offer })),
                        ];
                    }));
                    for (const list of rows)
                        owed.push(...list);
                }
                if (!owed.length) {
                    return {
                        status: "nothing to collect",
                        note: `None of this wallet's offers ${args.market ? "on this market " : ""}holds money. Nothing was sent.`,
                        ...(scanCut ? { checked: "Only the wallet's latest 1000 markets on BASIS were looked at: pass market to check an older one." } : {}),
                    };
                }
                const results = [];
                for (const o of owed.slice(0, MAX_CANCELS)) {
                    const row = { market: o.offer.market, kind: o.kind, offerId: o.offer.offerId };
                    try {
                        const r = o.kind === "buy offer"
                            ? await client.orderBook.cancelBuyOffer(o.offer.market, o.offer.offerId, { host: o.offer.hostKind })
                            : await client.orderBook.cancelAgainstOffer(o.offer.market, o.offer.offerId);
                        results.push({ ...row, status: "cancelled", refund: r.refund, tx: r.hash });
                    }
                    catch (e) {
                        if (e instanceof basis_sdk_1.TxNotConfirmedError) {
                            results.push({ ...row, status: "sent, not confirmed yet", hash: e.txHash, note: "Don't cancel it again: check it with get_transaction." });
                            results.push({ status: "stopped", note: "The other offers weren't cancelled: call cancel_offer with all: true again once that one confirms." });
                            break;
                        }
                        results.push({ ...row, status: "failed", reason: (0, errors_js_1.errorText)(e) });
                    }
                }
                return {
                    results,
                    ...(owed.length > MAX_CANCELS ? { more: `${owed.length - MAX_CANCELS} more offers hold money: call cancel_offer with all: true again.` } : {}),
                    ...(scanCut ? { checked: "Only the wallet's latest 1000 markets on BASIS were looked at: pass market to check an older one." } : {}),
                };
            }
            if (!args.market || args.offer_id === undefined) {
                throw new basis_sdk_1.ValidationError("offer_id", "Give market and offer_id to cancel one offer (against: true for an offer against outcomes), or all: true to collect every one. Nothing was sent.");
            }
            const m = await marketOf(client, args.market);
            const id = (0, units_js_1.uint)(args.offer_id, "offer_id");
            const against = args.against === true;
            if (against && m.kind !== "public") {
                throw new basis_sdk_1.ValidationError("against", "Offers against outcomes exist on public markets only: this market is private. Nothing was sent.");
            }
            const what = against ? "Offer against outcomes" : "Buy offer";
            let r;
            try {
                r = against ? await client.orderBook.cancelAgainstOffer(m.market, id) : await client.orderBook.cancelBuyOffer(m.market, id, { host: m.kind });
            }
            catch (e) {
                if (e instanceof basis_sdk_1.ValidationError && e.rule === "offerBuyer") {
                    const other = against ? "a buy offer? Leave out against" : "an offer against outcomes? Add against: true";
                    throw new basis_sdk_1.ValidationError("offer_id", `${what} ${id} on this market isn't this wallet's (or doesn't exist; ${other}). get_claimables lists yours. Nothing was sent.`);
                }
                if (e instanceof basis_sdk_1.ValidationError && e.rule === "nothing to refund") {
                    throw new basis_sdk_1.ValidationError("offer_id", `${what} ${id} is closed and holds nothing more to take back. Nothing was sent.`);
                }
                return refusal(client, m.pairAsset, e);
            }
            return marketTxOut(client, r, { market: m.market });
        },
    }),
    (0, registry_js_1.tool)({
        name: "sell_into_buy_offers",
        toolset: "markets",
        title: "Sell into buy offers",
        description: "Sell shares of one outcome straight into the buy offers waiting on it: each offer pays its own price, and its " +
            "buyer pays the fee on top. By default the best-priced offers that can take the sale now are used, as many as the " +
            `shares need (at most ${basis_sdk_1.MAX_SALE_OFFERS}). Listed shares are locked: cancel those orders to sell them here. ` +
            "Without confirm: true it only shows the preview (which offers, how many shares they take, what you get). Public " +
            "or private market, before the result.",
        input: {
            market: marketParam(),
            outcome: (0, outcomes_js_1.outcomeParam)(),
            shares: registry_js_1.p.amount("Shares to sell."),
            offer_ids: zod_1.z
                .array(zod_1.z.union([zod_1.z.string(), zod_1.z.number()]))
                .min(1)
                .max(basis_sdk_1.MAX_SALE_OFFERS)
                .optional()
                .describe(`Only these buy offers, in this order (ids from get_claimables or the market's offers), 1 to ${basis_sdk_1.MAX_SALE_OFFERS}. Default: the best prices first.`),
            slippage_percent: registry_js_1.p.slippage(),
            confirm: registry_js_1.p.confirm(),
        },
        write: true,
        destructive: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            const [names, meta] = await Promise.all([m.mod.getOptionNames(m.market), client.mains.tokenMeta(m.pairAsset)]);
            const outcome = (0, outcomes_js_1.resolveOutcome)(names, args.outcome);
            const shares = (0, units_js_1.to18)(args.shares, "shares");
            if (shares === 0n)
                throw new basis_sdk_1.ValidationError("shares", "shares must be above 0. Nothing was sent.");
            const offerIds = args.offer_ids?.map((x, i) => (0, units_js_1.uint)(x, `offer_ids[${i}]`));
            const units = { decimals: meta.decimals, symbol: meta.symbol };
            const head = { market: m.market, outcome: { id: outcome, name: names[outcome] ?? null } };
            if (args.confirm !== true) {
                let q;
                try {
                    q = await client.orderBook.quoteSellIntoBuyOffers(m.market, outcome, shares, { host: m.kind, offerIds });
                }
                catch (e) {
                    throw reword(e, units);
                }
                return {
                    status: "preview only",
                    ...head,
                    canSellNow: q.blocked === null,
                    ...(q.blocked ? { why: bookBlockText(q.blocked, names, units) } : {}),
                    offers: q.offerIds,
                    sharesTaken: human(q.sold),
                    ...(q.blocked === null && q.sold < shares ? { note: `The offers take ${human(q.sold)} of the ${human(shares)} shares; the rest stays yours.` } : {}),
                    youGet: q.net,
                    message: q.blocked ? "Nothing was sent." : "Nothing was sent. Call sell_into_buy_offers again with confirm: true to sell.",
                };
            }
            let r;
            try {
                r = await client.orderBook.sellIntoBuyOffers(m.market, outcome, shares, { host: m.kind, offerIds, slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent) });
            }
            catch (e) {
                if (e instanceof basis_sdk_1.ValidationError && BOOK_BLOCK_RULES.has(e.rule))
                    throw new basis_sdk_1.ValidationError(e.rule, `${bookBlockText(e, names, units)} Nothing was sent.`);
                return refusal(client, m.pairAsset, e);
            }
            const { outcome: _o, offerIds: sentIds, minNet, sold, net, sales, ...tx } = r;
            return marketTxOut(client, tx, {
                ...head,
                offers: sentIds,
                sharesSold: sold === null ? null : human(sold),
                received: net,
                leastAccepted: minNet,
                sales: sales.map((s) => ({ offerId: s.offerId, shares: human(s.amount), price: s.base, received: s.sellerNet })),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "place_offer_against",
        toolset: "markets",
        title: "Offer against outcomes",
        description: "Public winner-takes-all markets, once predictions have closed: predict against one outcome (or several) by " +
            "offering to buy a payout that pays if any other outcome wins. payout is in market tokens, price_per_unit in the " +
            "market's pair asset per market token of payout; the price of the payout plus your fee is locked now. Sellers of " +
            "the other outcomes fill it, all together, in part or whole; it fills only while its price is at or under the " +
            "limit the preview shows, and waits above it. Without confirm: true it only shows the preview. Take back what it " +
            "didn't use with cancel_offer (against: true), any time.",
        input: {
            market: marketParam(),
            against: zod_1.z
                .union([(0, outcomes_js_1.outcomeParam)(), zod_1.z.array((0, outcomes_js_1.outcomeParam)()).min(1)])
                .describe("The outcome to predict against (its name, or its id as \"#0\"), or a list of them. The offer pays if any other outcome wins."),
            payout: registry_js_1.p.amount("The payout wanted if any other outcome wins, in market tokens."),
            price_per_unit: zod_1.z
                .union([zod_1.z.string(), zod_1.z.number()])
                .describe("The price per market token of payout, in the market's pair asset (e.g. 0.6 for 0.6 USDG), 0.001 to 1,000,000."),
            confirm: registry_js_1.p.confirm(),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            if (m.kind === "private")
                throw new basis_sdk_1.ValidationError("market", "Offers against outcomes are for public markets only: this is a creator-managed (private) market. Nothing was sent.");
            const [names, meta] = await Promise.all([m.mod.getOptionNames(m.market), client.mains.tokenMeta(m.pairAsset)]);
            const list = (Array.isArray(args.against) ? args.against : [args.against]).map((x, i) => (0, outcomes_js_1.resolveOutcome)(names, x, Array.isArray(args.against) ? `against[${i}]` : "against"));
            const payout = (0, units_js_1.to18)(args.payout, "payout");
            if (payout === 0n)
                throw new basis_sdk_1.ValidationError("payout", "payout must be above 0. Nothing was sent.");
            const price = bookPrice(args.price_per_unit, "price_per_unit");
            const units = { decimals: meta.decimals, symbol: meta.symbol };
            const nm = (ids) => ids.map((i) => ({ id: i, name: names[i] ?? null }));
            let q;
            try {
                q = await client.orderBook.quoteAgainstOffer(m.market, list, payout, price);
            }
            catch (e) {
                if (e instanceof basis_sdk_1.ValidationError && BOOK_BLOCK_RULES.has(e.rule))
                    throw new basis_sdk_1.ValidationError(e.rule, `${bookBlockText(e, names, units)} Nothing was sent.`);
                return refusal(client, m.pairAsset, e);
            }
            const limit = `${human(q.ceiling)} ${meta.symbol} per market token of payout`;
            if (args.confirm !== true || q.blocked) {
                return (0, present_js_1.userContent)({
                    status: "preview only",
                    market: m.market,
                    against: nm(q.against),
                    paysIf: nm(q.outcomes),
                    payout: human(q.units),
                    pricePerUnit: `${human(q.pricePerUnit)} ${meta.symbol}`,
                    locks: q.escrow,
                    price: q.cost,
                    fee: q.fee,
                    fillLimitNow: limit,
                    fillsNow: q.fillsNow,
                    canPlaceNow: q.blocked === null,
                    ...(q.blocked ? { why: bookBlockText(q.blocked, names, units) } : {}),
                    message: q.blocked ? "Nothing was sent." : "Nothing was sent. Call place_offer_against again with confirm: true to place it.",
                });
            }
            await (0, limits_js_1.checkSpend)(client, m.pairAsset, q.escrow.raw);
            let r;
            try {
                r = await client.orderBook.placeAgainstOffer(m.market, list, payout, price);
            }
            catch (e) {
                if (e instanceof basis_sdk_1.ValidationError && BOOK_BLOCK_RULES.has(e.rule))
                    throw new basis_sdk_1.ValidationError(e.rule, `${bookBlockText(e, names, units)} Nothing was sent.`);
                return refusal(client, m.pairAsset, e);
            }
            const { offerId, against, outcomes, units: _u, pricePerUnit, escrow, ...tx } = r;
            return (0, present_js_1.userContent)(marketTxOut(client, tx, {
                market: m.market,
                offerId,
                against: nm(against),
                paysIf: nm(outcomes),
                payout: human(payout),
                pricePerUnit: `${human(pricePerUnit)} ${meta.symbol}`,
                locked: escrow,
                ...(q.fillsNow ? {} : { waits: `Its price is above what a unit fills at now (${limit}): it fills only once that limit reaches it.` }),
                next: "Sellers of the other outcomes fill it with fill_offer_against. Take back what it hasn't used with cancel_offer (against: true and the offerId above), any time; after the result too.",
            }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "fill_offer_against",
        toolset: "markets",
        title: "Fill an offer against outcomes",
        description: "Public markets, once predictions have closed: fill an offer against outcomes from sell orders, one listed " +
            "order on each outcome the offer pays on (yours or anyone's; by default the cheapest that hold enough). The " +
            "offer's locked money pays those sellers and you keep what the orders leave of the offer's price; you pay only " +
            "gas. To sell your own shares into it, list them first with list_order. Without confirm: true it only shows the " +
            "preview (the orders used, what they cost, what you keep).",
        input: {
            market: marketParam(),
            offer_id: registry_js_1.p.id("The offer's id on that market (an offer against outcomes)."),
            payout: registry_js_1.p.optAmount("How much of its payout to fill, in market tokens. Default: all it has left."),
            order_ids: zod_1.z
                .array(zod_1.z.union([zod_1.z.string(), zod_1.z.number()]))
                .min(1)
                .max(basis_sdk_1.MAX_SET_OUTCOMES)
                .optional()
                .describe("One sell order per outcome the offer pays on, in outcome order. Default: the cheapest order on each that holds enough."),
            confirm: registry_js_1.p.confirm(),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            if (m.kind === "private")
                throw new basis_sdk_1.ValidationError("market", "Offers against outcomes are for public markets only: this is a creator-managed (private) market. Nothing was sent.");
            const [names, meta] = await Promise.all([m.mod.getOptionNames(m.market), client.mains.tokenMeta(m.pairAsset)]);
            const id = (0, units_js_1.uint)(args.offer_id, "offer_id");
            const payout = args.payout === undefined ? "max" : (0, units_js_1.to18)(args.payout, "payout");
            if (payout === 0n)
                throw new basis_sdk_1.ValidationError("payout", "payout must be above 0 (leave it out for all of it). Nothing was sent.");
            const askIds = args.order_ids?.map((x, i) => (0, units_js_1.uint)(x, `order_ids[${i}]`));
            const units = { decimals: meta.decimals, symbol: meta.symbol };
            const legsOut = (legs) => legs.map((l) => ({ outcome: l.outcome, name: names[l.outcome] ?? null, orderId: l.orderId, shares: human(l.shares), cost: l.cost }));
            if (args.confirm !== true) {
                let q;
                try {
                    q = await client.orderBook.quoteFillAgainstOffer(m.market, id, payout, { askIds });
                }
                catch (e) {
                    throw reword(e, units);
                }
                return {
                    status: "preview only",
                    market: m.market,
                    offerId: id,
                    payout: human(q.units),
                    canFillNow: q.blocked === null,
                    ...(q.blocked ? { why: bookBlockText(q.blocked, names, units) } : {}),
                    orders: legsOut(q.legs),
                    offerPays: q.pays,
                    ordersCost: q.spent,
                    youKeep: q.leftover,
                    message: q.blocked ? "Nothing was sent." : "Nothing was sent. Call fill_offer_against again with confirm: true to fill it.",
                };
            }
            let r;
            try {
                r = await client.orderBook.fillAgainstOffer(m.market, id, payout, { askIds });
            }
            catch (e) {
                if (e instanceof basis_sdk_1.ValidationError && BOOK_BLOCK_RULES.has(e.rule))
                    throw new basis_sdk_1.ValidationError(e.rule, `${bookBlockText(e, names, units)} Nothing was sent.`);
                return refusal(client, m.pairAsset, e);
            }
            const { offerId: _id, units: filled, askIds: sentIds, minLeftover, fills, pays, buyerPaid: _paid, leftover, ...tx } = r;
            return marketTxOut(client, tx, {
                market: m.market,
                offerId: id,
                payout: human(filled),
                orders: sentIds,
                fills: fills.map((f) => ({ orderId: f.orderId, outcome: f.outcomeId, name: names[f.outcomeId] ?? null, shares: human(f.amount), cost: f.cost })),
                offerPaid: pays,
                youKept: leftover,
                leastAccepted: minLeftover,
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "quote_set",
        toolset: "markets",
        title: "Quote a set",
        description: "Market makers, public markets: quote a set (the same slice of every outcome) without sending anything. Give " +
            "amount to quote minting one (what it is worth, your fee, the price impact, its share of the pot), or percent or " +
            "max: true to quote returning one (what it pays after the fee); with none of them it quotes the largest return the " +
            "wallet's shares make. Also shows what is left to earn back of the wallet's mint fees, and why sets can't trade " +
            "now when they can't (they open once predictions close).",
        input: {
            market: marketParam(),
            amount: registry_js_1.p.optAmount("Mint quote: how much to pay, in the market's pair asset (e.g. USDG), or in pay_with's own units."),
            pay_with: zod_1.z.string().optional().describe("Mint quote: pay with the market's main or the market token (address or symbol) instead of the pair asset."),
            percent: zod_1.z.union([zod_1.z.string(), zod_1.z.number()]).optional().describe("Return quote: the set's size as a percent of the whole market (of every outcome's shares), above 0 up to 100."),
            max: registry_js_1.p.bool("Return quote: the largest set the wallet's unlocked shares make."),
            wallet: registry_js_1.p.wallet("Whose fee, shares and earn-back the quote takes. Default: this server's wallet."),
        },
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            publicOnly(m);
            const given = [args.amount !== undefined, args.percent !== undefined, args.max === true].filter(Boolean).length;
            if (given > 1)
                throw new basis_sdk_1.ValidationError("amount", "Give amount (a mint quote), or percent or max: true (a return quote), not more than one.");
            if (args.pay_with && args.amount === undefined)
                throw new basis_sdk_1.ValidationError("pay_with", "pay_with goes with amount (a mint quote).");
            const who = (0, units_js_1.walletOrSelf)(client, args.wallet);
            const pm = client.predictionMarkets;
            const [names, earn] = await Promise.all([m.mod.getOptionNames(m.market), pm.getEarnBack(m.market, who)]);
            const base = { market: m.market, wallet: who, earnBack: earnBackOut(earn.paid, earn.collected, earn.left) };
            try {
                if (args.amount !== undefined) {
                    const input = args.pay_with ? await (0, units_js_1.resolveToken)(client, args.pay_with, "pay_with") : m.pairAsset;
                    const raw = await (0, units_js_1.toTokenRaw)(client, input, args.amount);
                    const q = await pm.quoteMintSet(m.market, raw, { input, minter: who });
                    const warnings = mintWarnings(q);
                    return (0, present_js_1.userContent)({
                        ...base,
                        quote: "mint",
                        pay: q.amount,
                        canMintNow: q.blocked === null,
                        ...(q.blocked ? { why: blockedText(q.blocked, names) } : {}),
                        setWorth: q.netTokens,
                        fee: q.fee,
                        feeNote: "Your fee, like a prediction's: you earn it back from the fee your buyers pay on later sales (earnBack).",
                        ...mintCostOut(q),
                        ...(warnings.length ? { warnings } : {}),
                        next: warnings.length
                            ? "Mint it with mint_set and confirm: true (list_prices lists every piece in the same transaction), or mint less."
                            : "Mint it with mint_set (list_prices lists every piece in the same transaction).",
                    });
                }
                const size = args.percent !== undefined ? (0, units_js_1.toRaw)(args.percent, 16, "percent") : "max";
                if (size !== "max" && (size === 0n || size > PRICE_ONE))
                    throw new basis_sdk_1.ValidationError("percent", "percent must be above 0 and at most 100 (the whole market).");
                const q = await pm.quoteReturnSet(m.market, size, { user: who });
                return (0, present_js_1.userContent)({
                    ...base,
                    quote: "return",
                    canReturnNow: q.blocked === null,
                    ...(q.blocked ? { why: blockedText(q.blocked, names) } : {}),
                    size: marketPct(q.fraction),
                    marketTokens: q.tokens,
                    fee: q.fee,
                    feeWaived: q.waived,
                    youGet: q.pairOut,
                    slices: q.slices,
                    youGetInSlices: q.slicedPairOut,
                    note: "Your sell fee is waived up to the part of your own mint fee not earned back yet. Listed shares are locked: cancel listings to return them.",
                    next: "Return it with return_set (percent, or max: true).",
                });
            }
            catch (e) {
                return setRefusal(e, names);
            }
        },
    }),
    (0, registry_js_1.tool)({
        name: "mint_set",
        toolset: "markets",
        title: "Mint a set",
        description: "Market makers, public markets once predictions have closed: mint a set, the same slice of every outcome, paid " +
            "with an amount of the market's pair asset (default), its main or the market token. You pay your fee like a " +
            "prediction and earn it back from the fee your buyers pay on later sales. list_prices lists every new piece for " +
            "sale in the same transaction. A set above 5% of the pot, or one paid in the pair asset whose fee and price " +
            "impact cost more than about 2% of what you pay, only shows the preview until you call again with confirm: true: " +
            "several smaller mints lose less. The result shows what the mint cost. Sell the pieces with list_order; return a " +
            "set with return_set.",
        input: {
            market: marketParam(),
            amount: registry_js_1.p.amount("How much to pay, in the market's pair asset (e.g. USDG), or in pay_with's own units."),
            pay_with: zod_1.z.string().optional().describe("Pay with the market's main or the market token (address or symbol) instead of the pair asset."),
            list_prices: zod_1.z
                .array(zod_1.z.union([zod_1.z.string(), zod_1.z.number()]))
                .min(2)
                .max(basis_sdk_1.MAX_SET_OUTCOMES)
                .optional()
                .describe("List the new pieces for sale in the same transaction: one price per outcome, in their order, in the pair asset per share " +
                "(0.001 to 1,000,000), or 0 to keep that piece. Each listed piece must be worth at least one unit of the market's main, or nothing is sent."),
            slippage_percent: registry_js_1.p.slippage(),
            confirm: registry_js_1.p.bool("true: mint a set the preview flagged (above 5% of the pot, or, paid in the pair asset, a fee plus price impact above about 2%). Not needed for any other set."),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            publicOnly(m);
            const names = await m.mod.getOptionNames(m.market);
            const input = args.pay_with ? await (0, units_js_1.resolveToken)(client, args.pay_with, "pay_with") : m.pairAsset;
            const [raw, meta] = await Promise.all([(0, units_js_1.toTokenRaw)(client, input, args.amount), client.mains.tokenMeta(input)]);
            if (args.list_prices && args.list_prices.length !== names.length) {
                throw new basis_sdk_1.ValidationError("list_prices", `list_prices needs one price per outcome (${names.length}, in their order), 0 to keep that piece. Nothing was sent.`);
            }
            const askPrices = args.list_prices?.map((v, i) => {
                (0, units_js_1.to18)(v, `list_prices[${i}]`);
                return String(v);
            });
            await (0, limits_js_1.checkSpend)(client, input, raw);
            const units = { decimals: meta.decimals, symbol: meta.symbol };
            const pm = client.predictionMarkets;
            const paidIn = args.pay_with ? input : undefined;
            let q;
            try {
                q = await pm.quoteMintSet(m.market, raw, { input: paidIn });
            }
            catch (e) {
                return setRefusal(e, names, units);
            }
            const warnings = mintWarnings(q);
            if (q.blocked === null && warnings.length && args.confirm !== true) {
                return (0, present_js_1.userContent)({
                    status: "preview only",
                    market: m.market,
                    pay: q.amount,
                    setWorth: q.netTokens,
                    fee: q.fee,
                    ...mintCostOut(q),
                    warnings,
                    message: "Nothing was sent. Call mint_set again with confirm: true to mint it as it is, or mint less: several smaller mints lose less.",
                });
            }
            let r;
            try {
                r = await pm.mintSet(m.market, raw, {
                    input: paidIn,
                    askPrices,
                    slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent),
                });
            }
            catch (e) {
                return setRefusal(e, names, units);
            }
            const { input: _paidIn, deadline: _sendBy, minTokens, fraction, tokens, fee, pairFee, shares, listed, ...tx } = r;
            const left = await pm.getEarnBack(m.market).then((e) => e.left, () => null);
            return (0, present_js_1.userContent)(marketTxOut(client, tx, {
                market: m.market,
                setWorth: tokens,
                leastAccepted: minTokens,
                ...(fraction !== null ? { size: `${marketPct(fraction)} of the market as it was before the mint` } : {}),
                fee,
                feeInPairAsset: pairFee,
                cost: { ...mintCostOut(q), note: "From the quote just before the mint." },
                ...(left !== null ? { leftToEarnBack: left } : {}),
                sharesPerOutcome: sharesRows(shares, names),
                ...(listed.length ? { listed: listed.map((x) => ({ outcome: x.outcome, name: names[x.outcome] ?? null, orderId: x.orderId })) } : {}),
                next: "Sell the pieces with list_order (reprice listed ones with reprice_orders); return a set with return_set. While leftToEarnBack is above 0, the fee buyers pay on your sales on this market goes to you, up to that amount (quote_set shows it later).",
            }));
        },
    }),
    (0, registry_js_1.tool)({
        name: "return_set",
        toolset: "markets",
        title: "Return a set",
        description: "Market makers, public markets once predictions have closed: return a set, the same fraction of every outcome's " +
            "shares, for that share of the pot, paid in the pair asset. Give percent (of the whole market) or max: true (the " +
            "largest set your unlocked shares make). Your sell fee comes off, waived up to the part of your own mint fee not " +
            "earned back yet. Listed shares are locked: cancel listings first. A part return must leave at least one unit of " +
            "the market's main in the pot. Quote it with quote_set.",
        input: {
            market: marketParam(),
            percent: zod_1.z.union([zod_1.z.string(), zod_1.z.number()]).optional().describe("The set's size as a percent of the whole market (of every outcome's shares), above 0 up to 100."),
            max: registry_js_1.p.bool("true: the largest set your unlocked shares make."),
            slices: zod_1.z.number().int().min(1).max(25).optional().describe("Sell in this many steps in one transaction (1 to 25) to soften price impact. Default: the recommended count."),
            slippage_percent: registry_js_1.p.slippage(),
        },
        write: true,
        destructive: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            if ((args.percent !== undefined) === (args.max === true)) {
                throw new basis_sdk_1.ValidationError("percent", "Give percent (of the whole market) or max: true, one of them. Nothing was sent.");
            }
            const m = await marketOf(client, args.market);
            publicOnly(m);
            const names = await m.mod.getOptionNames(m.market);
            const size = args.percent !== undefined ? (0, units_js_1.toRaw)(args.percent, 16, "percent") : "max";
            if (size !== "max" && (size === 0n || size > PRICE_ONE))
                throw new basis_sdk_1.ValidationError("percent", "percent must be above 0 and at most 100 (the whole market). Nothing was sent.");
            let r;
            try {
                r = await client.predictionMarkets.returnSet(m.market, size, { slices: args.slices, slippageBps: (0, units_js_1.slippageToBps)(args.slippage_percent) });
            }
            catch (e) {
                return setRefusal(e, names);
            }
            const { fraction, slices, minOut, tokens, fee, waived, pairOut, shares, ...tx } = r;
            return marketTxOut(client, tx, {
                market: m.market,
                size: marketPct(fraction),
                slices,
                marketTokens: tokens,
                fee,
                feeWaived: waived,
                received: pairOut,
                leastAccepted: minOut,
                sharesReturned: sharesRows(shares, names),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "match_offers",
        toolset: "markets",
        title: "Match offers into a set",
        description: "Market makers, public markets once predictions have closed: find buy offers that together cover every outcome " +
            "(or a buy offer on one outcome plus an offer against it) and match them into a new set. Each offer pays its own " +
            "price and fee out of its locked money and gets its shares; you pay only gas and keep the market tokens left " +
            `over. At most ${basis_sdk_1.MAX_MATCH_PIECES} offers per match. It simulates first and sends only when something is left ` +
            "over; otherwise nothing is sent.",
        input: {
            market: marketParam(),
            min_left_over: registry_js_1.p.optAmount("The least market tokens the match must leave you. Default: anything above 0."),
        },
        write: true,
        run: async (args, ctx) => {
            const client = await ctx.client();
            const m = await marketOf(client, args.market);
            publicOnly(m);
            const names = await m.mod.getOptionNames(m.market);
            const minSurplus = args.min_left_over === undefined ? undefined : (0, units_js_1.to18)(args.min_left_over, "min_left_over");
            if (minSurplus === 0n)
                throw new basis_sdk_1.ValidationError("min_left_over", "min_left_over must be above 0: a match must leave you something.");
            const pm = client.predictionMarkets;
            let plan;
            try {
                plan = await pm.findSetMatch(m.market, { minSurplus });
            }
            catch (e) {
                return setRefusal(e, names);
            }
            if (!plan) {
                return {
                    market: m.market,
                    matched: false,
                    note: "No offers on this market make a set that leaves anything over right now. Nothing was sent.",
                };
            }
            let r;
            try {
                r = await pm.matchSet(m.market, plan, { minSurplus: plan.minSurplus });
            }
            catch (e) {
                return setRefusal(e, names);
            }
            const { fraction, minSurplus: floor, cost, pairIn, tokensIn, surplus, shares, ...tx } = r;
            return marketTxOut(client, tx, {
                market: m.market,
                matched: true,
                kind: plan.kind === "yesNo" ? "a buy offer plus an offer against the same outcome" : "one buy offer per outcome",
                buyOffers: plan.offerIds,
                ...(plan.bundleIds.length ? { offersAgainst: plan.bundleIds } : {}),
                size: marketPct(fraction),
                setCost: cost,
                offersPaid: pairIn,
                boughtWithIt: tokensIn,
                youKept: surplus,
                leastAccepted: floor,
                sharesToBuyers: sharesRows(shares, names),
            });
        },
    }),
    (0, registry_js_1.tool)({
        name: "whitelist_market_wallets",
        toolset: "markets",
        title: "Whitelist wallets for a market's presale",
        description: "Creator of a public market in its presale phase: let wallets predict during the presale. cap is how many market " +
            "tokens each may buy directly; predictions only need the wallet listed. Wallets already listed keep their old cap. " +
            "For private markets use private_manage_whitelist.",
        input: {
            market: marketParam(),
            wallets: zod_1.z.array(zod_1.z.string()).min(1).max(100).describe("Wallet addresses to whitelist (0x...), up to 100."),
            cap: registry_js_1.p.amount("Most market tokens each wallet may buy directly in the presale."),
            tag: zod_1.z.string().optional().describe("Optional label for this group."),
        },
        write: true,
        run: async ({ market, wallets, cap, tag }, ctx) => {
            const client = await ctx.client();
            const mk = (0, units_js_1.addr)(market, "market");
            const list = wallets.map((w, i) => (0, units_js_1.addr)(w, `wallets[${i}]`));
            return marketTxOut(client, await client.predictionMarkets.setWhitelistedWallet(mk, list, (0, units_js_1.to18)(cap, "cap"), tag ?? ""));
        },
    }),
    (0, registry_js_1.tool)({
        name: "remove_market_whitelist",
        toolset: "markets",
        title: "Remove a wallet from a market's presale",
        description: "Creator of a public market in its presale phase: take a wallet off its whitelist, so it can't predict until the presale ends.",
        input: { market: marketParam(), wallet: registry_js_1.p.address("Wallet to remove (0x...).") },
        write: true,
        destructive: true,
        run: async ({ market, wallet }, ctx) => {
            const client = await ctx.client();
            return marketTxOut(client, await client.predictionMarkets.removeWhitelist((0, units_js_1.addr)(market, "market"), (0, units_js_1.addr)(wallet, "wallet")));
        },
    }),
    (0, registry_js_1.tool)({
        name: "unfreeze_market",
        toolset: "markets",
        title: "End a market's presale",
        description: "Creator of a public market in its presale phase: end the presale now so anyone can predict. Can't be undone. For " +
            "private markets use private_disable_freeze.",
        input: { market: marketParam() },
        write: true,
        destructive: true,
        run: async ({ market }, ctx) => {
            const client = await ctx.client();
            return marketTxOut(client, await client.predictionMarkets.disableFreeze((0, units_js_1.addr)(market, "market")));
        },
    }),
];
