import { sanitizeVoiceMeta } from './saved-voice-meta';

describe('sanitizeVoiceMeta', () => {
    it('keeps known short string fields only', () => {
        expect(
            sanitizeVoiceMeta({
                gender: ' female ',
                accent: 'american',
                previewUrl: 'https://x/p.mp3',
                junk: 'x',
                age: 42,
            }),
        ).toEqual({
            gender: 'female',
            accent: 'american',
            previewUrl: 'https://x/p.mp3',
        });
    });

    it('caps long values and returns null when nothing is left', () => {
        expect(sanitizeVoiceMeta({ description: 'a'.repeat(900) })).toEqual({
            description: 'a'.repeat(500),
        });
        expect(sanitizeVoiceMeta({ other: 'x' })).toBeNull();
        expect(sanitizeVoiceMeta(undefined)).toBeNull();
    });
});
