/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { existsSync } from 'fs';
import { join } from 'path';
import { ModuleRef } from '@nestjs/core';
import type { PinoLogger } from 'nestjs-pino';
import {
    SubscribePlan,
    SubscribeType,
    UserLanguage,
} from '@/generated/prisma/enums';
import type { PrismaService } from '@/common/services/prisma';
import {
    bannerFile,
    EVENT_BANNER,
    tariffBanner,
    tokensBanner,
} from './banners';
import * as T from './texts';
import { UserBotNotifyService } from './user-bot-notify.service';

jest.mock('@/common/services/bot', () => ({ BotService: class BotService {} }));

const PUBLIC = join(__dirname, '..', 'public');

const user = (over: Record<string, unknown> = {}) => ({
    id: 'u1',
    telegramId: '100',
    language: UserLanguage.RU,
    tokenLeft: 1234,
    subscribeType: SubscribeType.PRO,
    subscribePlan: SubscribePlan.THREE_MONTHS,
    subscriptionEndsAt: new Date('2027-03-31T00:00:00Z'),
    isSubscriptionActive: true,
    lastTokenIssueAt: new Date('2026-12-31T00:00:00Z'),
    remindersOff: false,
    ...over,
});

function setup(receiver = user()) {
    const keys = new Set<string>();
    const prisma = {
        user: {
            findUnique: jest.fn().mockResolvedValue(receiver),
            findMany: jest.fn().mockResolvedValue([receiver]),
            update: jest
                .fn()
                .mockResolvedValue({ language: receiver.language }),
        },
        tokenGrant: {
            findFirst: jest.fn().mockResolvedValue(null),
            findMany: jest.fn().mockResolvedValue([]),
        },
        payment: { findUnique: jest.fn(), count: jest.fn() },
        botNotification: {
            createMany: jest.fn(
                ({ data }: { data: { dedupeKey: string }[] }) => {
                    const key = data[0].dedupeKey;
                    const fresh = !keys.has(key);
                    keys.add(key);
                    return Promise.resolve({ count: fresh ? 1 : 0 });
                },
            ),
            deleteMany: jest.fn(
                ({ where }: { where: { dedupeKey: string } }) => {
                    keys.delete(where.dedupeKey);
                    return Promise.resolve({ count: 1 });
                },
            ),
        },
    };
    const bot = {
        getUsername: () => 'endora_bot',
        sendStoredPhoto: jest.fn().mockResolvedValue({
            photo: [{ file_id: 'small' }, { file_id: 'big' }],
        }),
        sendMessage: jest.fn().mockResolvedValue({}),
    };
    const moduleRef = { get: () => bot } as unknown as ModuleRef;
    const logger = { warn: jest.fn() } as unknown as PinoLogger;
    const service = new UserBotNotifyService(
        prisma as unknown as PrismaService,
        moduleRef,
        logger,
    );
    return { service, prisma, bot, keys };
}

const activated = (extended = false) => ({
    status: 'activated' as const,
    orderId: 'order-1',
    telegramId: '100',
    subscribeType: SubscribeType.PRO,
    subscribePlan: SubscribePlan.THREE_MONTHS,
    subscriptionEndsAt: new Date('2027-03-31T00:00:00Z'),
    extended,
});

describe('banners', () => {
    it('has a file for every tariff, period and month part', () => {
        const names: string[] = Object.values(EVENT_BANNER);
        for (const set of ['A', 'B', 'C'] as const)
            for (const type of [
                'START',
                'LITE',
                'PRO',
                'BUSINESS',
            ] as SubscribeType[])
                for (const months of [1, 3, 6, 12])
                    names.push(tariffBanner(set, type, months)!);
        for (const months of [3, 6, 12])
            for (let part = 2; part <= months; part++)
                names.push(tokensBanner(months, part)!);
        for (const name of names)
            expect(existsSync(join(PUBLIC, bannerFile(name)))).toBe(true);
    });

    it('has no banner for an unknown tariff, period or part', () => {
        expect(tariffBanner('A', SubscribeType.FREE, 1)).toBeNull();
        expect(tariffBanner('A', SubscribeType.PRO, 2)).toBeNull();
        expect(tokensBanner(1, 1)).toBeNull();
        expect(tokensBanner(3, 1)).toBeNull();
        expect(tokensBanner(3, 4)).toBeNull();
    });
});

