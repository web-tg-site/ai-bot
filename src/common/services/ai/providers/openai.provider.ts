import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import OpenAI, { APIError, toFile } from 'openai';
import {
    AiFileInput,
    AiGenerationInput,
    AiGenerationResult,
    AiToolId,
} from '../types';
import { getToolById } from '@/common/config/ai-tools.registry';
import {
    GPT_CHAT_MODEL,
    GPT_LITE_CHAT_MODEL,
    gptChatCostUsd,
    usdToTokens,
} from '@/common/config/chat-pricing.config';
import { extractVideoForGpt } from '@/common/utils/extract-video-for-gpt';
import {
    isAudioMedia,
    isImageMedia,
    isVideoMedia,
} from '@/common/utils/media-kind';
import {
    fallbackDocumentName,
    guessDocumentMime,
    isOpenAiBinaryDocument,
} from '@/common/utils/document-file.util';
import { compressReferenceImage } from '@/common/utils/compress-reference-image';
import { extractOfficeContent } from '@/common/utils/extract-office-text.util';
import {
    attachmentMentionSystemHint,
    formatAttachmentMention,
    getAttachmentMentionIndex1,
    getAttachmentMentionKind,
} from '@/common/services/bot/utils/image-references';
import { OpenRouterProvider } from './openrouter.provider';

const GPT_IMAGE_MODEL = 'gpt-image-2.6-sunburst';
const TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const PORTRAIT_ASPECT_RATIOS = new Set(['4:5', '3:4', '2:3', '9:16']);
const IMAGE_QUALITIES = ['auto', 'low', 'medium', 'high'] as const;
/** Keep identity stable on images.edit follow-ups (OpenAI has no multi-turn). */
const GPT_IMAGE_EDIT_PRESERVE =
    'Keep the exact same subjects, faces, identity, pose, composition and background. Change only what the user explicitly asks.';

type GptImageQuality = (typeof IMAGE_QUALITIES)[number];
type GptImageSize = '1024x1024' | '1536x1024' | '1024x1536';

type InputTextPart = { type: 'input_text'; text: string };
type InputImagePart = {
    type: 'input_image';
    image_url: string;
    detail: 'auto';
};
type InputFilePart = {
    type: 'input_file';
    filename: string;
    file_data: string;
};
type InputPart = InputTextPart | InputImagePart | InputFilePart;

type EasyMessage = {
    role: 'user' | 'assistant';
    content: string | InputPart[];
};

@Injectable()
export class OpenAiProvider {
    private readonly apiKey: string;
    private readonly client: OpenAI | null;

    constructor(
        configService: ConfigService,
        private readonly openRouterProvider: OpenRouterProvider,
        @InjectPinoLogger(OpenAiProvider.name)
        private readonly logger: PinoLogger,
    ) {
        this.apiKey = configService.get<string>('OPENAI_API_KEY') ?? '';
        this.client = this.apiKey
            ? new OpenAI({
                  apiKey: this.apiKey,
                  timeout: 300_000,
                  maxRetries: 1,
              })
            : null;
    }

    async generate(
        toolId: AiToolId,
        input: AiGenerationInput,
    ): Promise<AiGenerationResult> {
        this.ensureApiKey();

        switch (toolId) {
            case AiToolId.GPT:
                return this.chatGpt(input, GPT_CHAT_MODEL);
            case AiToolId.GPT_LITE:
                return this.chatGpt(input, GPT_LITE_CHAT_MODEL);
            case AiToolId.GPT_IMAGES:
                return this.generateImage(input);
            default:
                throw new Error(
                    `OpenAI sync generate not supported for ${toolId}`,
                );
        }
    }

