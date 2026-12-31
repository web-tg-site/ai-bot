/**
 * Chat messages are billed by what the provider actually charged us.
 *
 * Business rule (Maksim, 2026-12-29): AI cost may take at most 20% of what
 * a user pays. One token sells for about $0.010, so one token may cover
 * about $0.002 of provider cost: 500 tokens per $1.
 */
export const TOKENS_PER_USD = 500;

/** Smallest charge for one chat message. */
export const MIN_CHAT_TOKENS = 1;

export const GPT_CHAT_MODEL = 'gpt-6.2-sol';
/** «GPT Lite»: the cheap everyday chat model. */
export const GPT_LITE_CHAT_MODEL = 'gpt-6-luna';

type GptRates = { input: number; cachedInput: number; output: number };

/** OpenAI list prices, USD per 1M tokens (developers.openai.com, Dec 2026). */
const GPT_MODEL_PRICES: Record<string, { short: GptRates; long: GptRates }> = {
    [GPT_CHAT_MODEL]: {
        short: { input: 2, cachedInput: 0.1, output: 10 },
        long: { input: 4, cachedInput: 0.2, output: 15 },
    },
    [GPT_LITE_CHAT_MODEL]: {
        short: { input: 0.1, cachedInput: 0.01, output: 0.5 },
        long: { input: 0.2, cachedInput: 0.02, output: 0.75 },
    },
};

const GPT_PRICES = {
    /** Above this many input tokens the long rate applies to the whole call. */
    longContextFrom: 272_000,
    webSearchCall: 0.01,
    /** One picture from the image_generation tool, high quality, rounded up. */
    imageGeneration: 0.15,
};

/** Claude Sonnet 4.6 on OpenRouter, USD per 1M tokens; used when no cost is returned. */
const CLAUDE_PRICES = { input: 3, output: 15, webSearchResult: 0.004 };

export function usdToTokens(usd: number, minimum = MIN_CHAT_TOKENS): number {
    if (!Number.isFinite(usd) || usd <= 0) return minimum;
    return Math.max(minimum, Math.ceil(usd * TOKENS_PER_USD));
}

export function gptChatCostUsd(
    usage: {
        inputTokens: number;
        cachedInputTokens: number;
        outputTokens: number;
        webSearchCalls: number;
        imageGenerations: number;
    },
    model: string = GPT_CHAT_MODEL,
): number {
    const prices = GPT_MODEL_PRICES[model] ?? GPT_MODEL_PRICES[GPT_CHAT_MODEL];
    const rate =
        usage.inputTokens > GPT_PRICES.longContextFrom
            ? prices.long
            : prices.short;
    const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
    const fresh = usage.inputTokens - cached;
    return (
        (fresh * rate.input +
            cached * rate.cachedInput +
            usage.outputTokens * rate.output) /
            1_000_000 +
        usage.webSearchCalls * GPT_PRICES.webSearchCall +
        usage.imageGenerations * GPT_PRICES.imageGeneration
    );
}

export function claudeChatCostUsd(usage: {
    inputTokens: number;
    outputTokens: number;
    webSearchResults: number;
}): number {
    return (
        (usage.inputTokens * CLAUDE_PRICES.input +
            usage.outputTokens * CLAUDE_PRICES.output) /
            1_000_000 +
        usage.webSearchResults * CLAUDE_PRICES.webSearchResult
    );
}
