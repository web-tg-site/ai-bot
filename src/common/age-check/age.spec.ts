import { buildFailoverChain } from '@/common/services/ai/failover/model-failover.helpers';
import { AiToolId } from '@/common/services/ai/types';
import { ageOn, parseBirthDate } from './age';

describe('age check', () => {
    const now = new Date(Date.UTC(2026, 11, 28));

    it('parses real past dates only', () => {
        expect(parseBirthDate('1998-03-14', now)?.toISOString()).toBe(
            '1998-03-14T00:00:00.000Z',
        );
        expect(parseBirthDate('2001-02-30', now)).toBeNull();
        expect(parseBirthDate('14.03.1998', now)).toBeNull();
        expect(parseBirthDate('2027-01-01', now)).toBeNull();
        expect(parseBirthDate('1850-01-01', now)).toBeNull();
    });

    it('turns 18 on the birthday, not a day earlier', () => {
        expect(ageOn(parseBirthDate('2008-12-28', now)!, now)).toBe(18);
        expect(ageOn(parseBirthDate('2008-12-29', now)!, now)).toBe(17);
        expect(ageOn(parseBirthDate('2009-01-01', now)!, now)).toBe(17);
    });
});

describe('adult-only models', () => {
    it('are never picked as a failover target', () => {
        const chain = buildFailoverChain({
            failedToolId: AiToolId.NANO_BANANA,
            input: { prompt: 'cat' },
        });
        expect(chain.length).toBeGreaterThan(0);
        expect(chain).not.toContain(AiToolId.SEEDREAM);
    });
});