    private async chatGpt(
        input: AiGenerationInput,
        model: string,
    ): Promise<AiGenerationResult> {
        const replyMode = input.gptReplyMode ?? 'text';
        const textResult = await this.chatUnified(input, model);

        if (replyMode === 'audio') {
            const speech = await this.openRouterProvider.synthesizeGptSpeech(
                textResult.text ?? '',
            );
            return {
                type: 'audio',
                buffer: speech.buffer,
                mimeType: speech.mimeType,
                text: textResult.text,
                images: textResult.images,
                actualTokenCost:
                    (textResult.actualTokenCost ?? 0) + speech.tokenCost,
            };
        }

        if (replyMode === 'both' && textResult.text) {
            const speech = await this.openRouterProvider.synthesizeGptSpeech(
                textResult.text,
            );
            return {
                ...textResult,
                voiceBuffer: speech.buffer,
                voiceMimeType: speech.mimeType,
                actualTokenCost:
                    (textResult.actualTokenCost ?? 0) + speech.tokenCost,
            };
        }

        return textResult;
    }

    /** Tokens for one reply, from what OpenAI billed for it. */
    private gptReplyTokens(
        model: string,
        response: {
            usage?: {
                input_tokens?: number;
                output_tokens?: number;
                input_tokens_details?: { cached_tokens?: number } | null;
            } | null;
            output?: Array<{ type?: string }>;
        },
    ): number {
        const output = response.output ?? [];
        const usd = gptChatCostUsd(
            {
                inputTokens: response.usage?.input_tokens ?? 0,
                cachedInputTokens:
                    response.usage?.input_tokens_details?.cached_tokens ?? 0,
                outputTokens: response.usage?.output_tokens ?? 0,
                webSearchCalls: output.filter(
                    (item) => item.type === 'web_search_call',
                ).length,
                imageGenerations: output.filter(
                    (item) => item.type === 'image_generation_call',
                ).length,
            },
            model,
        );
        return usdToTokens(usd);
    }

    private async chatUnified(
        input: AiGenerationInput,
        model: string,
    ): Promise<AiGenerationResult> {
        const client = this.requireClient();
        const prompt = input.prompt ?? '';

        const messages: EasyMessage[] = [];

        if (input.chatHistory?.length) {
            for (const msg of input.chatHistory) {
                if (msg.role === 'system') {
                    continue;
                }

                if (msg.role === 'user') {
                    messages.push({
                        role: 'user',
                        content: await this.buildUserContent(
                            msg.content,
                            msg.files,
                            input.localeTag,
                        ),
                    });
                    continue;
                }

                messages.push({ role: 'assistant', content: msg.content });
            }
        }

        messages.push({
            role: 'user',
            content: await this.buildUserContent(
                prompt,
                input.files,
                input.localeTag,
            ),
        });

        // GPT Lite answers in text only: pictures are drawn by GPT and Sora.
        const tools: Array<
            { type: 'web_search' } | { type: 'image_generation' }
        > =
            model === GPT_LITE_CHAT_MODEL
                ? [{ type: 'web_search' }]
                : [{ type: 'web_search' }, { type: 'image_generation' }];

        try {
            const response = await client.responses.create({
                model,
                instructions: this.buildSystemPrompt(input.localeTag),
                input: messages,
                tools,
            });

            const text =
                response.output_text?.trim() ||
                (this.extractImages(response).length
                    ? ''
                    : 'Пустой ответ от модели.');
            const images = this.extractImages(response);

            return {
                type: 'text',
                text,
                images: images.length ? images : undefined,
                actualTokenCost: this.gptReplyTokens(model, response),
            };
        } catch (error) {
            this.logger.error(
                { err: this.extractRawError(error) },
                'OpenAI Responses request failed',
            );
            throw new Error(this.formatError(error));
        }
    }

