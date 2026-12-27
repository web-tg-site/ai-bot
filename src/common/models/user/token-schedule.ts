import { SubscribePlan, SubscribeType } from '@/generated/prisma/enums';
import {
    currentTariffs,
    monthlyShares,
    PaidType,
    PAID_TYPES,
} from '@/common/tariffs/tariff-config';

/** Monthly shares that are paid for but not available yet. */
export type LockedTokens = {
    nextAmount: number;
    nextAt: Date;
    total: number;
};

const isPaid = (type: SubscribeType): type is PaidType =>
    (PAID_TYPES as readonly SubscribeType[]).includes(type);

/**
 * Tokens of a bought period split by month: the first share is available at
 * once, each next one 30 days later (a month of a subscription is 30 days).
 */
export function tokenSchedule(
    type: SubscribeType,
    plan: SubscribePlan,
    from: Date,
) {
    if (!isPaid(type)) throw new Error(`Not a paid tariff: ${type}`);
    const { periods, tariffs } = currentTariffs();
    const shares = monthlyShares(
        tariffs[type].prices[plan].credits,
        periods[plan],
    );
    return shares.map((amount, month) => {
        const dueAt = new Date(from);
        dueAt.setDate(dueAt.getDate() + month * 30);
        return { amount, dueAt, issuedAt: month === 0 ? from : null };
    });
}
