import { PromoKind } from '@/generated/prisma/enums';
import type {
    PromoKind as Kind,
    SubscribePlan,
    SubscribeType,
} from '@/generated/prisma/enums';
import {
    currentTariffs,
    PAID_TYPES,
    PaidType,
    periodLabel,
    PLANS,
} from '@/common/tariffs/tariff-config';

export type PromoOffer = {
    kind: Kind;
    value: number | null;
    subscribeType: SubscribeType | null;
    subscribePlan: SubscribePlan | null;
};
export type Price = { rub: number; usdt: number; stars: number };
export type PriceTable = Record<PaidType, Record<SubscribePlan, Price>>;

export const isDiscount = (kind: Kind) =>
    kind === PromoKind.PERCENT || kind === PromoKind.RUBLES;

export const isPaidType = (type: SubscribeType | null): type is PaidType =>
    (PAID_TYPES as readonly unknown[]).includes(type);

/** The discounted price, or null when the code does not fit this tariff. */
export function discounted(
    promo: PromoOffer,
    type: PaidType,
    plan: SubscribePlan,
): Price | null {
    if (!isDiscount(promo.kind) || !promo.value) return null;
    const { rub, usdt, stars } = currentTariffs().tariffs[type].prices[plan];
    const left =
        promo.kind === PromoKind.PERCENT
            ? Math.round((rub * (100 - promo.value)) / 100)
            : rub - promo.value;
    if (left < 1) return null;
    // Rubles off are the same share off in dollars and stars.
    const share =
        promo.kind === PromoKind.PERCENT
            ? (100 - promo.value) / 100
            : left / rub;
    // The epsilon keeps 50 * 0.8 = 40.00000001 from rounding up.
    const up = (amount: number) => Math.ceil(amount - 1e-6);
    return {
        rub: left,
        usdt: Math.max(1, up(usdt * share * 100)) / 100,
        stars: Math.max(1, up(stars * share)),
    };
}

/** List prices, with the discount where it applies. */
export function priceOf(
    promo: PromoOffer | null,
    type: PaidType,
    plan: SubscribePlan,
): Price {
    const { rub, usdt, stars } = currentTariffs().tariffs[type].prices[plan];
    return (promo && discounted(promo, type, plan)) ?? { rub, usdt, stars };
}

export const priceTable = (promo: PromoOffer | null): PriceTable =>
    Object.fromEntries(
        PAID_TYPES.map((type) => [
            type,
            Object.fromEntries(
                PLANS.map((plan) => [plan, priceOf(promo, type, plan)]),
            ),
        ]),
    ) as PriceTable;

const ruRules = new Intl.PluralRules('ru-RU');

function tokensLabel(amount: number, lang: 'ru' | 'en'): string {
    if (lang === 'en')
        return `${amount.toLocaleString('en-US')} ${amount === 1 ? 'token' : 'tokens'}`;
    const rule = ruRules.select(amount);
    const word =
        rule === 'one' ? 'токен' : rule === 'few' ? 'токена' : 'токенов';
    return `${amount.toLocaleString('ru-RU')} ${word}`;
}

/** "скидка 20%", "1 000 токенов", "тариф PRO на 3 месяца". */
export function offerLabel(promo: PromoOffer, lang: 'ru' | 'en'): string {
    const ru = lang === 'ru';
    const value = (promo.value ?? 0).toLocaleString(ru ? 'ru-RU' : 'en-US');
    switch (promo.kind) {
        case PromoKind.TOKENS:
            return tokensLabel(promo.value ?? 0, lang);
        case PromoKind.PERCENT:
            return ru ? `скидка ${value}%` : `${value}% off`;
        case PromoKind.RUBLES:
            return ru ? `скидка ${value} ₽` : `${value} ₽ off`;
        case PromoKind.TARIFF: {
            const period = periodLabel(
                currentTariffs().periods[promo.subscribePlan!],
                lang,
            );
            return ru
                ? `тариф ${promo.subscribeType} на ${period}`
                : `${promo.subscribeType} plan for ${period}`;
        }
    }
}

/** What to charge; `promoId` is absent when the discount does not apply. */
export function quote(
    promo: (PromoOffer & { id: string }) | null,
    type: PaidType,
    plan: SubscribePlan,
): Price & { promoId?: string } {
    const price = promo && discounted(promo, type, plan);
    return price ? { ...price, promoId: promo.id } : priceOf(null, type, plan);
}

export type AppliedPromo = {
    promo: PromoOffer & { id: string; code: string };
    /** Set when the code opened a tariff. */
    subscriptionEndsAt?: Date;
    /** Tokens were given, but spending them takes a subscription. */
    needsPlan?: boolean;
};

export function appliedText(applied: AppliedPromo, lang: 'ru' | 'en'): string {
    const { promo, subscriptionEndsAt, needsPlan } = applied;
    const ru = lang === 'ru';
    const label = offerLabel(promo, lang);
    if (isDiscount(promo.kind))
        return ru
            ? `Промокод ${promo.code}: ${label}. Цены уже пересчитаны.`
            : `Promo code ${promo.code}: ${label}. Prices are updated.`;
    if (promo.kind === PromoKind.TOKENS) {
        if (ru)
            return `Начислено ${label}.${needsPlan ? ' Чтобы их тратить, подключите тариф или тестовый доступ.' : ''}`;
        return `${label} added.${needsPlan ? ' Choose a plan or a trial to start using them.' : ''}`;
    }
    const until = subscriptionEndsAt?.toLocaleDateString(
        ru ? 'ru-RU' : 'en-GB',
        { timeZone: 'Europe/Moscow' },
    );
    return ru
        ? `Подключён ${label}. Действует до ${until}.`
        : `${label} is active until ${until}.`;
}
