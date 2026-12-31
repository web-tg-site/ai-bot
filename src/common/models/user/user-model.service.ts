import { PrismaService } from '@/common/services/prisma';
import { Prisma } from '@/generated/prisma/client';
import { Injectable } from '@nestjs/common';
import {
    SubscribeType,
    SubscribePlan,
    UserLanguage,
} from '@/generated/prisma/enums';
import {
    LONG_STANDING_ACTIVITY_DAYS,
    LongStandingActivityUsers,
    PAID_SUBSCRIPTION_TYPES,
    ProcessSubscriptionsEndingTodayResult,
    RunningOutSubscriptionUser,
    RunningOutSubscriptionUsers,
    UsersWithoutFreeSubscription,
} from './types';
import { getSubscriptionDurationDays } from '@/common/config';
import { type LockedTokens, tokenSchedule } from './token-schedule';

@Injectable()
export class UserModelService {
    constructor(private readonly prismaService: PrismaService) {}

    // Получения
    public async getUserByTelegramId(telegramId: string) {
        return await this.prismaService.user.findUnique({
            where: {
                telegramId,
            },
        });
    }

    public async getUsersWithLongStandingActivityWithoutSubscription(): Promise<LongStandingActivityUsers> {
        const twoDaysBounds = this.getDayBounds(
            LONG_STANDING_ACTIVITY_DAYS.two_days,
            'past',
        );
        const weekBounds = this.getDayBounds(
            LONG_STANDING_ACTIVITY_DAYS.week,
            'past',
        );
        const monthBounds = this.getDayBounds(
            LONG_STANDING_ACTIVITY_DAYS.month,
            'past',
        );

        const users = await this.prismaService.user.findMany({
            where: {
                OR: [
                    {
                        lastActivityAt: {
                            gte: twoDaysBounds.start,
                            lte: twoDaysBounds.end,
                        },
                    },
                    {
                        lastActivityAt: {
                            gte: weekBounds.start,
                            lte: weekBounds.end,
                        },
                    },
                    {
                        lastActivityAt: {
                            gte: monthBounds.start,
                            lte: monthBounds.end,
                        },
                    },
                ],
                subscribeType: SubscribeType.NOT_SUBSCRIBED,
                lastSubscriptionType: null,
            },
            select: {
                telegramId: true,
                lastActivityAt: true,
            },
        });

        return {
            2: users.filter((user) =>
                this.isDateWithinBounds(user.lastActivityAt, twoDaysBounds),
            ),
            7: users.filter((user) =>
                this.isDateWithinBounds(user.lastActivityAt, weekBounds),
            ),
            30: users.filter((user) =>
                this.isDateWithinBounds(user.lastActivityAt, monthBounds),
            ),
        };
    }

    public async getUsersWithoutFreeSubscription(): Promise<UsersWithoutFreeSubscription> {
        const twoDaysBounds = this.getDayBounds(
            LONG_STANDING_ACTIVITY_DAYS.two_days,
            'past',
        );
        const weekBounds = this.getDayBounds(
            LONG_STANDING_ACTIVITY_DAYS.week,
            'past',
        );

        const users = await this.prismaService.user.findMany({
            where: {
                OR: [
                    {
                        subscriptionEndsAt: {
                            gte: twoDaysBounds.start,
                            lte: twoDaysBounds.end,
                        },
                    },
                    {
                        subscriptionEndsAt: {
                            gte: weekBounds.start,
                            lte: weekBounds.end,
                        },
                    },
                ],
                lastSubscriptionType: SubscribeType.FREE,
                isSubscriptionActive: false,
                subscribeType: SubscribeType.NOT_SUBSCRIBED,
            },
            select: {
                telegramId: true,
                subscriptionEndsAt: true,
            },
        });

        return {
            2: users.filter((user) =>
                this.isDateWithinBounds(user.subscriptionEndsAt, twoDaysBounds),
            ),
            7: users.filter((user) =>
                this.isDateWithinBounds(user.subscriptionEndsAt, weekBounds),
            ),
        };
    }

