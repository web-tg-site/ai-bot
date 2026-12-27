import { ConfigService } from '@nestjs/config';
import type { ModuleRef } from '@nestjs/core';
import type { PinoLogger } from 'nestjs-pino';
import type { PrismaService } from '@/common/services/prisma';
import { AiService } from '../ai.service';
import { AiProviderId, AiToolId } from '../types';
import { ProviderBalanceAlertService } from './provider-balance-alert.service';

jest.mock('@/common/services/bot', () => ({ BotService: class {} }));
jest.mock('@/common/services/prisma', () => ({ PrismaService: class {} }));

describe('generation error alerts', () => {
    const sendMessage = jest
        .fn<Promise<{ message_id: number }>, [string, string, unknown]>()
        .mockResolvedValue({ message_id: 42 });
    const sendDocumentBuffer = jest
        .fn<Promise<void>, [string, Buffer, string, number]>()
        .mockResolvedValue(undefined);
    const findUnique = jest
        .fn()
        .mockResolvedValue({ telegramUsername: 'tester' });
    const alert = {
        toolId: AiToolId.KLING,
        telegramId: '123',
        input: {
            prompt: '<сцена>',
            durationSeconds: 5,
            files: [
                { fileName: 'ref.png', mimeType: 'image/png', buffer: 'AQI=' },
            ],
            fileCount: 1,
        },
    };

    let service: ProviderBalanceAlertService;

    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers().setSystemTime(new Date('2026-11-25T22:23:24Z'));
        service = new ProviderBalanceAlertService(
            { warn: jest.fn() } as unknown as PinoLogger,
            new ConfigService({
                CHAT_MODEL_DENAY: '-100999',
                CHAT_GENERATION_ERRORS: '-100123',
            }),
            {
                get: () => ({ sendMessage, sendDocumentBuffer }),
            } as unknown as ModuleRef,
            { user: { findUnique } } as unknown as PrismaService,
        );
    });

    afterEach(() => jest.useRealTimers());

    it('reports a provider failure from the generation entry point and preserves the original error', async () => {
        const error = new Error('Provider returned HTTP 503');
        const kling = { createJob: jest.fn().mockRejectedValue(error) };
        const providers = [
            {},
            {},
            {},
            {},
            {},
            {},
            {},
            {},
            {},
            {},
            {},
            {},
        ] as const;
        const ai = new AiService(
            ...([
                ...providers,
                kling,
                service,
            ] as unknown as ConstructorParameters<typeof AiService>),
        );
        const reference = Buffer.from([1, 2]);

        await expect(
            ai.createJob(
                AiToolId.KLING,
                {
                    prompt: 'Тестовый промпт',
                    durationSeconds: 5,
                    files: [
                        {
                            fileName: 'ref.png',
                            mimeType: 'image/png',
                            buffer: reference,
                        },
                    ],
                },
                { telegramId: '123' },
            ),
        ).rejects.toBe(error);
        await jest.advanceTimersByTimeAsync(0);

        expect(sendMessage).toHaveBeenCalledTimes(1);
        expect(sendMessage.mock.calls[0][0]).toBe('-100123');
        expect(sendMessage.mock.calls[0][1]).toContain(
            'Ошибка при генерации: "Provider returned HTTP 503"',
        );
        expect(sendMessage.mock.calls[0][1]).toContain('Тестовый промпт');
        expect(sendDocumentBuffer).toHaveBeenCalledWith(
            '-100123',
            reference,
            'ref.png',
            42,
        );
    });

    it('formats a technical failure and attaches the persisted reference as a reply', async () => {
        service.notifyGenerationFailure({
            ...alert,
            error: new Error('HTTP 502'),
        });
        await jest.advanceTimersByTimeAsync(0);

        expect(sendMessage).toHaveBeenCalledWith(
            '-100123',
            [
                'Ошибка при генерации: "HTTP 502"',
                '',
                'пользователь: @tester',
                'время: 26.11.2026, 01:23:24 МСК',
                'модель: Kling',
                `провайдер: ${AiProviderId.KLING}`,
                '',
                'промт:',
                '<сцена>',
                '',
                'настройки:',
                '{',
                '  "durationSeconds": 5',
                '}',
            ].join('\n'),
            { link_preview_options: { is_disabled: true } },
        );
        expect(sendDocumentBuffer).toHaveBeenCalledWith(
            '-100123',
            Buffer.from([1, 2]),
            'ref.png',
            42,
        );
    });

    it.each([
        'INSUFFICIENT_TOKENS',
        'NO_SUBSCRIPTION',
        'blocked by content policy',
        'Prompt too long',
    ])('skips user errors (%s)', async (error) => {
        service.notifyGenerationFailure({ ...alert, error });
        await jest.advanceTimersByTimeAsync(0);
        expect(sendMessage).not.toHaveBeenCalled();
    });

    it('attaches a full report when the text exceeds Telegram’s message limit', async () => {
        const prompt = 'а'.repeat(5000);
        service.notifyGenerationFailure({
            ...alert,
            error: 'HTTP 503',
            input: { prompt },
        });
        await jest.advanceTimersByTimeAsync(0);

        expect(sendMessage.mock.calls[0][1].length).toBeLessThanOrEqual(4096);
        expect(sendDocumentBuffer.mock.calls[0][1].toString()).toContain(
            prompt,
        );
        expect(sendDocumentBuffer.mock.calls[0].slice(2)).toEqual([
            'generation-error.txt',
            42,
        ]);
    });

    it('keeps the existing provider balance notification', async () => {
        service.notifyGenerationFailure({
            ...alert,
            error: 'Insufficient credits',
        });
        await jest.advanceTimersByTimeAsync(0);
        expect(sendMessage).toHaveBeenCalledTimes(1);
        expect(sendMessage.mock.calls[0][0]).toBe('-100999');
        expect(sendMessage.mock.calls[0][1]).toContain(
            'Закончился баланс у провайдера',
        );
        expect(sendDocumentBuffer).not.toHaveBeenCalled();
    });

    it('falls back to the balance chat until the errors chat is set', async () => {
        const solo = new ProviderBalanceAlertService(
            { warn: jest.fn() } as unknown as PinoLogger,
            new ConfigService({ CHAT_MODEL_DENAY: '-100999' }),
            {
                get: () => ({ sendMessage, sendDocumentBuffer }),
            } as unknown as ModuleRef,
            { user: { findUnique } } as unknown as PrismaService,
        );
        solo.notifyGenerationFailure({
            ...alert,
            error: new Error('HTTP 502'),
        });
        await jest.advanceTimersByTimeAsync(0);
        expect(sendMessage.mock.calls[0][0]).toBe('-100999');
    });
});