describe('texts', () => {
    it('fit a photo caption with long numbers', () => {
        const big = '1 000 000 000';
        const date = '31.12.2027';
        const tokens = {
            tariff: 'BUSINESS',
            left: big,
            endsAt: date,
            next: { amount: big, at: date },
        };
        for (const lang of ['ru', 'en'] as const) {
            const all = [
                T.paidText(lang, {
                    tariff: 'BUSINESS',
                    period: '12 месяцев',
                    endsAt: date,
                    balance: big,
                    extended: true,
                }),
                T.nextActivatedText(lang, {
                    tariff: 'BUSINESS',
                    endsAt: date,
                    amount: big,
                }),
                T.notCompletedText(lang, { tariff: 'BUSINESS' }),
                T.usdtPartialText(lang, {
                    tariff: 'BUSINESS',
                    paid: '12.345678',
                    total: '99.999999',
                    remaining: '87.654321',
                    network: 'USDT · BNB Smart Chain (BEP20)',
                }),
                T.endingText(lang, 3, {
                    tariff: 'BUSINESS',
                    endsAt: date,
                    balance: big,
                }),
                T.endingText(lang, 1, {
                    tariff: 'BUSINESS',
                    endsAt: date,
                    balance: big,
                }),
                T.endedText(lang, { tariff: 'BUSINESS' }),
                T.tokensIssuedText(lang, {
                    tariff: 'BUSINESS',
                    amount: big,
                    balance: big,
                    nextAt: date,
                }),
                T.tokensLowText(lang, tokens),
                T.tokensOutText(lang, tokens),
                T.trialActivatedText(lang, { endsAt: date }),
                T.trialEndingText(lang, { endsAt: date }),
                T.trialEndedText(lang),
                ...([2, 7, 30] as const).map((d) =>
                    T.trialNotActivatedText(lang, d),
                ),
                ...([2, 7] as const).map((d) => T.trialLapsedText(lang, d)),
            ];
            for (const text of all) {
                expect(text.length).toBeLessThanOrEqual(1024);
                expect(text).not.toMatch(/undefined|null|!/);
            }
        }
    });
});

