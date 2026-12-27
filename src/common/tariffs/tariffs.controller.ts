import { Controller, Get, Header } from '@nestjs/common';
import { TOKENS_NUMBER_BY_SUB_NAME } from '@/common/config';
import {
    currentTariffs,
    PAID_TYPES,
    PLANS,
    tariffUsage,
} from './tariff-config';

/** Public price list for the site and the mini app. */
@Controller('api/tariffs')
export class TariffsController {
    @Get()
    @Header('Cache-Control', 'no-store')
    list() {
        const { periods, tariffs } = currentTariffs();
        return {
            trialCredits: TOKENS_NUMBER_BY_SUB_NAME.FREE,
            periods: PLANS.map((plan) => ({ plan, months: periods[plan] })),
            tariffs: PAID_TYPES.map((type) => ({
                type,
                description: tariffs[type].description,
                prices: Object.fromEntries(
                    PLANS.map((plan) => {
                        const price = tariffs[type].prices[plan];
                        return [
                            plan,
                            { ...price, usage: tariffUsage(price.credits) },
                        ];
                    }),
                ),
            })),
        };
    }
}