    public async getUserWhoRunningOutSubscription(): Promise<RunningOutSubscriptionUsers> {
        const threeDaysBounds = this.getDayBounds(3, 'future');
        const dayBounds = this.getDayBounds(1, 'future');

        const users = await this.prismaService.user.findMany({
            where: {
                OR: [
                    {
                        subscriptionEndsAt: {
                            not: null,
                            gte: threeDaysBounds.start,
                            lte: threeDaysBounds.end,
                        },
                    },
                    {
                        subscriptionEndsAt: {
                            not: null,
                            gte: dayBounds.start,
                            lte: dayBounds.end,
                        },
                    },
                ],
                subscribeType: {
                    in: [...PAID_SUBSCRIPTION_TYPES],
                },
                isSubscriptionActive: true,
            },
            select: {
                telegramId: true,
                subscriptionEndsAt: true,
            },
        });

        return {
            3: users.filter((user): user is RunningOutSubscriptionUser =>
                this.isDateWithinBounds(
                    user.subscriptionEndsAt,
                    threeDaysBounds,
                ),
            ),
            1: users.filter((user): user is RunningOutSubscriptionUser =>
                this.isDateWithinBounds(user.subscriptionEndsAt, dayBounds),
            ),
        };
    }

    /** Trials that end tomorrow. */
    public async getTrialsEndingTomorrow(): Promise<{ telegramId: string }[]> {
        const bounds = this.getDayBounds(1, 'future');
        return this.prismaService.user.findMany({
            where: {
                subscribeType: SubscribeType.FREE,
                isSubscriptionActive: true,
                subscriptionEndsAt: { gte: bounds.start, lte: bounds.end },
            },
            select: { telegramId: true },
        });
    }

    public async processSubscriptionsEndingToday(): Promise<ProcessSubscriptionsEndingTodayResult> {
        const todayBounds = this.getDayBounds(0, 'future');

        const users = await this.prismaService.user.findMany({
            where: {
                subscriptionEndsAt: {
                    gte: todayBounds.start,
                    lte: todayBounds.end,
                },
            },
            include: {
                nextSubscription: true,
            },
        });

        const activatedNextSubUsers: ProcessSubscriptionsEndingTodayResult['activatedNextSubUsers'] =
            [];
        const deactivatedUsers: ProcessSubscriptionsEndingTodayResult['deactivatedUsers'] =
            [];

        const transactionOps = users.flatMap((user) => {
            if (user.nextSubscription) {
                const nextSub = user.nextSubscription;
                const now = new Date();
                const schedule = tokenSchedule(
                    nextSub.subType,
                    nextSub.subPlan,
                    now,
                );

                activatedNextSubUsers.push({
                    telegramId: user.telegramId,
                    subscribeType: nextSub.subType,
                    subscriptionEndsAt: nextSub.subscriptionEndsAt,
                });

                return [
                    this.prismaService.user.update({
                        where: { id: user.id },
                        data: {
                            subscribeType: nextSub.subType,
                            subscribePlan: nextSub.subPlan,
                            subscriptionStartsAt: now,
                            subscriptionEndsAt: nextSub.subscriptionEndsAt,
                            isSubscriptionActive: true,
                            lastSubscriptionType: user.subscribeType,
                            tokenLeft: schedule[0].amount,
                            lastTokenIssueAt: now,
                        },
                    }),
                    this.prismaService.tokenGrant.createMany({
                        data: schedule.map((grant) => ({
                            ...grant,
                            userId: user.id,
                        })),
                    }),
                    this.prismaService.nextSubscriptionOfUser.delete({
                        where: { userId: user.id },
                    }),
                ];
            }

            deactivatedUsers.push({
                telegramId: user.telegramId,
                subscribeType: user.subscribeType,
            });

            return [
                this.prismaService.user.update({
                    where: { id: user.id },
                    data: {
                        isSubscriptionActive: false,
                        subscribeType: SubscribeType.NOT_SUBSCRIBED,
                        subscriptionEndsAt: null,
                        lastSubscriptionType: user.subscribeType,
                        subscribePlan: null,
                        tokenLeft: 0,
                    },
                }),
                this.prismaService.tokenGrant.deleteMany({
                    where: { userId: user.id, issuedAt: null },
                }),
            ];
        });

        if (transactionOps.length > 0) {
            await this.prismaService.$transaction(transactionOps);
        }

        return { activatedNextSubUsers, deactivatedUsers };
    }

