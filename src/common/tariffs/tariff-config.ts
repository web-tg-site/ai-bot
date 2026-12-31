import { SubscribePlan, SubscribeType } from '@/generated/prisma/enums';

export const PAID_TYPES = [
    SubscribeType.START,
    SubscribeType.LITE,
    SubscribeType.PRO,
    SubscribeType.BUSINESS,
] as const;
export type PaidType = (typeof PAID_TYPES)[number];

export const PLANS = [
    SubscribePlan.MONTHLY,
    SubscribePlan.THREE_MONTHS,
    SubscribePlan.SIX_MONTHS,
    SubscribePlan.YEARLY,
] as const;

export type TariffPrice = {
    rub: number;
    usdt: number;
    stars: number;
    credits: number;
};

export type TariffConfig = {
    /** Length of each period in months. */
    periods: Record<SubscribePlan, number>;
    tariffs: Record<
        PaidType,
        {
            description: { ru: string; en: string };
            prices: Record<SubscribePlan, TariffPrice>;
        }
    >;
};

export class TariffConfigError extends Error {}

const price = (rub: number, usdt: number, credits: number): TariffPrice => ({
    rub,
    usdt,
    stars: rub,
    credits,
});

export const DEFAULT_TARIFFS: TariffConfig = {
    periods: { MONTHLY: 1, THREE_MONTHS: 3, SIX_MONTHS: 6, YEARLY: 12 },
    tariffs: {
        // Entry tier (Maksim, 2026-12-31): a token costs a bit more than in
        // LITE (≈0.88 ₽ vs 0.81 ₽), so AI spend stays ≈18% of the price and
        // LITE stays the better deal.
        START: {
            description: {
                ru: 'Чтобы попробовать все нейросети и общаться в лёгком GPT почти без ограничений.',
                en: 'Try every AI model and chat with GPT Lite almost without limits.',
            },
            prices: {
                MONTHLY: price(790, 10, 900),
                THREE_MONTHS: price(2190, 27, 2494),
                SIX_MONTHS: price(3990, 49, 4544),
                YEARLY: price(6990, 87, 7961),
            },
        },
        LITE: {
            description: {
                ru: 'Подходит для знакомства с платформой и регулярного использования.',
                en: 'Great for getting started and regular use.',
            },
            prices: {
                MONTHLY: price(2990, 37, 3713),
                THREE_MONTHS: price(7990, 100, 9922),
                SIX_MONTHS: price(13990, 175, 17370),
                YEARLY: price(23990, 300, 29780),
            },
        },
        PRO: {
            description: {
                ru: 'Для активной работы с нейросетями, контентом и бизнес-задачами.',
                en: 'For active work with AI, content, and business tasks.',
            },
            prices: {
                MONTHLY: price(5990, 75, 7443),
                THREE_MONTHS: price(15990, 200, 19853),
                SIX_MONTHS: price(27990, 350, 34752),
                YEARLY: price(47990, 600, 59584),
            },
        },
        BUSINESS: {
            description: {
                ru: 'Максимальные возможности платформы для бизнеса, команд и профессионального использования.',
                en: 'Maximum platform capabilities for business, teams, and professional use.',
            },
            prices: {
                MONTHLY: price(11990, 150, 14901),
                THREE_MONTHS: price(31990, 400, 39723),
                SIX_MONTHS: price(54990, 690, 68276),
                YEARLY: price(94990, 1190, 117939),
            },
        },
    },
};

/** Splits a period's tokens into monthly shares; the remainder goes first. */
export function monthlyShares(credits: number, months: number): number[] {
    const share = Math.floor(credits / months);
    return Array.from({ length: months }, (_, month) =>
        month === 0 ? credits - share * (months - 1) : share,
    );
}

/** "Enough for" numbers on the tariff cards, derived from the token amount. */
export const tariffUsage = (credits: number) => ({
    textRequests: credits,
    images: Math.floor(credits / 20),
    video: Math.floor(credits / 75),
    audio: Math.floor(credits / 40),
});

const PLAN_NAME: Record<SubscribePlan, string> = {
    MONTHLY: 'первый период',
    THREE_MONTHS: 'второй период',
    SIX_MONTHS: 'третий период',
    YEARLY: 'четвёртый период',
};

