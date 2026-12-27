import {
    BotErrorCode,
    classifyBotError,
    toUserFacingError,
    formatUserBotError,
    formatUserBotErrorMessage,
    stripTechnicalErrorDetails,
    isUserInputValidationError,
} from './bot-error.mapper';
import { ru } from '../i18n/locales/ru';
import { en } from '../i18n/locales/en';
import { isFailoverEligibleError } from '@/common/services/ai/failover/model-failover.helpers';

describe('bot-error.mapper', () => {
    describe('stripTechnicalErrorDetails', () => {
        it('removes request ID suffix', () => {
            expect(
                stripTechnicalErrorDetails('Some error\n\nID запроса: abc-123'),
            ).toBe('Some error');
        });

        it('returns original when no suffix', () => {
            expect(stripTechnicalErrorDetails('Some error')).toBe('Some error');
        });
    });

    describe('classifyBotError', () => {
        it('INSUFFICIENT_TOKENS', () => {
            expect(classifyBotError('INSUFFICIENT_TOKENS')).toBe(
                BotErrorCode.INSUFFICIENT_TOKENS,
            );
        });

        it.each([
            'Request timed out',
            'превысила максимальное время',
            'generation timed out',
        ])('TIMEOUT: %s', (msg) => {
            expect(classifyBotError(msg)).toBe(BotErrorCode.TIMEOUT);
        });

        it.each(['Не удалось отправить результат', 'delivery failed'])(
            'DELIVERY: %s',
            (msg) => {
                expect(classifyBotError(msg)).toBe(BotErrorCode.DELIVERY);
            },
        );

        it('POLL', () => {
            expect(
                classifyBotError('Не удалось проверить статус генерации'),
            ).toBe(BotErrorCode.POLL);
        });

        it.each([
            'OPENAI_API_KEY not configured',
            'Model not configured for this tool',
            'API_KEY is missing',
        ])('CONFIG: %s', (msg) => {
            expect(classifyBotError(msg)).toBe(BotErrorCode.CONFIG);
        });

        it.each([
            'PROHIBITED_CONTENT detected',
            'SEXUALLY_EXPLICIT content',
            'blocked the request due to safety',
            'blocked by content policy',
            'safety filter triggered',
            'moderation flagged',
            'HATE_SPEECH',
            'HARASSMENT',
            'DANGEROUS_CONTENT',
            'IMAGE_SAFETY violation',
            '400: Request blocked due to prohibited content policies. Please modify your request and try again.',
            'Request blocked due to prohibited content',
            'Kling task failed: Failure to pass the risk control system',
        ])('CONTENT_POLICY: %s', (msg) => {
            expect(classifyBotError(msg)).toBe(BotErrorCode.CONTENT_POLICY);
        });

        it.each([
            'Sharpii upstream error',
            'Topaz processing failed',
            'Higgsfield HTTP 500',
            'OpenRouter rate limit',
            'HeyGen generation failed',
            'BFL returned error',
            'Luma generation failed',
            'HTTP 500 internal',
            'provider returned error',
            'generation failed',
            'Insufficient credits',
            'Image generation failed',
            '402 API error occurred: {"httpMeta":{"response":{},"request":{}}}',
        ])('PROVIDER: %s', (msg) => {
            expect(classifyBotError(msg)).toBe(BotErrorCode.PROVIDER);
        });

        it.each([
            'No available capacity — please retry shortly',
            'Midjourney queue full',
            'provider overloaded',
        ])('CONFIG (capacity): %s', (msg) => {
            expect(classifyBotError(msg)).toBe(BotErrorCode.CONFIG);
        });

        it('UNKNOWN for unrecognized messages', () => {
            expect(classifyBotError('something weird happened')).toBe(
                BotErrorCode.UNKNOWN,
            );
        });

        it('strips technical details before classifying', () => {
            expect(
                classifyBotError('INSUFFICIENT_TOKENS\n\nID запроса: xyz'),
            ).toBe(BotErrorCode.INSUFFICIENT_TOKENS);
        });
    });

    describe('isUserInputValidationError / failover', () => {
        it.each([
            'Видео-референс должен быть от 3 до 10 секунд. Обрежьте клип и попробуйте снова.',
            'Видео-референс для Kling не больше 200 МБ',
            'Разрешение видео-референса должно быть от 700 до 2160 пикселей по стороне.',
            'С видео-референсом нужен промпт: опишите, какое видео сгенерировать.',
            'Kling принимает только одно видео-референс. Оставьте один клип.',
            'Kling Motion: загрузите фото персонажа',
            'Прикреплённый файл слишком большой. Максимум 20 МБ.',
            'Video duration must not exceed 10s. Shorten the clip and try again.',
            'Pose from photo: motion video must be under 10 seconds',
            'Image pixel is invalid',
            'Kling: Something went wrong when we tried to get the contents of the file.',
        ])('detects user input: %s', (msg) => {
            expect(isUserInputValidationError(msg)).toBe(true);
            expect(isFailoverEligibleError(msg)).toBe(false);
        });

        it('localizes Kling image/video read failures', () => {
            expect(toUserFacingError('Image pixel is invalid', ru)).toMatch(
                /прочитать фото/i,
            );
            expect(
                toUserFacingError(
                    'Something went wrong when we tried to get the contents of the file.',
                    ru,
                ),
            ).toMatch(/прочитать вложение|двух фото/i);
        });

        it('distinguishes audio decoding and face detection failures', () => {
            expect(toUserFacingError('AUDIO_DECODE_FAILED', ru)).toContain(
                'MP3',
            );
            expect(toUserFacingError('FACE_NOT_DETECTED', ru)).toContain(
                'лицо',
            );
        });

        it('localizes HeyGen invalid parameter and missing voice', () => {
            expect(
                toUserFacingError(
                    'Extra input are not permitted (invalid_parameter)',
                    ru,
                ),
            ).toMatch(/фото|лицо|голос|настройк/i);
            expect(toUserFacingError('voice_id is required', ru)).toMatch(
                /Выберите голос/i,
            );
        });

        it('localizes blurry / unreadable face photo errors', () => {
            expect(
                toUserFacingError('Photo is too blurry to detect face', ru),
            ).toMatch(/размыт|лицо|портрет/i);
            expect(toUserFacingError('No face detected in image', ru)).toMatch(
                /лицо|портрет/i,
            );
            expect(
                toUserFacingError(
                    'Не удалось разобрать лицо на фото. Нужен чёткий портрет анфас: без сильного размытия, с хорошим светом и хорошо видимым лицом. Также проверьте голос в настройках.',
                    ru,
                ),
            ).toMatch(/размыт|лицо|портрет/i);
        });

        it('localizes Kling Motion undefined worker failures', () => {
            const raw =
                'Kling: The input was rejected, Other undefined errors; please contact technical support.';
            expect(toUserFacingError(raw, ru)).toMatch(
                /не смог обработать видео движения/i,
            );
            expect(isUserInputValidationError(raw)).toBe(true);
            expect(isFailoverEligibleError(raw)).toBe(false);
        });

        it('localizes Kling Motion decode failures', () => {
            const raw = 'Kling: The input was rejected, Decode video failed.';
            expect(toUserFacingError(raw, ru)).toMatch(
                /открыть видео движения|MP4 или MOV/i,
            );
            expect(isUserInputValidationError(raw)).toBe(true);
            expect(isFailoverEligibleError(raw)).toBe(false);
        });

        it('localizes Kling Motion missing upper-body errors', () => {
            const raw =
                'Kling: The input was rejected, No complete upper body detected in the video; ensure the upper body is clearly visible.';
            expect(toUserFacingError(raw, ru)).toMatch(
                /верх тела|голову|плечи|торс/i,
            );
            expect(isUserInputValidationError(raw)).toBe(true);
            expect(isFailoverEligibleError(raw)).toBe(false);
        });

        it('localizes Apiframe / Midjourney Validation failed (long prompt)', () => {
            expect(toUserFacingError('Validation failed', ru)).toMatch(
                /Промпт слишком длинный/i,
            );
            expect(
                toUserFacingError(
                    'Validation failed: prompt: String must contain at most 2000 character(s)',
                    ru,
                ),
            ).toMatch(/Промпт слишком длинный/i);
            expect(toUserFacingError('Validation failed', en)).toMatch(
                /prompt is too long/i,
            );
            expect(isUserInputValidationError('Validation failed')).toBe(true);
            expect(isFailoverEligibleError('Validation failed')).toBe(false);
        });

        it('localizes Veo unsupported use-case JSON from Gemini', () => {
            const raw = JSON.stringify({
                error: {
                    code: 400,
                    message:
                        'Your use case is currently not supported. Please refer to Gemini API documentation for current model offering.',
                    status: 'INVALID_ARGUMENT',
                },
            });
            expect(toUserFacingError(raw, ru)).toMatch(/8 сек|двух фото/i);
            expect(isFailoverEligibleError(raw)).toBe(false);
        });

        it('localizes flaky Veo audio RAI filter', () => {
            const raw =
                'We encountered an issue with the audio for your prompt, which means we could not create your video. This can sometimes happen due to our safety filters or other processing issues. Please modify your request and try again.';
            expect(toUserFacingError(raw, ru)).toMatch(/фильтра звука|ложное/i);
            expect(isFailoverEligibleError(raw)).toBe(false);
        });

        it('localizes opaque Veo generation failed', () => {
            expect(toUserFacingError('Veo generation failed', ru)).toMatch(
                /Veo не смог|попробуйте ещё раз/i,
            );
            expect(isFailoverEligibleError('Veo generation failed')).toBe(
                false,
            );
        });

        it('keeps Russian user validation tips that mention the tool name', () => {
            const msg =
                'Фото для Kling должно быть не меньше 300×300 пикселей.';
            expect(toUserFacingError(msg, ru)).toBe(msg);
            expect(isFailoverEligibleError(msg)).toBe(false);
        });

        it.each([
            'Kling: generation failed',
            'HTTP 500 internal',
            'OpenRouter rate limit',
            'generation timed out',
            'Insufficient credits',
            'BFL returned error',
        ])('allows failover for provider outage: %s', (msg) => {
            expect(isUserInputValidationError(msg)).toBe(false);
            expect(isFailoverEligibleError(msg)).toBe(true);
        });

        it.each([
            'No available capacity — please retry shortly',
            'Midjourney queue full',
        ])('does not failover for capacity: %s', (msg) => {
            expect(isUserInputValidationError(msg)).toBe(false);
            expect(isFailoverEligibleError(msg)).toBe(false);
        });

        it.each([
            '400: Request blocked due to prohibited content policies. Please modify your request and try again.',
            'Request blocked due to prohibited content',
            'InputImageSensitiveContentDetected: The image may contain a real person (HTTP 400)',
            'Request rejected due to licensed character copyright (HTTP 400)',
        ])('does not failover for user/content 400: %s', (msg) => {
            expect(isFailoverEligibleError(msg)).toBe(false);
        });
    });

    describe('toUserFacingError', () => {
        it('returns insufficient tokens message', () => {
            expect(toUserFacingError('INSUFFICIENT_TOKENS', ru)).toBe(
                ru.aiResult.insufficientTokens,
            );
        });

        it('returns no subscription message', () => {
            expect(toUserFacingError('NO_SUBSCRIPTION', ru)).toBe(
                ru.aiResult.noSubscription,
            );
        });

        it('hides raw capacity errors behind the generic outage copy', () => {
            expect(
                toUserFacingError(
                    'No available capacity — please retry shortly',
                    ru,
                ),
            ).toBe(ru.aiResult.errorByCode[10]);
        });

        it('returns safety error for PROHIBITED_CONTENT', () => {
            expect(toUserFacingError('(PROHIBITED_CONTENT)', ru)).toBe(
                ru.aiResult.userErrors.prohibitedContent,
            );
        });

        it('returns safety error for SEXUALLY_EXPLICIT', () => {
            expect(toUserFacingError('(SEXUALLY_EXPLICIT)', ru)).toBe(
                ru.aiResult.userErrors.sexuallyExplicit,
            );
        });

        it('returns content policy error', () => {
            expect(toUserFacingError('blocked by content policy', ru)).toBe(
                ru.aiResult.userErrors.contentPolicy,
            );
        });

        it('maps English 400 prohibited-content block to Russian contentPolicy', () => {
            expect(
                toUserFacingError(
                    '400: Request blocked due to prohibited content policies. Please modify your request and try again.',
                    ru,
                ),
            ).toBe(ru.aiResult.userErrors.contentPolicy);
            expect(ru.aiResult.userErrors.contentPolicy).toBe(
                'Запрос заблокирован из-за правил о запрещённом контенте. Пожалуйста, измените свой запрос и попробуйте снова.',
            );
        });

        it('maps real-person blocks separately from franchise characters', () => {
            const result = toUserFacingError(
                'InputImageSensitiveContentDetected: The image may contain a real person (HTTP 400)',
                ru,
            );
            expect(result).toMatch(/реальных людей/i);
            expect(result).not.toMatch(/фильмов и игр/i);
            expect(
                isFailoverEligibleError(
                    'InputImageSensitiveContentDetected: The image may contain a real person (HTTP 400)',
                ),
            ).toBe(false);
        });

        it('maps franchise / licensed character blocks to film-game message', () => {
            const result = toUserFacingError(
                'Request rejected due to licensed character copyright (HTTP 400)',
                ru,
            );
            expect(result).toMatch(/фильмов и игр/i);
            expect(result).not.toMatch(/реальных людей/i);
        });

        it('maps Seedance generated-audio copyright blocks separately', () => {
            const result = toUserFacingError(
                'The request failed because the output audio may be related to copyright restrictions. Request id: 123',
                ru,
            );
            expect(result).toMatch(/сам добавил звук/i);
            expect(result).toMatch(/провайдер/i);
            expect(result).toMatch(/отклонил его/i);
            expect(result).toMatch(/ошибка провайдера/i);
            expect(result).not.toMatch(/фильмов и игр/i);
        });

        it('prefers real-person text when both likeness and IP keywords appear', () => {
            const result = toUserFacingError(
                'Rejected: real person likeness may violate intellectual property',
                ru,
            );
            expect(result).toMatch(/реальных людей/i);
        });

        it('returns generic safety for "blocked the request"', () => {
            expect(toUserFacingError('blocked the request', ru)).toBe(
                ru.aiResult.userErrors.safetyBlocked,
            );
        });

        it('returns rate limit error', () => {
            expect(toUserFacingError('rate limit exceeded', ru)).toBe(
                ru.aiResult.userErrors.rateLimit,
            );
        });

        it('returns generation failed error', () => {
            expect(toUserFacingError('generation failed', ru)).toBe(
                ru.aiResult.userErrors.generationFailed,
            );
        });

        it('does not leak provider names to user', () => {
            const result = toUserFacingError('Sharpii internal error', ru);
            expect(result).not.toContain('Sharpii');
        });

        it('does not leak Topaz', () => {
            const result = toUserFacingError('Topaz processing failed', ru);
            expect(result).not.toContain('Topaz');
        });

        it('does not leak OpenRouter', () => {
            const result = toUserFacingError('OpenRouter returned 500', ru);
            expect(result).not.toContain('OpenRouter');
        });

        it('does not leak BFL', () => {
            const result = toUserFacingError('BFL generation error', ru);
            expect(result).not.toContain('BFL');
        });

        it('does not leak Luma', () => {
            const result = toUserFacingError('Luma generation failed', ru);
            expect(result).not.toContain('Luma');
        });

        it('shows actionable Kling duration limit without brand name', () => {
            const result = toUserFacingError(
                'Kling: Video duration can not longer than 30.0s',
                ru,
            );
            expect(result).not.toContain('Kling');
            expect(result).toMatch(/30/);
            expect(result).toMatch(/длительность|видео/i);
            expect(result).not.toBe(
                ru.aiResult.errorByCode[BotErrorCode.PROVIDER],
            );
        });

        it('hides provider balance 402 from the user as generic provider error', () => {
            const result = toUserFacingError(
                '402 API error occurred: {"httpMeta":{"response":{},"request":{}}}',
                ru,
            );
            expect(result).toBe(ru.aiResult.errorByCode[BotErrorCode.PROVIDER]);
            expect(result).not.toMatch(/баланс|квот|402|Payment/i);
            expect(result).not.toMatch(/Проверьте описание/);
        });

        it('explains 10s limit for image orientation', () => {
            const result = toUserFacingError(
                'Kling: Video duration can not longer than 10.0s',
                ru,
            );
            expect(result).not.toContain('Kling');
            expect(result).toMatch(/10/);
            expect(result).toMatch(/Поза с фото|Поза из видео/i);
        });

        it('shows actionable duration detail for English locale', () => {
            const result = toUserFacingError(
                'Kling: Video duration can not longer than 30.0s',
                en,
            );
            expect(result).not.toContain('Kling');
            expect(result).toMatch(/30/);
            expect(result.toLowerCase()).toMatch(/duration|exceed/);
        });

        it('still hides opaque provider errors', () => {
            const result = toUserFacingError(
                'Kling: upstream task aborted',
                ru,
            );
            expect(result).not.toContain('Kling');
            expect(result).toBe(ru.aiResult.errorByCode[BotErrorCode.PROVIDER]);
        });

        it('localizes Railway Application failed to respond', () => {
            expect(toUserFacingError('Application failed to respond', ru)).toBe(
                ru.aiResult.errorByCode[BotErrorCode.CONFIG],
            );
        });

        it('passes through user-friendly Russian messages', () => {
            const msg =
                'Генерация заняла слишком много времени, попробуйте ещё раз';
            expect(toUserFacingError(msg, ru)).toBe(msg);
        });

        it('returns generic error for unknown English messages', () => {
            expect(toUserFacingError('AxiosError', ru)).toBe(
                ru.aiResult.errorByCode[BotErrorCode.UNKNOWN],
            );
        });

        it('never returns English "try again" dumps to RU users', () => {
            const result = toUserFacingError(
                'Something went wrong. Please try again later.',
                ru,
            );
            expect(result).toMatch(/[а-яА-ЯёЁ]/);
            expect(result).not.toMatch(/please try|something went wrong/i);
        });

        it('never returns English Midjourney dumps to RU users', () => {
            const result = toUserFacingError(
                'Midjourney: Job failed, please try again',
                ru,
            );
            expect(result).toMatch(/[а-яА-ЯёЁ]/);
            expect(result).not.toContain('Midjourney');
            expect(result).not.toMatch(/please try/i);
        });

        it('localizes English aspect-ratio tips for RU', () => {
            expect(
                toUserFacingError('Invalid aspect ratio for this model', ru),
            ).toMatch(/соотношение сторон/i);
        });

        it('localizes unknown English validation to a Russian tip', () => {
            const result = toUserFacingError(
                'Expected string, received null for field prompt',
                ru,
            );
            expect(result).toMatch(/[а-яА-ЯёЁ]/);
            expect(result).not.toMatch(/Expected string/i);
        });

        it('returns UNKNOWN code error for empty string', () => {
            expect(toUserFacingError('', ru)).toBe(
                ru.aiResult.errorByCode[BotErrorCode.UNKNOWN],
            );
        });
    });

    describe('formatUserBotError', () => {
        it('returns insufficientTokens directly for INSUFFICIENT_TOKENS', () => {
            const result = formatUserBotError(
                new Error('INSUFFICIENT_TOKENS'),
                ru,
            );
            expect(result).toBe(ru.aiResult.insufficientTokens);
        });

        it('wraps error with code for provider errors', () => {
            const result = formatUserBotError(
                new Error('Sharpii returned 500'),
                ru,
            );
            expect(result).toContain(`#${BotErrorCode.PROVIDER}`);
            expect(result).not.toContain('Sharpii');
        });

        it('handles string errors', () => {
            const result = formatUserBotError('some string error', ru);
            expect(result).toContain(`#${BotErrorCode.UNKNOWN}`);
        });

        it('handles non-error objects', () => {
            const result = formatUserBotError(42, ru);
            expect(result).toContain(`#${BotErrorCode.UNKNOWN}`);
        });
    });

    describe('formatUserBotErrorMessage', () => {
        it('delegates to formatUserBotError', () => {
            const result = formatUserBotErrorMessage('generation failed', ru);
            expect(result).toContain(`#${BotErrorCode.PROVIDER}`);
        });
    });
});
