import { AiToolId } from '@/common/services/ai/types/ai-tool-id.enum';
import { isFailoverEligibleError } from '@/common/services/ai/failover/model-failover.helpers';
import { en } from '../i18n/locales/en';
import { ru } from '../i18n/locales/ru';
import {
    BotErrorCode,
    classifyBotError,
    isUnexplainedProviderError,
    toStoredJobErrorText,
    toUserFacingError,
} from './bot-error.mapper';
import { generationErrorContext } from './provider-refusal';

const KLING_RISK = 'Kling: Failure to pass the risk control system';

describe('provider refusals', () => {
    it.each<[AiToolId, string, string, RegExp]>([
        [
            AiToolId.KLING,
            'Kling',
            'Kling [1301]: The request triggers the content security policy of the platform',
            /причину сервис не назвал/i,
        ],
        [
            AiToolId.KLING_MOTION,
            'Kling',
            KLING_RISK,
            /причину сервис не назвал/i,
        ],
        [
            AiToolId.SEEDANCE,
            'Seedance',
            'The request failed because the input image may contain real person. (InputImageSensitiveContentDetected.PrivacyInformation) (HTTP 400)',
            /реальный человек/i,
        ],
        [
            AiToolId.SEEDANCE,
            'Seedance',
            'The request failed because the output video may contain sensitive information. | OutputVideoSensitiveContentDetected',
            /причину сервис не назвал/i,
        ],
        [
            AiToolId.SEEDREAM,
            'Seedream',
            'The request failed because the output image may be related to copyright restrictions.',
            /авторские права/i,
        ],
        [
            AiToolId.VEO,
            'Veo',
            'Veo could not generate videos because the input image violates Vertex AI usage guidelines. Support codes: 29310472',
            /известный человек/i,
        ],
        [
            AiToolId.VEO,
            'Veo',
            "The prompt could not be submitted. This prompt contains words that violate Google's Responsible AI practices. Support codes: 17301594",
            /ребёнок/i,
        ],
        [
            AiToolId.NANO_BANANA,
            'Nano Banana',
            'Request blocked (SEXUALLY_EXPLICIT)',
            /откровенным/i,
        ],
        [
            AiToolId.HIGGSFIELD,
            'Higgsfield',
            'Higgsfield: content moderated (nsfw)',
            /причину сервис не назвал/i,
        ],
        [
            AiToolId.HEYGEN,
            'HeyGen',
            'Content was rejected (content_policy_violation)',
            /причину сервис не назвал/i,
        ],
        [
            AiToolId.HEYGEN,
            'HeyGen',
            'The avatar cannot be used (avatar_not_usable)',
            /аватар/i,
        ],
        [
            AiToolId.LUMA_RAY,
            'Luma Ray',
            'Prompt violated content guidelines (content_moderated)',
            /причину сервис не назвал/i,
        ],
        [AiToolId.FLUX, 'Flux', 'BFL: Request Moderated, Violence', /насилие/i],
        [
            AiToolId.GPT_IMAGES,
            'Sora',
            '400 Your request was rejected by the safety system. If you believe this is an error, contact us. safety_violations=[sexual].',
            /откровенным/i,
        ],
        [
            AiToolId.MIDJOURNEY,
            'Midjourney',
            'Provider returned an error: content policy violation',
            /причину сервис не назвал/i,
        ],
        [
            AiToolId.SUNO,
            'Suno',
            "Your tags contain an artist's name we don't reference",
            /имя артиста/i,
        ],
        [
            AiToolId.SUNO,
            'Suno',
            'Your lyrics contain copyrighted material.',
            /текст песни/i,
        ],
        [
            AiToolId.SUNO,
            'Suno',
            'Uploaded audio matches an existing work.',
            /совпадает с уже выпущенным/i,
        ],
        [
            AiToolId.ELEVENLABS_VOICE,
            'ElevenLabs',
            'The text violates our Terms of Service | content_against_policy',
            /причину сервис не назвал/i,
        ],
    ])('%s: names %s and the reason: %s', (toolId, name, raw, reason) => {
        const text = toUserFacingError(raw, ru, { toolId });
        expect(text).toContain(`Модерация ${name} отклонила запрос`);
        expect(text).toContain('не сбой Endora');
        expect(text).toContain('Что сделать:');
        expect(text).toMatch(reason);
        expect(classifyBotError(raw)).toBe(BotErrorCode.CONTENT_POLICY);
        expect(isFailoverEligibleError(raw)).toBe(false);
        expect(toUserFacingError(raw, en, { toolId })).not.toMatch(/[а-яё]/i);
    });

    it('explains a person swap as a likely deepfake refusal', () => {
        const context = generationErrorContext(AiToolId.KLING, {
            prompt: 'Замени человека с @video1 на человека с @image1',
            fileMimeTypes: ['image/jpeg', 'video/mp4'],
        });
        const text = toUserFacingError(KLING_RISK, ru, context);
        expect(text).toMatch(/Скорее всего, дело в замене человека/);
        expect(text).toMatch(/дипфейк/);
        expect(text).toMatch(/не менять человека/);
    });

    it('does not blame a swap without attachments or without a person', () => {
        const swapText = /замене человека/;
        expect(
            toUserFacingError(
                KLING_RISK,
                ru,
                generationErrorContext(AiToolId.KLING, {
                    prompt: 'Замени человека на робота',
                }),
            ),
        ).not.toMatch(swapText);
        expect(
            toUserFacingError(
                KLING_RISK,
                ru,
                generationErrorContext(AiToolId.KLING, {
                    prompt: 'Замени фон на пляж',
                    files: [{ mimeType: 'image/png' }],
                }),
            ),
        ).not.toMatch(swapText);
    });

    it('does not name a provider it does not know', () => {
        expect(toUserFacingError('blocked by content policy', ru)).toContain(
            'Модерация нейросети отклонила запрос',
        );
    });

    it('keeps the dedicated Seedance soundtrack tip', () => {
        expect(
            toUserFacingError(
                'The request failed because the output audio may be related to copyright restrictions. (OutputAudioSensitiveContentDetected.PolicyViolation) (HTTP 400)',
                ru,
                { toolId: AiToolId.SEEDANCE },
            ),
        ).toMatch(/сам добавил звук/i);
    });
});