function number(
    value: unknown,
    where: string,
    max: number,
    decimals = 0,
): number {
    const scale = 10 ** decimals;
    if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value <= 0 ||
        value > max ||
        Math.abs(Math.round(value * scale) - value * scale) > 1e-6
    ) {
        throw new TariffConfigError(
            `${where}: нужно ${decimals ? '' : 'целое '}число больше нуля и не больше ${max.toLocaleString('ru-RU')}`,
        );
    }
    return value;
}

function text(value: unknown, where: string): string {
    const clean =
        typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    if (!clean || clean.length > 200) {
        throw new TariffConfigError(`${where}: от 1 до 200 символов`);
    }
    return clean;
}

type Loose = Record<string, unknown> | undefined;

/** Builds a clean config out of unknown JSON, or explains what is wrong. */
export function parseTariffConfig(input: unknown): TariffConfig {
    const root = (input ?? {}) as Loose;
    const rawPeriods = root?.periods as Loose;
    const rawTariffs = root?.tariffs as Loose;

    const periods = {} as TariffConfig['periods'];
    let previous = 0;
    for (const plan of PLANS) {
        const months = number(
            rawPeriods?.[plan],
            `Срок, ${PLAN_NAME[plan]}`,
            36,
        );
        if (months <= previous) {
            throw new TariffConfigError(
                'Сроки должны идти по возрастанию и не повторяться',
            );
        }
        previous = months;
        periods[plan] = months;
    }

    const tariffs = {} as TariffConfig['tariffs'];
    for (const type of PAID_TYPES) {
        // A tariff saved before it existed (START, 2026-12-31) starts
        // from its defaults instead of breaking the whole config.
        const raw = (rawTariffs?.[type] ??
            DEFAULT_TARIFFS.tariffs[type]) as Loose;
        const rawDescription = raw?.description as Loose;
        const rawPrices = raw?.prices as Loose;
        const prices = {} as Record<SubscribePlan, TariffPrice>;
        const seen = new Set<string>();
        for (const plan of PLANS) {
            const cell = rawPrices?.[plan] as Loose;
            const where = `${type}, ${periodLabel(periods[plan], 'ru')}`;
            const next = {
                rub: number(cell?.rub, `${where}, рубли`, 1_000_000),
                usdt: number(cell?.usdt, `${where}, USDT`, 20_000, 2),
                stars: number(cell?.stars, `${where}, звёзды`, 1_000_000),
                credits: number(cell?.credits, `${where}, токены`, 10_000_000),
            };
            // The bot tells the period from the price written on the button.
            const button = `${next.rub} ${next.usdt} ${next.stars}`;
            if (seen.has(button)) {
                throw new TariffConfigError(
                    `${type}: у двух сроков одинаковая цена`,
                );
            }
            seen.add(button);
            prices[plan] = next;
        }
        tariffs[type] = {
            description: {
                ru: text(rawDescription?.ru, `${type}, описание`),
                en: text(rawDescription?.en, `${type}, описание на английском`),
            },
            prices,
        };
    }
    return { periods, tariffs };
}

/** "1 месяц", "3 месяца", "1 год", "2 years". */
export function periodLabel(months: number, lang: 'ru' | 'en'): string {
    const inYears = months % 12 === 0;
    const count = inYears ? months / 12 : months;
    if (lang === 'en') {
        return `${count} ${inYears ? 'year' : 'month'}${count === 1 ? '' : 's'}`;
    }
    const [one, few, many] = inYears
        ? ['год', 'года', 'лет']
        : ['месяц', 'месяца', 'месяцев'];
    const tail = count % 100;
    if (tail % 10 === 1 && tail !== 11) return `${count} ${one}`;
    if (tail % 10 >= 2 && tail % 10 <= 4 && (tail < 12 || tail > 14)) {
        return `${count} ${few}`;
    }
    return `${count} ${many}`;
}

// ── the tariffs in force ─────────────────────────────────────────────

let current: TariffConfig = DEFAULT_TARIFFS;

export const currentTariffs = (): TariffConfig => current;

/** Only TariffsService calls this: after a load or a save in the CRM. */
export function applyTariffs(config: TariffConfig): void {
    current = config;
}

/**
 * A record whose values are computed on every read. Prices, tokens and texts
 * built on it follow the CRM at once, so do not copy them at startup.
 */
export function liveRecord<K extends string, V>(
    keys: readonly K[],
    read: (key: K) => V,
): Readonly<Record<K, V>> {
    const record = {} as Record<K, V>;
    for (const key of keys) {
        Object.defineProperty(record, key, {
            enumerable: true,
            get: () => read(key),
        });
    }
    return record;
}