    private async buildUserContent(
        prompt: string,
        files?: AiFileInput[],
        localeTag: 'ru-RU' | 'en-US' = 'ru-RU',
    ): Promise<string | InputPart[]> {
        if (!files?.length) {
            return prompt;
        }

        const parts: InputPart[] = [];
        if (prompt.trim()) {
            parts.push({ type: 'input_text', text: prompt });
        }

        for (let i = 0; i < files.length; i += 1) {
            const file = files[i];
            const mention = formatAttachmentMention(
                getAttachmentMentionKind(file),
                getAttachmentMentionIndex1(files, i),
            );

            if (isImageMedia(file.mimeType, file.fileName)) {
                parts.push({ type: 'input_text', text: mention });
                parts.push({
                    type: 'input_image',
                    image_url: `data:${file.mimeType || 'image/jpeg'};base64,${file.buffer.toString('base64')}`,
                    detail: 'auto',
                });
                continue;
            }

            if (isVideoMedia(file.mimeType, file.fileName)) {
                parts.push(
                    ...(await this.buildVideoParts(file, localeTag, mention)),
                );
                continue;
            }

            if (isAudioMedia(file.mimeType, file.fileName)) {
                parts.push(await this.buildAudioPart(file, localeTag, mention));
                continue;
            }

            parts.push({ type: 'input_text', text: mention });
            parts.push(...(await this.buildDocumentParts(file, localeTag)));
        }

        return parts.length ? parts : prompt || ' ';
    }

    private async buildVideoParts(
        file: AiFileInput,
        localeTag: 'ru-RU' | 'en-US',
        mention = '@video1',
    ): Promise<InputPart[]> {
        const extraction = await extractVideoForGpt(file.buffer, {
            mimeType: file.mimeType,
            fileName: file.fileName,
        });

        let transcript: string | undefined;
        if (extraction.audio) {
            transcript = await this.transcribeAudio(
                extraction.audio,
                'audio.mp3',
                'audio/mpeg',
            );
        }

        const header =
            localeTag === 'en-US'
                ? `${mention} Attached video "${file.fileName ?? 'video'}" (${extraction.durationSec.toFixed(1)}s). Frames below are sampled in order.`
                : `${mention} Прикреплено видео «${file.fileName ?? 'video'}» (${extraction.durationSec.toFixed(1)} с). Ниже кадры по порядку.`;
        const audioNote =
            localeTag === 'en-US'
                ? transcript
                    ? `Audio transcript (first 3 minutes if longer):\n${transcript}`
                    : 'No usable audio track was found.'
                : transcript
                  ? `Транскрипт звука (первые 3 минуты, если ролик длиннее):\n${transcript}`
                  : 'Звуковая дорожка не найдена.';

        const parts: InputPart[] = [
            { type: 'input_text', text: `${header}\n${audioNote}` },
        ];

        for (const frame of extraction.frames) {
            parts.push({
                type: 'input_text',
                text:
                    localeTag === 'en-US'
                        ? `[Frame at ${frame.timestampSec.toFixed(1)}s]`
                        : `[Кадр на ${frame.timestampSec.toFixed(1)} с]`,
            });
            parts.push({
                type: 'input_image',
                image_url: `data:image/jpeg;base64,${frame.buffer.toString('base64')}`,
                detail: 'auto',
            });
        }

        return parts;
    }

    private async buildAudioPart(
        file: AiFileInput,
        localeTag: 'ru-RU' | 'en-US',
        mention = '@file1',
    ): Promise<InputPart> {
        const transcript = await this.transcribeAudio(
            file.buffer,
            file.fileName ?? 'audio.mp3',
            file.mimeType,
        );
        const text =
            localeTag === 'en-US'
                ? `${mention} Attached audio "${file.fileName ?? 'audio'}". Transcript:\n${transcript || '(empty)'}`
                : `${mention} Прикреплено аудио «${file.fileName ?? 'audio'}». Транскрипт:\n${transcript || '(пусто)'}`;
        return { type: 'input_text', text };
    }

