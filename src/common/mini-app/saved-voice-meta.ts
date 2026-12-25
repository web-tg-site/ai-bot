export const SAVED_VOICE_PROVIDER = 'elevenlabs';
export const SAVED_VOICES_LIMIT = 50;
const SAVED_VOICE_META_KEYS = [
    'gender',
    'accent',
    'age',
    'useCase',
    'description',
    'previewUrl',
    'category',
] as const;

/** Keep only short known string fields so the client can not store blobs. */
export function sanitizeVoiceMeta(
    meta: Record<string, unknown> | undefined,
): Record<string, string> | null {
    if (!meta) return null;
    const out: Record<string, string> = {};
    for (const key of SAVED_VOICE_META_KEYS) {
        const value = meta[key];
        if (typeof value === 'string' && value.trim()) {
            out[key] = value.trim().slice(0, 500);
        }
    }
    return Object.keys(out).length ? out : null;
}