describe('UserBotNotifyService', () => {
    it('sends the payment once, with the banner of its tariff and period', async () => {
        const t = setup();
        await t.service.paymentResults([activated()]);
        await t.service.paymentResults([activated()]);
        expect(t.bot.sendStoredPhoto).toHaveBeenCalledTimes(1);
        const [chat, photo, extra] = t.bot.sendStoredPhoto.mock.calls[0];
        expect(chat).toBe('100');
        expect(photo.source).toMatch(/bot-banners\/A-PRO-3\.jpg$/);
        expect(extra.caption).toContain('Тариф PRO подключён');
        expect(extra.caption).toContain('Действует до: 31.03.2027');
        expect(extra.reply_markup.inline_keyboard[0][0].url).toBe(
            'https://t.me/endora_bot/app',
        );
    });

    it('uses the extension banner and reuses the uploaded file', async () => {
        const t = setup();
        await t.service.paid({ ...activated(true), orderId: 'a' });
        await t.service.paid({ ...activated(true), orderId: 'b' });
        expect(t.bot.sendStoredPhoto.mock.calls[0][1].source).toMatch(
            /B-PRO-3\.jpg$/,
        );
        expect(t.bot.sendStoredPhoto.mock.calls[0][2].caption).toContain(
            'Подписка продлена',
        );
        expect(t.bot.sendStoredPhoto.mock.calls[1][1]).toBe('big');
    });

    it('writes to English users in English without a Russian banner', async () => {
        const t = setup(user({ language: UserLanguage.EN }));
        await t.service.ending('100', 3);
        expect(t.bot.sendStoredPhoto).not.toHaveBeenCalled();
        expect(t.bot.sendMessage.mock.calls[0][1]).toContain(
            'Subscription ends in 3 days',
        );
    });

    it('lets a failed send try again, but not a blocked bot', async () => {
        const t = setup();
        t.bot.sendStoredPhoto.mockRejectedValueOnce(
            Object.assign(new Error('timeout'), { code: 502 }),
        );
        await expect(t.service.ended('100', SubscribeType.PRO)).resolves.toBe(
            false,
        );
        expect(t.keys.size).toBe(0);
        t.bot.sendStoredPhoto.mockRejectedValueOnce(
            Object.assign(new Error('blocked'), { code: 403 }),
        );
        await t.service.ended('100', SubscribeType.PRO);
        expect(t.keys.size).toBe(1);
    });

    it('skips reminders for people who turned them off', async () => {
        const t = setup(user({ remindersOff: true }));
        await t.service.trialNotActivated('100', 2);
        await t.service.trialLapsed('100', 7);
        expect(t.bot.sendStoredPhoto).not.toHaveBeenCalled();
    });

    it('offers to turn reminders off under a reminder', async () => {
        const t = setup(user({ subscribeType: SubscribeType.NOT_SUBSCRIBED }));
        await t.service.trialNotActivated('100', 7);
        const [, photo, extra] = t.bot.sendStoredPhoto.mock.calls[0];
        expect(photo.source).toMatch(/E-14\.jpg$/);
        expect(extra.caption).toContain(
            'Тестовый доступ на 7 дней по-прежнему доступен',
        );
        const buttons = extra.reply_markup.inline_keyboard.flat();
        expect(buttons[0].url).toBe(
            'https://t.me/endora_bot/app?startapp=tariffs',
        );
        expect(buttons[1].callback_data).toBe('notify:reminders:off');
    });

    it('opens the month part banner when tokens are issued', async () => {
        const t = setup();
        const createdAt = new Date('2026-11-01T00:00:00Z');
        t.prisma.tokenGrant.findFirst.mockResolvedValue({ createdAt });
        t.prisma.tokenGrant.findMany.mockResolvedValue([
            { issuedAt: createdAt, dueAt: createdAt },
            { issuedAt: new Date(), dueAt: new Date('2026-12-01T00:00:00Z') },
            { issuedAt: null, dueAt: new Date('2026-12-31T00:00:00Z') },
        ]);
        await t.service.tokensIssued('100', 500);
        const [, photo, extra] = t.bot.sendStoredPhoto.mock.calls[0];
        expect(photo.source).toMatch(/D-3-2\.jpg$/);
        expect(extra.caption).toContain('Следующее начисление: 31.12.2026');
    });

    describe('token balance', () => {
        it('warns once at 20% of the month share', async () => {
            const t = setup(user({ tokenLeft: 150 }));
            t.prisma.tokenGrant.findFirst
                .mockResolvedValueOnce({ amount: 1000 })
                .mockResolvedValueOnce(null);
            await t.service.checkTokenBalances();
            t.prisma.tokenGrant.findFirst.mockResolvedValue({ amount: 1000 });
            await t.service.checkTokenBalances();
            expect(t.bot.sendStoredPhoto).toHaveBeenCalledTimes(1);
            expect(t.bot.sendStoredPhoto.mock.calls[0][1].source).toMatch(
                /E-09\.jpg$/,
            );
        });

        it('says nothing above 20%', async () => {
            const t = setup(user({ tokenLeft: 201 }));
            t.prisma.tokenGrant.findFirst.mockResolvedValue({ amount: 1000 });
            await t.service.checkTokenBalances();
            expect(t.bot.sendStoredPhoto).not.toHaveBeenCalled();
        });

        it('tells once that tokens ran out, with the next part', async () => {
            const t = setup(user({ tokenLeft: 0 }));
            t.prisma.tokenGrant.findFirst
                .mockResolvedValueOnce({ amount: 1000 })
                .mockResolvedValueOnce({
                    amount: 1000,
                    dueAt: new Date('2027-01-30T00:00:00Z'),
                });
            await t.service.checkTokenBalances();
            await t.service.checkTokenBalances();
            expect(t.bot.sendStoredPhoto).toHaveBeenCalledTimes(1);
            const [, photo, extra] = t.bot.sendStoredPhoto.mock.calls[0];
            expect(photo.source).toMatch(/E-10\.jpg$/);
            expect(extra.caption).toContain('откроются 30.01.2027');
            // «Running low» will not follow an empty balance.
            expect(t.keys.has('tokens_low:100:2026-12-31T00:00:00.000Z')).toBe(
                true,
            );
        });

        it('only looks at people who spent recently and have nothing in flight', async () => {
            const t = setup();
            const now = new Date('2026-12-31T12:00:00Z');
            await t.service.checkTokenBalances(now);
            const where = t.prisma.user.findMany.mock.calls[0][0].where;
            expect(where.lastSpentAt).toEqual({
                gte: new Date('2026-12-31T11:00:00Z'),
                lte: new Date('2026-12-31T11:58:00Z'),
            });
            expect(where.aiGenerationJobs.none.status.in).toEqual([
                'PENDING',
                'PROCESSING',
            ]);
        });
    });

    it('tells about a USDT top-up with plain numbers', async () => {
        const t = setup();
        await t.service.paymentResults([
            {
                status: 'pending',
                partial: {
                    orderId: 'o',
                    telegramId: '100',
                    subscribeType: SubscribeType.LITE,
                    received: '3',
                    total: '37.010000',
                    network: 'USDT · TON',
                },
            },
        ]);
        const caption = t.bot.sendStoredPhoto.mock.calls[0][2].caption;
        expect(caption).toContain('поступило 3 USDT из 37.01 USDT');
        expect(caption).toContain('доплаты 34.01 USDT');
    });
});