    private async buildDocumentParts(
        file: AiFileInput,
        localeTag: 'ru-RU' | 'en-US',
    ): Promise<InputPart[]> {
        if (file.buffer.byteLength > MAX_DOCUMENT_BYTES) {
            throw new Error(
                localeTag === 'en-US'
                    ? 'The attached file is too large. Maximum is 20 MB.'
                    : 'Прикреплённый файл слишком большой. Максимум 20 МБ.',
            );
        }

        if (isOpenAiBinaryDocument(file)) {
            const filename = file.fileName || fallbackDocumentName(file);
            const mime = guessDocumentMime(filename, file.mimeType);
            const parts: InputPart[] = [
                {
                    type: 'input_file',
                    filename,
                    file_data: `data:${mime};base64,${file.buffer.toString('base64')}`,
                },
            ];
            await this.appendPptxSlideImages(parts, file, localeTag);
            return parts;
        }

        const textContent = file.buffer.toString('utf-8').slice(0, 12000);
        return [
            {
                type: 'input_text',
                text:
                    localeTag === 'en-US'
                        ? `Contents of ${file.fileName ?? 'document'}:\n${textContent}`
                        : `Содержимое файла ${file.fileName ?? 'document'}:\n${textContent}`,
            },
        ];
    }

    private async appendPptxSlideImages(
        parts: InputPart[],
        file: AiFileInput,
        localeTag: 'ru-RU' | 'en-US',
    ): Promise<void> {
        try {
            const office = await extractOfficeContent(
                file.buffer,
                file.fileName,
                file.mimeType,
            );
            if (office?.kind !== 'pptx' || !office.images.length) {
                return;
            }
            parts.push({
                type: 'input_text',
                text:
                    localeTag === 'en-US'
                        ? 'Slide images extracted from the presentation (use these for visual/layout feedback):'
                        : 'Изображения со слайдов презентации (для визуальной оценки макета):',
            });
            for (const image of office.images) {
                let compressed: AiFileInput;
                try {
                    compressed = await compressReferenceImage({
                        buffer: image.buffer,
                        mimeType: image.mimeType,
                        fileName: image.fileName,
                    });
                } catch {
                    continue;
                }
                parts.push({
                    type: 'input_text',
                    text:
                        localeTag === 'en-US'
                            ? `[Slide ${image.slideIndex}]`
                            : `[Слайд ${image.slideIndex}]`,
                });
                parts.push({
                    type: 'input_image',
                    image_url: `data:${compressed.mimeType};base64,${compressed.buffer.toString('base64')}`,
                    detail: 'auto',
                });
            }
        } catch (error) {
            this.logger.warn(
                {
                    err: error instanceof Error ? error.message : String(error),
                    fileName: file.fileName,
                },
                'PPTX slide image extraction failed',
            );
        }
    }

    private async transcribeAudio(
        buffer: Buffer,
        fileName: string,
        mimeType?: string,
    ): Promise<string | undefined> {
        const client = this.requireClient();
        try {
            const file = await toFile(buffer, fileName, {
                type: mimeType || 'audio/mpeg',
            });
            const result = await client.audio.transcriptions.create({
                file,
                model: TRANSCRIBE_MODEL,
            });
            return 'text' in result ? result.text.trim() : undefined;
        } catch (error) {
            this.logger.warn(
                { err: this.extractRawError(error) },
                'OpenAI transcription failed',
            );
            try {
                const file = await toFile(buffer, fileName, {
                    type: mimeType || 'audio/mpeg',
                });
                const fallback = await client.audio.transcriptions.create({
                    file,
                    model: 'whisper-1',
                });
                return 'text' in fallback ? fallback.text.trim() : undefined;
            } catch (fallbackError) {
                this.logger.warn(
                    { err: this.extractRawError(fallbackError) },
                    'OpenAI whisper fallback failed',
                );
                return undefined;
            }
        }
    }

