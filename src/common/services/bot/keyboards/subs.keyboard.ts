import { SubscribePlan, UserLanguage } from '@/generated/prisma/enums';
import { Markup } from 'telegraf';
import { PAID_TYPES, PaidType, PLANS } from '@/common/tariffs/tariff-config';
import type { PromoOffer } from '@/common/promo/promo-price';
import { I18nBundle } from '../i18n';
import { starsButtonLabel, tariffButtonLabel } from '../i18n/tariff-buttons';

export const getChooseSubKeyboard = (i18n: I18nBundle) => {
    const periods = PLANS.map((plan) => i18n.records.subPlanToPeriod[plan]);

    return Markup.keyboard([
        periods,
        [i18n.buttons.promo],
        [i18n.buttons.back],
    ]).resize();
};

export const getSubsPlansKeyboard = (
    i18n: I18nBundle,
    plan: SubscribePlan,
    promo: PromoOffer | null = null,
) =>
    Markup.keyboard([
        ...PAID_TYPES.map((type) => [tariffButtonLabel(plan, type, promo)]),
        [i18n.buttons.back],
    ]).resize();

export const getSubsTypesKeyboard = (
    i18n: I18nBundle,
    plan: SubscribePlan,
    type: PaidType,
    promo: PromoOffer | null = null,
) =>
    Markup.keyboard([
        [
            starsButtonLabel(
                plan,
                type,
                i18n.lang === UserLanguage.EN ? 'en' : 'ru',
                promo,
            ),
        ],
        [i18n.buttons.back],
    ]).resize();
