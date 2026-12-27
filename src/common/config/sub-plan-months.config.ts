import { SubscribePlan } from '@/generated/prisma/enums';
import { currentTariffs } from '@/common/tariffs/tariff-config';

export function getSubscriptionDurationDays(plan: SubscribePlan): number {
    return currentTariffs().periods[plan] * 30;
}
