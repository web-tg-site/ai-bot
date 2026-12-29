import { createHash } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import { dayIncome, isPaidSub } from './hub-stats.service';
import { parseUsdRate } from './cbr-rates.service';
import { HubGuard } from './hub.guard';

describe('dayIncome', () => {
    it('counts rubles in kopecks', () => {
        expect(dayIncome({ rub: 1490, usdt: 0, stars: 0 }, null, null)).toBe(
            149000,
        );
    });
    it('converts USDT at the day rate', () => {
        expect(dayIncome({ rub: 0, usdt: 10, stars: 0 }, 80.5, null)).toBe(
            80500,
        );
    });
    it('is unknown when a currency has no rate', () => {
        expect(
            dayIncome({ rub: 100, usdt: 10, stars: 0 }, null, null),
        ).toBeNull();
        expect(dayIncome({ rub: 0, usdt: 0, stars: 50 }, 80, null)).toBeNull();
        expect(dayIncome({ rub: 0, usdt: 0, stars: 100 }, 80, 0.013)).toBe(
            10400,
        );
    });
    it('is zero on an empty day', () => {
        expect(dayIncome({ rub: 0, usdt: 0, stars: 0 }, null, null)).toBe(0);
    });
});

describe('isPaidSub', () => {
    const d = (s: string) => new Date(s);
    it('needs a payment after the last gift', () => {
        expect(isPaidSub({ lastPaid: null, lastGift: null })).toBe(false);
        expect(isPaidSub({ lastPaid: d('2026-12-01'), lastGift: null })).toBe(
            true,
        );
        expect(
            isPaidSub({ lastPaid: d('2026-11-01'), lastGift: d('2026-12-01') }),
        ).toBe(false);
        expect(
            isPaidSub({ lastPaid: d('2026-12-02'), lastGift: d('2026-12-01') }),
        ).toBe(true);
    });
});

describe('parseUsdRate', () => {
    it('reads USD from the CBR daily file', () => {
        const xml = `<ValCurs Date="29.12.2026"><Valute ID="R01060"><NumCode>051</NumCode><CharCode>AMD</CharCode><Nominal>100</Nominal><Value>20,1234</Value></Valute><Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>x</Name><Value>78,5012</Value><VunitRate>78,5012</VunitRate></Valute></ValCurs>`;
        expect(parseUsdRate(xml)).toBeCloseTo(78.5012);
        expect(parseUsdRate('<ValCurs/>')).toBeNull();
    });
});

describe('HubGuard', () => {
    const key = 'k'.repeat(43);
    const hash = createHash('sha256').update(key).digest('hex');
    const guard = (stored?: string) =>
        new HubGuard({ get: () => stored } as unknown as ConfigService);
    const ctx = (authorization?: string) =>
        ({
            switchToHttp: () => ({
                getRequest: () => ({ headers: { authorization } }),
            }),
        }) as unknown as ExecutionContext;

    it('lets the right key in', () => {
        expect(guard(hash).canActivate(ctx(`Bearer ${key}`))).toBe(true);
    });
    it('answers 401 otherwise', () => {
        expect(() => guard(hash).canActivate(ctx('Bearer nope'))).toThrow(
            UnauthorizedException,
        );
        expect(() => guard(hash).canActivate(ctx())).toThrow(
            UnauthorizedException,
        );
        expect(() =>
            guard(undefined).canActivate(ctx(`Bearer ${key}`)),
        ).toThrow(UnauthorizedException);
    });
});