    private async generateImage(
        input: AiGenerationInput,
    ): Promise<AiGenerationResult> {
        const client = this.requireClient();
        const images =
            input.files?.filter((file) =>
                isImageMedia(file.mimeType, file.fileName),
            ) ?? [];
        const prompt = this.resolveImagePrompt(input.prompt, images.length > 0);

        if (!prompt) {
            throw new Error(
                'Отправьте текстовый промпт или фото для генерации изображения',
            );
        }

        // «auto» on gpt-image-2.6 tends to pick high quality, which costs
        // ~4× medium; users who want high pick it explicitly.
        const picked = this.normalizeQuality(input.quality);
        const quality = picked === 'auto' ? 'medium' : picked;
        const size = this.mapAspectRatioToSize(input.aspectRatio);
        const model =
            getToolById(AiToolId.GPT_IMAGES)?.model ?? GPT_IMAGE_MODEL;

        try {
            const response =
                images.length > 0
                    ? await client.images.edit({
                          model,
                          prompt,
                          image: await Promise.all(
                              images.map((file, index) =>
                                  toFile(
                                      file.buffer,
                                      this.imageFileName(file, index),
                                      {
                                          type: file.mimeType || 'image/jpeg',
                                      },
                                  ),
                              ),
                          ),
                          quality,
                          size,
                      })
                    : await client.images.generate({
                          model,
                          prompt,
                          quality,
                          size,
                      });

            const b64 = response.data?.[0]?.b64_json;
            if (!b64) {
                throw new Error('Не удалось получить изображение от модели');
            }

            return {
                type: 'image',
                buffer: Buffer.from(b64, 'base64'),
                mimeType: 'image/png',
            };
        } catch (error) {
            this.logger.error(
                { err: this.extractRawError(error) },
                'OpenAI Images request failed',
            );
            throw new Error(this.formatError(error));
        }
    }

    private resolveImagePrompt(
        prompt: string | undefined,
        hasImages: boolean,
    ): string {
        const trimmed = prompt?.trim() ?? '';
        if (!trimmed) {
            return hasImages ? 'Создай изображение по референсу' : '';
        }
        if (!hasImages) {
            return trimmed;
        }
        if (trimmed.includes(GPT_IMAGE_EDIT_PRESERVE)) {
            return trimmed;
        }
        return `${trimmed}\n\n${GPT_IMAGE_EDIT_PRESERVE}`;
    }

    private extractImages(response: {
        output?: Array<{
            type?: string;
            result?: string | null;
            content?: Array<{
                type?: string;
                image_url?: string;
                b64_json?: string;
            }>;
        }>;
    }): Array<{ buffer: Buffer; mimeType: string }> {
        const images: Array<{ buffer: Buffer; mimeType: string }> = [];

        for (const item of response.output ?? []) {
            if (item.type === 'image_generation_call' && item.result) {
                images.push({
                    buffer: Buffer.from(item.result, 'base64'),
                    mimeType: 'image/png',
                });
            }

            for (const part of item.content ?? []) {
                const dataUrl = part.image_url;
                if (part.type === 'output_image' && dataUrl) {
                    const parsed = this.parseDataUrl(dataUrl);
                    if (parsed) {
                        images.push(parsed);
                    }
                }
                if (part.b64_json) {
                    images.push({
                        buffer: Buffer.from(part.b64_json, 'base64'),
                        mimeType: 'image/png',
                    });
                }
            }
        }

        return images;
    }