    /** The nearest locked share of tokens and everything locked in total. */
    public async getLockedTokens(userId: string): Promise<LockedTokens | null> {
        const grants = await this.prismaService.tokenGrant.findMany({
            where: { userId, issuedAt: null },
            orderBy: { dueAt: 'asc' },
            select: { amount: true, dueAt: true },
        });
        if (!grants.length) return null;
        return {
            nextAmount: grants[0].amount,
            nextAt: grants[0].dueAt,
            total: grants.reduce((sum, grant) => sum + grant.amount, 0),
        };
    }

    // Создания
    public async createUser(
        telegramId: string,
        telegramUsername?: string,
        language: UserLanguage = UserLanguage.RU,
    ) {
        await this.prismaService.user.create({
            data: {
                telegramId,
                telegramUsername,
                language,
            },
        });
    }

    // Обновления
    public async updateUserByTelegramId(
        telegramId: string,
        data: Prisma.UserUpdateInput,
    ) {
        await this.prismaService.user.update({
            where: {
                telegramId,
            },
            data,
        });
    }

    public async updateUserLastActivityAt(telegramId: string) {
        await this.prismaService.user.update({
            where: {
                telegramId,
            },
            data: {
                lastActivityAt: new Date(),
            },
        });
    }

    public async updateUserLanguage(
        telegramId: string,
        language: UserLanguage,
    ) {
        await this.prismaService.user.update({
            where: {
                telegramId,
            },
            data: {
                language,
            },
        });
    }

    public async updateAutoModelFailover(
        telegramId: string,
        autoModelFailover: boolean,
    ) {
        await this.prismaService.user.update({
            where: { telegramId },
            data: { autoModelFailover },
        });
    }

    public async updateUserToken(telegramId: string, token: number) {
        await this.prismaService.user.update({
            where: {
                telegramId,
            },
            data: {
                tokenLeft: token,
            },
        });
    }

    public async deductTokens(
        telegramId: string,
        amount: number,
    ): Promise<{ success: boolean; balance: number }> {
        const result = await this.prismaService.user.updateMany({
            where: {
                telegramId,
                tokenLeft: { gte: amount },
            },
            data: {
                tokenLeft: { decrement: amount },
                lastSpentAt: new Date(),
            },
        });

        if (result.count === 0) {
            const user = await this.getUserByTelegramId(telegramId);
            return { success: false, balance: user?.tokenLeft ?? 0 };
        }

        const user = await this.getUserByTelegramId(telegramId);
        return { success: true, balance: user?.tokenLeft ?? 0 };
    }

    public async creditTokens(
        telegramId: string,
        amount: number,
    ): Promise<{ success: boolean; balance: number }> {
        if (amount <= 0) {
            const user = await this.getUserByTelegramId(telegramId);
            return { success: true, balance: user?.tokenLeft ?? 0 };
        }

        await this.prismaService.user.update({
            where: { telegramId },
            data: {
                tokenLeft: { increment: amount },
            },
        });

        const user = await this.getUserByTelegramId(telegramId);
        return { success: true, balance: user?.tokenLeft ?? 0 };
    }

