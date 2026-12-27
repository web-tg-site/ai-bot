import { SubscribePlan } from '@/generated/prisma/enums';
import {
    currentTariffs,
    DEFAULT_TARIFFS,
    PAID_TYPES,
    PaidType,
    periodLabel,
    PLANS,
} from '@/common/tariffs/tariff-config';
import { formatRub } from '../utils/format-rub';

/**
 * Tariff buttons carry prices and periods in their text, and both change in
 * the CRM while old keyboards stay open in chats. So the text is matched on
 * every press instead of being registered at startup.
 */
export type TariffButton =
    | { kind: 'period'; plan: SubscribePlan }
    | { kind: 'tariff'; plan: SubscribePlan; type: PaidType }
    | { kind: 'stars'; plan: SubscribePlan; type: PaidType }
    /** A tariff button whose price or period is no longer offered. */
    | { kind: 'stale' };

const LANGS = ['ru', 'en'] as const;
const TARIFF_TEXT =
    /^(?:LITE|PRO|BUSINESS) (?:[\d ]+ ₽ \| [\d .]+ USDT \| )?[\d ]+ ⭐$/;
const STARS_TEXT = /^Stars [\d ]+ ⭐(?: · .+)?$/;

export function tariffButtonLabel(plan: SubscribePlan, type: PaidType) {
    const { rub, usdt, stars } = currentTariffs().tariffs[type].prices[plan];
    return `${type} ${formatRub(rub)} ₽ | ${formatRub(usdt)} USDT | ${formatRub(stars)} ⭐`;
}

/** Names the tariff and period: two tariffs may cost the same. */
export function starsButtonLabel(
    plan: SubscribePlan,
    type: PaidType,
    lang: 'ru' | 'en',
) {
    const { periods, tariffs } = currentTariffs();
    return `Stars ${formatRub(tariffs[type].prices[plan].stars)} ⭐ · ${type}, ${periodLabel(periods[plan], lang)}`;
}

export function parseTariffButton(
    text: string | undefined,
): TariffButton | null {
    if (!text) return null;
    const { periods, tariffs } = currentTariffs();

    for (const lang of LANGS) {
        const plan = PLANS.find((p) => periodLabel(periods[p], lang) === text);
        if (plan) return { kind: 'period', plan };
        if (
            PLANS.some(
                (p) => periodLabel(DEFAULT_TARIFFS.periods[p], lang) === text,
            )
        ) {
            return { kind: 'stale' };
        }
    }

    const isTariff = TARIFF_TEXT.test(text);
    if (!isTariff && !STARS_TEXT.test(text)) return null;

    const pairs = PLANS.flatMap((plan) =>
        PAID_TYPES.map((type) => ({ plan, type })),
    );
    const found = pairs.find(({ plan, type }) =>
        isTariff
            ? tariffButtonLabel(plan, type) === text
            : LANGS.some((lang) => starsButtonLabel(plan, type, lang) === text),
    );
    if (found) return { kind: isTariff ? 'tariff' : 'stars', ...found };

    if (!isTariff) {
        // "Stars 2 990 ⭐": keyboards sent before the label had the tariff name.
        const byPrice = pairs.filter(
            ({ plan, type }) =>
                `Stars ${formatRub(tariffs[type].prices[plan].stars)} ⭐` ===
                text,
        );
        if (byPrice.length === 1) return { kind: 'stars', ...byPrice[0] };
    }
    return { kind: 'stale' };
}
