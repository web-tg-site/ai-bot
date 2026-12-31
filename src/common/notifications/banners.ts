import { SubscribeType } from '@/generated/prisma/enums';

/**
 * Banners of system messages, files in `common/public/bot-banners/`.
 * A banner never shows personal data, only numbers that every receiver of
 * the message shares: the tariff, its length, the month of a long tariff.
 */
const TARIFFS = ['START', 'LITE', 'PRO', 'BUSINESS'] as const;
const MONTHS = [1, 3, 6, 12] as const;

/** Event banners named after the message numbers of the approved list. */
export const EVENT_BANNER = {
    notCompleted: 'E-03',
    usdtPartial: 'E-04',
    ending3: 'E-05',
    ending1: 'E-06',
    ended: 'E-07',
    tokensLow: 'E-09',
    tokensOut: 'E-10',
    trialActivated: 'E-11',
    trialEnding: 'E-12',
    trialEnded: 'E-13',
    trialNotActivated: 'E-14',
    trialLapsed: 'E-15',
    promoApplied: 'N-16',
} as const;

export type EventBanner = keyof typeof EVENT_BANNER;

/**
 * A = tariff on (paid without a running subscription),
 * B = subscription extended (paid while one was running),
 * C = tariff paid in advance switched on.
 */
export function tariffBanner(
    set: 'A' | 'B' | 'C',
    type: SubscribeType,
    months: number,
): string | null {
    if (!(TARIFFS as readonly string[]).includes(type)) return null;
    if (!(MONTHS as readonly number[]).includes(months)) return null;
    return `${set}-${type}-${months}`;
}

/** Month `part` of `months` opened (2/3, 7/12...). The first comes with the payment. */
export function tokensBanner(months: number, part: number): string | null {
    if (![3, 6, 12].includes(months)) return null;
    if (!Number.isInteger(part) || part < 2 || part > months) return null;
    return `D-${months}-${part}`;
}

export const bannerFile = (banner: string) => `bot-banners/${banner}.jpg`;