describe('provider failures that are not refusals', () => {
    it.each([
        'Kling: generation failed',
        'Kling HTTP 500: request failed',
        'Kling [5000]: Internal server error',
    ])('says the request is not to blame: %s', (raw) => {
        const text = toUserFacingError(raw, ru, { toolId: AiToolId.KLING });
        expect(text).toMatch(/временный сбой Kling/);
        expect(text).not.toMatch(/Модерация/);
    });

    it('does not present our empty provider balance as an outage', () => {
        expect(
            toUserFacingError('Kling [1102]: Resource pack exhausted', ru, {
                toolId: AiToolId.KLING,
            }),
        ).toBe(ru.aiResult.errorByCode[BotErrorCode.PROVIDER]);
    });

    it('treats the parallel task limit as a queue', () => {
        expect(
            toUserFacingError(
                'Kling [1303]: parallel task over resource pack limit',
                ru,
            ),
        ).toBe(ru.aiResult.userErrors.rateLimit);
    });

    it.each<[string, RegExp]>([
        ['Prompt format error — please check your prompt', /двумя дефисами/],
        [
            'Unrecognized parameters — please check your prompt',
            /двумя дефисами/,
        ],
        ['No avatar matches the ID (avatar_not_found)', /другой аватар/],
        ['Voice is restricted (voice_not_usable)', /другой голос/],
        ['Audio is too long | audio_too_long', /слишком длинная/],
        ['Media could not be decoded (corrupt_input)', /прочитать вложение/],
        ['Gemini не вернул изображение', /без картинки/],
    ])('gives a tip for: %s', (raw, tip) => {
        expect(toUserFacingError(raw, ru)).toMatch(tip);
        expect(isUnexplainedProviderError(raw)).toBe(false);
    });

    it('marks rejections without a tip so that they reach the errors chat', () => {
        const raw = 'Kling: The input was rejected, unknown invalid value';
        expect(isUnexplainedProviderError(raw)).toBe(true);
        expect(toUserFacingError(raw, ru, { toolId: AiToolId.KLING })).toMatch(
            /^Kling не принимает запрос/,
        );
    });
});

describe('toStoredJobErrorText', () => {
    it.each([ru, en])('returns a saved text unchanged', (i18n) => {
        const saved = `${toUserFacingError(KLING_RISK, i18n, { toolId: AiToolId.KLING })}\n\n↩️ 820`;
        expect(toStoredJobErrorText(saved)).toBe(saved);
    });

    it('localizes raw texts from old jobs', () => {
        expect(toStoredJobErrorText('Sharpii generation failed')).toMatch(
            /[а-яё]/i,
        );
    });
});
