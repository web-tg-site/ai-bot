import {
    claudeChatCostUsd,
    GPT_LITE_CHAT_MODEL,
    gptChatCostUsd,
    usdToTokens,
} from './chat-pricing.config';

describe('chat pricing', () => {
    it('turns dollars into tokens at 500 per $1, rounding up', () => {
        expect(usdToTokens(0.01)).toBe(5);
        expect(usdToTokens(0.0101)).toBe(6);
    });

    it('never charges less than the minimum', () => {
        expect(usdToTokens(0)).toBe(1);
        expect(usdToTokens(Number.NaN)).toBe(1);
    });

    it('prices a long GPT chat with search', () => {
        const usd = gptChatCostUsd({
            inputTokens: 30_000,
            cachedInputTokens: 10_000,
            outputTokens: 1_000,
            webSearchCalls: 1,
            imageGenerations: 0,
        });
        // 20k*$2 + 10k*$0.1 + 1k*$10 per 1M, + $0.01 search
        expect(usd).toBeCloseTo(0.04 + 0.001 + 0.01 + 0.01, 6);
        expect(usdToTokens(usd)).toBe(31);
    });

    it('bills an everyday GPT Lite message at the 1-token minimum', () => {
        const usage = {
            inputTokens: 3_000,
            cachedInputTokens: 0,
            outputTokens: 600,
            webSearchCalls: 0,
            imageGenerations: 0,
        };
        const lite = gptChatCostUsd(usage, GPT_LITE_CHAT_MODEL);
        // 3k*$0.10 + 600*$0.50 per 1M
        expect(lite).toBeCloseTo(0.0006, 6);
        expect(usdToTokens(lite)).toBe(1);
        expect(usdToTokens(gptChatCostUsd(usage))).toBe(6);
    });

    it('uses the long-context rate above 272k input tokens', () => {
        const usd = gptChatCostUsd({
            inputTokens: 300_000,
            cachedInputTokens: 0,
            outputTokens: 0,
            webSearchCalls: 0,
            imageGenerations: 0,
        });
        expect(usd).toBeCloseTo(1.2, 6);
    });

    it('prices Claude from tokens when no cost is returned', () => {
        const usd = claudeChatCostUsd({
            inputTokens: 10_000,
            outputTokens: 1_000,
            webSearchResults: 5,
        });
        expect(usd).toBeCloseTo(0.03 + 0.015 + 0.02, 6);
    });
});
