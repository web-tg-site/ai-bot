import {
    PromoKind,
    SubscribePlan,
    SubscribeType,
} from '@/generated/prisma/enums';
import {
    currentTariffs,
    PAID_TYPES,
    PLANS,
} from '@/common/tariffs/tariff-config';
import {
    parseTariffButton,
    starsButtonLabel,
    tariffButtonLabel,
} from '@/common/services/bot/i18n/tariff-buttons';
import { discounted, quote } from './promo-price';

const offer = (kind: PromoKind, value: number) => ({
    id: 'promo',
    kind,
    value,
    subscribeType: null,
    subscribePlan: null,
});
const { LITE } = SubscribeType;
const { MONTHLY } = SubscribePlan;
const list = currentTariffs().tariffs[LITE].prices[MONTHLY];

describe('promo prices', () => {
    it('takes the same share off every currency', () => {
        expect(discounted(offer(PromoKind.PERCENT, 50), LITE, MONTHLY)).toEqual(
            {
                rub: list.rub / 2,
                usdt: list.usdt / 2,
                stars: list.stars / 2,
            },
        );
        const off = discounted(offer(PromoKind.RUBLES, 500), LITE, MONTHLY)!;
        expect(off.rub).toBe(list.rub - 500);
        expect(off.stars).toBe(list.stars - 500);
        expect(off.usdt).toBeCloseTo((list.usdt * off.rub) / list.rub, 1);
    });

    it('charges the list price, without the code, when it does not fit', () => {
        const { rub, usdt, stars } = list;
        const promo = offer(PromoKind.RUBLES, rub);
        expect(quote(promo, LITE, MONTHLY)).toEqual({ rub, usdt, stars });
        expect(quote(offer(PromoKind.TOKENS, 100), LITE, MONTHLY)).toEqual({
            rub,
            usdt,
            stars,
        });
    });

    it('never asks for less than one star or cent', () => {
        for (const type of PAID_TYPES)
            for (const plan of PLANS)
                for (let percent = 1; percent <= 99; percent++) {
                    const price = discounted(
                        offer(PromoKind.PERCENT, percent),
                        type,
                        plan,
                    )!;
                    expect(price.rub).toBeGreaterThanOrEqual(1);
                    expect(Number.isInteger(price.stars)).toBe(true);
                    expect(price.stars).toBeGreaterThanOrEqual(1);
                    expect(price.usdt).toBeGreaterThanOrEqual(0.01);
                    expect(String(price.usdt)).toMatch(/^\d+(\.\d{1,2})?$/);
                }
    });

    it('recognizes bot buttons with and without the discount', () => {
        const promo = offer(PromoKind.PERCENT, 20);
        for (const type of PAID_TYPES)
            for (const plan of PLANS) {
                for (const label of [
                    tariffButtonLabel(plan, type),
                    tariffButtonLabel(plan, type, promo),
                ])
                    expect(parseTariffButton(label, promo)).toEqual({
                        kind: 'tariff',
                        plan,
                        type,
                    });
                // The code is gone: the old price must not be offered.
                expect(
                    parseTariffButton(
                        starsButtonLabel(plan, type, 'ru', promo),
                    ),
                ).toEqual({ kind: 'stale' });
            }
    });
});
