import { Controller, Get, Header } from '@nestjs/common';
import { TRIAL_TOKENS } from '@/common/config';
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
            trialCredits: TRIAL_TOKENS,
            periods: PLANS.map((plan) => ({ plan, months: periods[plan] })),
            tariffs: PAID_TYPES.map((type) => ({
                type,
                description: tariffs[type].description,
                prices: Object.fromEntries(
                    PLANS.map((plan) => {
                        const price = tariffs[type].prices[plan];
                        return [
                            plan,
                            {
                                ...price,
                                // What unlocks every month of the period.
                                monthlyCredits: Math.floor(
                                    price.credits / periods[plan],
                                ),
                                usage: tariffUsage(price.credits),
                            },
                        ];
                    }),
                ),
            })),
        };
    }
}
