import type { PrismaService } from '@/common/services/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { ru } from '@/common/services/bot/i18n/locales/ru';
import { monthlyShares } from '@/common/tariffs/tariff-config';
import { tokenSchedule } from './token-schedule';
import { UserModelService } from './user-model.service';

const DAY = 24 * 60 * 60 * 1000;

describe('monthly token shares', () => {
    it.each([
        [9922, 3, [3308, 3307, 3307]],
        [3713, 1, [3713]],
        [2, 3, [2, 0, 0]],
    ])('splits %i tokens over %i months', (credits, months, shares) => {
        expect(monthlyShares(credits, months)).toEqual(shares);
    });

    it('opens the first share at once and the rest every 30 days', () => {
        const from = new Date('2027-01-01T12:00:00Z');
        const schedule = tokenSchedule('LITE', 'YEARLY', from);
        expect(schedule).toHaveLength(12);
        expect(schedule.reduce((sum, g) => sum + g.amount, 0)).toBe(29780);
        expect(schedule[0]).toMatchObject({ dueAt: from, issuedAt: from });
        schedule.slice(1).forEach((grant, i) => {
            expect(grant.issuedAt).toBeNull();
            expect(+grant.dueAt - +from).toBe((i + 1) * 30 * DAY);
        });
    });

    it('adds a purchase to the balance instead of replacing it', async () => {
        const update = jest.fn();
        const createMany = jest.fn();
        const tx = {
            $queryRaw: jest.fn(),
            user: {
                findUniqueOrThrow: () =>
                    Promise.resolve({ id: 'u', isSubscriptionActive: false }),
                update,
            },
            tokenGrant: { createMany },
        } as unknown as Prisma.TransactionClient;
        await new UserModelService(
            {} as PrismaService,
        ).activatePaidSubscriptionInTransaction(
            tx,
            'u',
            'LITE',
            'THREE_MONTHS',
        );
        expect(update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    tokenLeft: { increment: 3308 },
                }) as unknown,
            }),
        );
        const [[{ data }]] = createMany.mock.calls as [
            [{ data: Array<{ userId: string; amount: number }> }],
        ];
        expect(data.map((g) => [g.userId, g.amount])).toEqual([
            ['u', 3308],
            ['u', 3307],
            ['u', 3307],
        ]);
    });

    it('tells the client what unlocks and when', () => {
        const locked = {
            nextAmount: 3307,
            nextAt: new Date('2027-01-26T12:00:00Z'),
            total: 6614,
        };
        expect(ru.subs.subTextForSubType('LITE', 'THREE_MONTHS')).toMatch(
            /9.922, по 3.307 в месяц/,
        );
        expect(ru.subs.subTextForSubType('LITE', 'MONTHLY')).not.toContain(
            'в месяц',
        );
        expect(ru.aiResult.insufficientTokensLocked(locked)).toMatch(/3.307/);
        expect(ru.aiResult.mySubscription('LITE', 5, null, locked)).toContain(
            'откроются',
        );
        expect(ru.aiResult.mySubscription('LITE', 5, null)).not.toContain(
            'откроются',
        );
    });
});
