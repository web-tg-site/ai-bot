import {
    AI_JOB_CAPACITY_RETRY_DELAY_MS,
    AI_JOB_CAPACITY_RETRY_MAX,
    AI_JOB_CAPACITY_RETRY_STALE_MS,
} from '@/common/config/ai-job.config';
import {
    isCapacityRetryStale,
    isProviderCapacityError,
    isSilentProviderResubmitError,
    isVeoTransientFilterError,
    nextCapacityRetry,
} from './provider-capacity-retry';

describe('isProviderCapacityError', () => {
    it.each([
        'No available capacity — please retry shortly',
        'Midjourney queue full',
        'provider overloaded',
        'No available capacity — please retry shortly\n\nID запроса: abc',
        'Resource exhausted, please try again later.',
        'RESOURCE_EXHAUSTED',
    ])('detects %s', (message) => {
        expect(isProviderCapacityError(message)).toBe(true);
    });

    it.each(['Generation failed', 'INSUFFICIENT_TOKENS', 'prompt is required'])(
        'ignores %s',
        (message) => {
            expect(isProviderCapacityError(message)).toBe(false);
        },
    );
});

describe('isVeoTransientFilterError', () => {
    it('detects audio RAI false positives', () => {
        expect(
            isVeoTransientFilterError(
                'We encountered an issue with the audio for your prompt, which means we could not create your video. This can sometimes happen due to our safety filters or other processing issues. Please modify your request and try again.',
            ),
        ).toBe(true);
    });

    it.each([
        'Veo generation failed',
        'Veo завершил задачу без видео',
        'Veo завершил задачу без данных видео',
    ])('detects opaque Veo failure: %s', (message) => {
        expect(isVeoTransientFilterError(message)).toBe(true);
        expect(isSilentProviderResubmitError(message)).toBe(true);
    });

    it('does not retry hard content blocks', () => {
        expect(
            isVeoTransientFilterError(
                "The prompt violated Google's Responsible AI practices",
            ),
        ).toBe(false);
    });
});

describe('nextCapacityRetry', () => {
    const now = 1_700_000_000_000;

    it('schedules up to 3 retries a minute apart', () => {
        const first = nextCapacityRetry(0, now);
        expect(first).toEqual({
            action: 'retry',
            retryCount: 1,
            retryAt: new Date(now + AI_JOB_CAPACITY_RETRY_DELAY_MS),
        });

        const last = nextCapacityRetry(AI_JOB_CAPACITY_RETRY_MAX - 1, now);
        expect(last).toMatchObject({
            action: 'retry',
            retryCount: AI_JOB_CAPACITY_RETRY_MAX,
        });
    });

    it('gives up after 3 retries', () => {
        expect(nextCapacityRetry(AI_JOB_CAPACITY_RETRY_MAX, now)).toEqual({
            action: 'give_up',
        });
    });
});

describe('isCapacityRetryStale', () => {
    const now = Date.parse('2026-12-31T10:00:00Z');

    it('keeps a fresh queued retry', () => {
        expect(isCapacityRetryStale(new Date(now - 4 * 60 * 1000), now)).toBe(
            false,
        );
    });

    it('drops a retry queued longer than the limit', () => {
        expect(
            isCapacityRetryStale(
                new Date(now - AI_JOB_CAPACITY_RETRY_STALE_MS),
                now,
            ),
        ).toBe(true);
    });
});