    /**
     * Unlocks every share due by the end of today. A share missed because the
     * bot was down is picked up by the next run, and none is issued twice.
     */
    public async issueDueTokens(): Promise<
        { telegramId: string; amount: number; tokenLeft: number }[]
    > {
        const due = await this.prismaService.tokenGrant.findMany({
            where: {
                issuedAt: null,
                dueAt: { lte: this.getDayBounds(0, 'future').end },
                user: { isSubscriptionActive: true },
            },
            orderBy: { dueAt: 'asc' },
            select: { id: true, userId: true, amount: true },
        });

        const issued = new Map<
            string,
            { telegramId: string; amount: number; tokenLeft: number }
        >();
        for (const grant of due) {
            const user = await this.prismaService.$transaction(async (tx) => {
                const now = new Date();
                const { count } = await tx.tokenGrant.updateMany({
                    where: { id: grant.id, issuedAt: null },
                    data: { issuedAt: now },
                });
                if (!count) return null;
                return tx.user.update({
                    where: { id: grant.userId },
                    data: {
                        tokenLeft: { increment: grant.amount },
                        lastTokenIssueAt: now,
                    },
                    select: { telegramId: true, tokenLeft: true },
                });
            });
            if (!user) continue;
            issued.set(grant.userId, {
                ...user,
                amount: (issued.get(grant.userId)?.amount ?? 0) + grant.amount,
            });
        }
        return [...issued.values()];
    }

    public async activatePaidSubscription(
        userId: string,
        subscribeType: SubscribeType,
        subscribePlan: SubscribePlan,
    ): Promise<{ subscriptionEndsAt: Date; extended: boolean }> {
        return this.prismaService.$transaction((tx) =>
            this.activatePaidSubscriptionInTransaction(
                tx,
                userId,
                subscribeType,
                subscribePlan,
            ),
        );
    }

    public async activatePaidSubscriptionInTransaction(
        tx: Prisma.TransactionClient,
        userId: string,
        subscribeType: SubscribeType,
        subscribePlan: SubscribePlan,
    ): Promise<{ subscriptionEndsAt: Date; extended: boolean }> {
        // Different orders/providers lock different payments but extend the same subscription.
        // Lock the shared user before reading expiry so concurrent extensions cannot overwrite it.
        await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
        const user = await tx.user.findUniqueOrThrow({
            where: { id: userId },
        });

        const now = new Date();
        const durationDays = getSubscriptionDurationDays(subscribePlan);
        const schedule = tokenSchedule(subscribeType, subscribePlan, now);

        const hasActiveSubscription =
            user.isSubscriptionActive &&
            user.subscriptionEndsAt &&
            user.subscriptionEndsAt > now;

        const subscriptionEndsAt = new Date(
            hasActiveSubscription ? user.subscriptionEndsAt! : now,
        );
        subscriptionEndsAt.setDate(subscriptionEndsAt.getDate() + durationDays);

        await tx.user.update({
            where: { id: userId },
            data: {
                subscribeType,
                subscribePlan,
                subscriptionStartsAt: hasActiveSubscription
                    ? (user.subscriptionStartsAt ?? now)
                    : now,
                subscriptionEndsAt,
                isSubscriptionActive: true,
                lastSubscriptionType: user.subscribeType,
                // Tokens bought earlier stay on the balance.
                tokenLeft: { increment: schedule[0].amount },
                lastTokenIssueAt: now,
            },
        });
        await tx.tokenGrant.createMany({
            data: schedule.map((grant) => ({ ...grant, userId })),
        });

        return { subscriptionEndsAt, extended: !!hasActiveSubscription };
    }

    // Хелперы
    private getDayBounds(daysOffset: number, direction: 'past' | 'future') {
        const targetDate = new Date();
        targetDate.setDate(
            targetDate.getDate() +
                (direction === 'past' ? -daysOffset : daysOffset),
        );

        const start = new Date(targetDate);
        start.setHours(0, 0, 0, 0);

        const end = new Date(targetDate);
        end.setHours(23, 59, 59, 999);

        return { start, end };
    }

    private isDateWithinBounds(
        date: Date | null,
        bounds: { start: Date; end: Date },
    ): date is Date {
        return !!date && date >= bounds.start && date <= bounds.end;
    }
}
