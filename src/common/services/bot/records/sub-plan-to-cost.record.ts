import { SubscribePlan, SubscribeType } from '@/generated/prisma/enums';
import { currentTariffs, liveRecord } from '@/common/tariffs/tariff-config';

type SubCost = { rub: number; usdt: number; stars: number };

const FREE: SubCost = { rub: 0, usdt: 0, stars: 0 };

/** Always the prices saved in the CRM. */
export const SUB_PLAN_TO_COST = liveRecord(
    Object.values(SubscribePlan),
    (plan) =>
        liveRecord(
            Object.values(SubscribeType),
            (type): SubCost =>
                type === SubscribeType.FREE ||
                type === SubscribeType.NOT_SUBSCRIBED
                    ? FREE
                    : currentTariffs().tariffs[type].prices[plan],
        ),
);
