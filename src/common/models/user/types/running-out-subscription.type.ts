import { PAID_TYPES } from '@/common/tariffs/tariff-config';

export type RunningOutSubscriptionDays = 3 | 1;

export type RunningOutSubscriptionUser = {
    telegramId: string;
    subscriptionEndsAt: Date;
};

export const PAID_SUBSCRIPTION_TYPES = PAID_TYPES;

export type RunningOutSubscriptionUsers = Record<
    RunningOutSubscriptionDays,
    RunningOutSubscriptionUser[]
>;
