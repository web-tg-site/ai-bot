import { statsRange } from './admin-stats.service';

describe('statsRange', () => {
    // 01:30 on Dec 27 in Moscow, still Dec 26 in UTC.
    const now = Date.parse('2026-12-26T22:30:00Z');

    it('covers whole Moscow days, both ends included', () => {
        const range = statsRange('2026-11-01', '2026-11-30', now);
        expect(range.start.toISOString()).toBe('2026-10-31T21:00:00.000Z');
        expect(range.end.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    });

    it('defaults to the last 30 days by Moscow time', () => {
        expect(statsRange(undefined, undefined, now)).toMatchObject({
            from: '2026-11-28',
            to: '2026-12-27',
        });
        expect(statsRange('2026-02-31', 'x', now)).toMatchObject({
            from: '2026-11-28',
        });
    });

    it('never goes into the future or backwards', () => {
        expect(statsRange('2027-05-01', '2027-06-01', now)).toMatchObject({
            from: '2026-12-27',
            to: '2026-12-27',
        });
    });
});
