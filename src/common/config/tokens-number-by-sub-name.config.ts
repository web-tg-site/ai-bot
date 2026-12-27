import { SubscribeType } from '@/generated/prisma/enums';
import { currentTariffs, liveRecord } from '@/common/tariffs/tariff-config';

/**
 * Tokens put on the balance on activation and then every month: the amount of
 * the tariff's shortest period, as set in the CRM.
 */
export const TOKENS_NUMBER_BY_SUB_NAME = liveRecord(
    Object.values(SubscribeType),
    (type): number => {
        if (type === SubscribeType.FREE) return 309;
        if (type === SubscribeType.NOT_SUBSCRIBED) return 0;
        return currentTariffs().tariffs[type].prices.MONTHLY.credits;
    },
);
