import { SUB_PLAN_TO_COST } from '@/common/services/bot/records';
import { tokenSchedule } from '@/common/models/user/token-schedule';
import { getSubscriptionDurationDays } from '@/common/config';
import { ru } from '@/common/services/bot/i18n/locales/ru';
import { isMenuButton } from '@/common/services/bot/i18n/bot-actions';
import {
    parseTariffButton,
    starsButtonLabel,
    tariffButtonLabel,
} from '@/common/services/bot/i18n/tariff-buttons';
import {
    applyTariffs,
    DEFAULT_TARIFFS,
    PAID_TYPES,
    parseTariffConfig,
    periodLabel,
    PLANS,
    TariffConfig,
    tariffUsage,
} from './tariff-config';

const copy = () => structuredClone(DEFAULT_TARIFFS);

afterEach(() => applyTariffs(DEFAULT_TARIFFS));

describe('tariff config', () => {
    it('accepts its own defaults unchanged', () => {
        expect(parseTariffConfig(copy())).toEqual(DEFAULT_TARIFFS);
    });

    it.each<[string, (c: TariffConfig) => void, RegExp]>([
        [
            'a zero price',
            (c) => (c.tariffs.PRO.prices.YEARLY.rub = 0),
            /PRO, 1 год, рубли/,
        ],
        [
            'fractional tokens',
            (c) => (c.tariffs.LITE.prices.MONTHLY.credits = 10.5),
            /LITE, 1 месяц, токены/,
        ],
        [
            'an empty text',
            (c) => (c.tariffs.LITE.description.ru = '  '),
            /LITE, описание/,
        ],
        [
            'periods out of order',
            (c) => (c.periods.THREE_MONTHS = 6),
            /по возрастанию/,
        ],
        [
            'two periods with one price',
            (c) =>
                (c.tariffs.LITE.prices.YEARLY = c.tariffs.LITE.prices.MONTHLY),
            /одинаковая цена/,
        ],
    ])('rejects %s', (_, change, message) => {
        const config = copy();
        change(config);
        expect(() => parseTariffConfig(config)).toThrow(message);
    });

    it('keeps AI spend of START within 20% and LITE cheaper per token', () => {
        const start = DEFAULT_TARIFFS.tariffs.START.prices;
        const lite = DEFAULT_TARIFFS.tariffs.LITE.prices;
        for (const plan of PLANS) {
            // A token may cover $0.002 of provider cost.
            expect(
                (start[plan].credits * 0.002) / start[plan].usdt,
            ).toBeLessThanOrEqual(0.2);
            expect(start[plan].rub / start[plan].credits).toBeGreaterThan(
                lite[plan].rub / lite[plan].credits,
            );
        }
    });

    it('fills START from defaults in a config saved before it existed', () => {
        const old = copy() as unknown as { tariffs: Record<string, unknown> };
        delete old.tariffs.START;
        expect(parseTariffConfig(old).tariffs.START).toEqual(
            DEFAULT_TARIFFS.tariffs.START,
        );
    });

    it('rejects junk and drops unknown keys', () => {
        expect(() => parseTariffConfig(null)).toThrow();
        expect(parseTariffConfig({ ...copy(), extra: 1 })).toEqual(
            DEFAULT_TARIFFS,
        );
    });

    it('derives the card numbers exactly as they were written by hand', () => {
        expect(tariffUsage(3713)).toEqual({
            textRequests: 3713,
            images: 185,
            video: 49,
            audio: 92,
        });
        expect(tariffUsage(117939)).toEqual({
            textRequests: 117939,
            images: 5896,
            video: 1572,
            audio: 2948,
        });
    });

    it('declines period names', () => {
        expect(
            [1, 2, 5, 11, 12, 21, 24].map((m) => periodLabel(m, 'ru')),
        ).toEqual([
            '1 месяц',
            '2 месяца',
            '5 месяцев',
            '11 месяцев',
            '1 год',
            '21 месяц',
            '2 года',
        ]);
        expect(periodLabel(3, 'en')).toBe('3 months');
    });
});

describe('a price change in the CRM', () => {
    const oldTariff = 'LITE 2 990 ₽ | 37 USDT | 2 990 ⭐';

    beforeEach(() => {
        const config = copy();
        config.periods.YEARLY = 24;
        config.tariffs.LITE.description.ru = 'Новое <b> описание';
        config.tariffs.LITE.prices.MONTHLY = {
            rub: 3490,
            usdt: 42.5,
            stars: 3100,
            credits: 4000,
        };
        applyTariffs(parseTariffConfig(config));
    });

    it('reaches invoices, balances and terms at once', () => {
        expect(SUB_PLAN_TO_COST.MONTHLY.LITE).toMatchObject({
            rub: 3490,
            usdt: 42.5,
            stars: 3100,
        });
        expect(
            tokenSchedule('LITE', 'MONTHLY', new Date()).map((g) => g.amount),
        ).toEqual([4000]);
        expect(getSubscriptionDurationDays('YEARLY')).toBe(720);
    });

    it('reaches the bot texts, with the description escaped', () => {
        const text = ru.subs.subTextForSubType('LITE', 'MONTHLY');
        expect(text).toContain('AI-токены: 4 000');
        expect(text).toContain('Новое &lt;b&gt; описание');
        expect(Object.values(ru.records.subPlanToPeriod)).toContain('2 года');
    });

    it('treats buttons from old keyboards as outdated, not as prompts', () => {
        expect(parseTariffButton(oldTariff)).toEqual({ kind: 'stale' });
        expect(parseTariffButton('Stars 2 990 ⭐')).toEqual({ kind: 'stale' });
        expect(parseTariffButton('1 год')).toEqual({ kind: 'stale' });
        expect(isMenuButton(oldTariff)).toBe(true);
    });
});

describe('tariff buttons', () => {
    it('reads back every button it writes', () => {
        for (const plan of PLANS) {
            for (const lang of ['ru', 'en'] as const) {
                expect(
                    parseTariffButton(
                        periodLabel(DEFAULT_TARIFFS.periods[plan], lang),
                    ),
                ).toEqual({ kind: 'period', plan });
                for (const type of PAID_TYPES) {
                    expect(
                        parseTariffButton(starsButtonLabel(plan, type, lang)),
                    ).toEqual({ kind: 'stars', plan, type });
                }
            }
            for (const type of PAID_TYPES) {
                expect(
                    parseTariffButton(tariffButtonLabel(plan, type)),
                ).toEqual({ kind: 'tariff', plan, type });
            }
        }
    });

    it('still understands the old Stars button while the price holds', () => {
        expect(parseTariffButton('Stars 5 990 ⭐')).toEqual({
            kind: 'stars',
            plan: 'MONTHLY',
            type: 'PRO',
        });
    });

    it('leaves ordinary messages alone', () => {
        for (const text of [
            'PRO',
            'Напиши план на 3 месяца',
            '5 месяцев',
            '',
        ]) {
            expect(parseTariffButton(text)).toBeNull();
        }
    });
});