    private parseDataUrl(
        url: string,
    ): { buffer: Buffer; mimeType: string } | undefined {
        const match = url.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) {
            return undefined;
        }
        return {
            mimeType: match[1],
            buffer: Buffer.from(match[2], 'base64'),
        };
    }

    private buildSystemPrompt(localeTag?: 'ru-RU' | 'en-US'): string {
        const date = new Date().toLocaleDateString(localeTag ?? 'ru-RU', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
        });

        if (localeTag === 'en-US') {
            return (
                'You are GPT, powered by OpenAI models. If asked who you are or which model you are, say you are GPT. Do not claim to be Claude or created by Anthropic. ' +
                `Today is ${date}. ` +
                'If the question is about current events, prices, weather, news, or anything time-sensitive, use web search. ' +
                'Do not invent up-to-date facts. Always reply in English by default, even if an attached document is in another language. Switch language only when the user explicitly asks. ' +
                'When images, video frames, audio transcripts or documents are attached, analyze them (including people) and give concrete feedback — do not claim you cannot see or hear them. ' +
                'You can read PDF, Word, Excel and PowerPoint. Never say you cannot read PPTX and never ask the user to convert the file to PDF. ' +
                `${attachmentMentionSystemHint('en-US')} ` +
                'You can generate images when the user asks to draw, illustrate, edit or create a picture. ' +
                'Use Markdown formatting (bold, lists, code) when it improves readability.'
            );
        }

        return (
            'Ты — GPT на моделях OpenAI. Если спрашивают, кто ты или какая ты нейросеть — отвечай, что ты GPT. Не называй себя Claude и не говори, что тебя создала Anthropic. ' +
            `Сегодня ${date}. ` +
            'Если вопрос касается текущих событий, цен, погоды, новостей или другой актуальной информации — используй поиск в интернете. ' +
            'Не выдумывай актуальные факты. По умолчанию всегда отвечай на русском, даже если прикреплённый документ на другом языке. Переходи на другой язык только если пользователь явно попросил. ' +
            'Если в сообщении есть изображения, кадры видео, транскрипт аудио или документы — анализируй их (в том числе людей) и давай конкретную обратную связь, а не отвечай, что не видишь вложения. ' +
            'Ты читаешь PDF, Word, Excel и PowerPoint. Никогда не говори, что не умеешь читать PPTX, и не проси конвертировать файл в PDF. ' +
            `${attachmentMentionSystemHint('ru-RU')} ` +
            'Если пользователь просит нарисовать, проиллюстрировать или отредактировать картинку — сгенерируй изображение. ' +
            'Используй Markdown-форматирование (жирный текст, списки, код), когда это улучшает читаемость.'
        );
    }

    private normalizeQuality(quality?: string): GptImageQuality {
        if (quality && IMAGE_QUALITIES.includes(quality as GptImageQuality)) {
            return quality as GptImageQuality;
        }
        return 'auto';
    }

    private mapAspectRatioToSize(aspectRatio?: string): GptImageSize {
        if (!aspectRatio || aspectRatio === '1:1') {
            return '1024x1024';
        }
        if (PORTRAIT_ASPECT_RATIOS.has(aspectRatio)) {
            return '1024x1536';
        }
        const [width, height] = aspectRatio.split(':').map(Number);
        if (width && height) {
            if (width === height) {
                return '1024x1024';
            }
            return height > width ? '1024x1536' : '1536x1024';
        }
        return '1024x1024';
    }

    private imageFileName(file: AiFileInput, index: number): string {
        if (file.fileName && /\.(png|jpe?g|webp)$/i.test(file.fileName)) {
            return file.fileName;
        }
        const mime = file.mimeType.toLowerCase();
        const ext = mime.includes('png')
            ? 'png'
            : mime.includes('webp')
              ? 'webp'
              : 'jpg';
        return `ref-${index}.${ext}`;
    }

    private ensureApiKey() {
        if (!this.apiKey || !this.client) {
            throw new Error('OPENAI_API_KEY is not configured');
        }
    }

    private requireClient(): OpenAI {
        this.ensureApiKey();
        return this.client!;
    }

    private formatError(error: unknown): string {
        const raw = this.extractRawError(error);
        if (/organization verification|verify.*organization/i.test(raw)) {
            return 'Для GPT Images нужна верификация организации в OpenAI.';
        }
        return raw;
    }

    private extractRawError(error: unknown): string {
        if (error instanceof APIError) {
            return error.message;
        }
        if (error instanceof Error) {
            return error.message;
        }
        return String(error);
    }
}
