import { randomUUID } from 'node:crypto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { UserModelService } from '@/common/models/user';
import { GptConversationModelService } from '@/common/models/gpt-conversation';
import { getToolById } from '@/common/config/ai-tools.registry';
import { AgeCheckService } from '@/common/age-check';
import { isVideoFlowTool } from '@/common/config/video-editor-capabilities.config';
import { compressGptHistoryImage } from '@/common/utils/compress-reference-image';
import {
    serializeGptAssistantMessage,
    serializeGptUserMessage,
} from '@/common/utils/gpt-message-content';
import { isChatAssistantTool } from '@/common/utils/is-chat-assistant-tool';
import { SubscribeType, UserLanguage } from '@/generated/prisma/enums';
import {
    AiGenerationInput,
    AiGenerationResult,
    AiService,
    AiToolId,
    TokenBillingService,
} from '@/common/services/ai';
import { ModelFailoverService } from '@/common/services/ai';
import { AiJobService } from '@/common/services/ai/jobs/ai-job.service';
import { JobMediaResolverService } from '@/common/services/ai/job-media-resolver.service';
import { VideoCapabilitiesService } from '@/common/services/ai/video-capabilities.service';
import { isFailoverEligibleTool } from '@/common/services/ai/failover';
import { buildNumberedReferencePrompt } from '@/common/services/bot/utils/image-references';
import { resolveBillingDurationSeconds } from '@/common/services/ai/utils/resolve-billing-duration';

/** Tools that speak `prompt` aloud — never prepend @file / attachment manifesto. */
const SKIP_ATTACHMENT_MANIFEST_TOOLS = new Set<AiToolId>([
    AiToolId.HEYGEN,
    AiToolId.MIDJOURNEY,
    AiToolId.VOICE_CLONE,
    AiToolId.ELEVENLABS_VOICE,
]);

export type GenerationRequest = {
    userId: string;
    telegramId: string;
    toolId: AiToolId;
    input: AiGenerationInput;
    conversationId?: string;
    sessionId?: string;
    promptText?: string;
};

export type GenerationSyncResult = {
    mode: 'sync';
    result: {
        type: AiGenerationResult['type'];
        text?: string;
        url?: string;
        mimeType?: string;
        dataUrl?: string;
        images?: string[];
    };
    tokenCost: number;
    tokenLeft: number;
    conversationId?: string;
    jobId?: string;
    toolId?: string;
    failoverNotice?: string;
};

export type GenerationAsyncResult = {
    mode: 'async';
    jobId: string;
    tokenCost: number;
    tokenLeft: number;
    toolId?: string;
    failoverNotice?: string;
};

export type GenerationFacadeResult =
    | GenerationSyncResult
    | GenerationAsyncResult;

@Injectable()
export class GenerationFacade {
    constructor(
        private readonly userModelService: UserModelService,
        private readonly aiService: AiService,
        private readonly aiJobService: AiJobService,
        private readonly tokenBillingService: TokenBillingService,
        private readonly gptConversationModelService: GptConversationModelService,
        private readonly videoCapabilitiesService: VideoCapabilitiesService,
        private readonly modelFailoverService: ModelFailoverService,
        private readonly jobMediaResolver: JobMediaResolverService,
        private readonly ageCheckService: AgeCheckService,
        @InjectPinoLogger(GenerationFacade.name)
        private readonly logger: PinoLogger,
    ) {}

    async generate(params: GenerationRequest): Promise<GenerationFacadeResult> {
        const user = await this.userModelService.getUserByTelegramId(
            params.telegramId,
        );

        if (!user) {
            throw new HttpException(
                { error: 'Пользователь не найден' },
                HttpStatus.NOT_FOUND,
            );
        }

        if (
            !user.isSubscriptionActive ||
            user.subscribeType === SubscribeType.NOT_SUBSCRIBED
        ) {
            throw new HttpException(
                {
                    error: 'NO_SUBSCRIPTION',
                    message: 'Нужна активная подписка',
                },
                HttpStatus.FORBIDDEN,
            );
        }

        const tool = getToolById(params.toolId);
        if (!tool) {
            throw new HttpException(
                { error: 'Неизвестный инструмент' },
                HttpStatus.BAD_REQUEST,
            );
        }

        if (tool.ageRestricted) {
            const ageCheck = await this.ageCheckService.getStatus(user.id);
            if (ageCheck !== 'confirmed') {
                throw new HttpException(
                    {
                        error:
                            ageCheck === 'underage'
                                ? 'AGE_RESTRICTED'
                                : 'AGE_CHECK_REQUIRED',
                        message: 'Модель доступна только с 18 лет',
                    },
                    HttpStatus.FORBIDDEN,
                );
            }
        }

        let input = { ...params.input };
        // MiniApp often omits localeTag — fall back to the language the user
        // picked in the bot (RU by default, EN only if they chose English).
        if (!input.localeTag) {
            input.localeTag =
                user.language === UserLanguage.EN ? 'en-US' : 'ru-RU';
        }
        let conversationId = params.conversationId;

        if (
            !isChatAssistantTool(params.toolId) &&
            !SKIP_ATTACHMENT_MANIFEST_TOOLS.has(params.toolId) &&
            input.files?.length &&
            !/Вложения \(теги для промпта\)|Attachments \(use these tags/.test(
                input.prompt ?? '',
            )
        ) {
            const locale = input.localeTag === 'en-US' ? 'en-US' : 'ru-RU';
            const basePrompt =
                input.prompt?.trim() ||
                (locale === 'en-US'
                    ? 'Follow the attached references exactly'
                    : 'Строго следуй прикреплённым референсам');
            input = {
                ...input,
                prompt: buildNumberedReferencePrompt(
                    basePrompt,
                    input.files,
                    locale,
                ),
            };
        }

        let effectiveToolId = params.toolId;

        if (isChatAssistantTool(params.toolId)) {
            const conversation =
                await this.gptConversationModelService.getOrCreateActiveConversation(
                    params.userId,
                    params.toolId,
                    conversationId,
                );
            conversationId = conversation.id;
            // Conversation row is source of truth for which assistant runs.
            effectiveToolId = conversation.toolId as AiToolId;
            const history = await this.gptConversationModelService.getMessages(
                conversation.id,
            );
            input = {
                ...input,
                chatHistory: history,
            };
        }

        if (isVideoFlowTool(effectiveToolId) && input.videoStyleId) {
            input = this.applyVideoStyle(effectiveToolId, input);
        }

        if (isVideoFlowTool(effectiveToolId)) {
            input = {
                ...input,
                durationSeconds: resolveBillingDurationSeconds(
                    effectiveToolId,
                    input,
                ),
            };
        }

        const toolForBilling = getToolById(effectiveToolId) ?? tool;

        const tokenCost = this.tokenBillingService.calculateCost(
            toolForBilling,
            {
                durationSeconds:
                    input.durationSeconds ??
                    toolForBilling.defaultDurationSeconds,
                topazScale: input.topazScale,
                quality: input.quality,
                resolution: input.resolution,
                nanoThinkingLevel: input.nanoThinkingLevel,
                nanoGoogleSearch:
                    effectiveToolId === AiToolId.NANO_BANANA
                        ? true
                        : input.nanoGoogleSearch,
            },
        );

        const balanceCheck = await this.tokenBillingService.checkBalance(
            params.telegramId,
            tokenCost,
        );

        if (!balanceCheck.allowed) {
            throw new HttpException(
                { error: 'INSUFFICIENT_TOKENS' },
                HttpStatus.PAYMENT_REQUIRED,
            );
        }

        if (toolForBilling.isAsync) {
            try {
                const created = await this.aiJobService.createJob({
                    userId: params.userId,
                    telegramId: params.telegramId,
                    toolId: effectiveToolId,
                    input,
                    // Mini-app shows results in-app; do not mirror to Telegram chat.
                    notifyTelegram: false,
                    sessionId: params.sessionId,
                });

                return {
                    mode: 'async',
                    jobId: created.job.id,
                    tokenCost: created.tokenCost,
                    tokenLeft: created.balance ?? 0,
                    toolId: effectiveToolId,
                };
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error);
                this.logger.warn(
                    { toolId: effectiveToolId, err: message },
                    `Async generation create failed [${effectiveToolId}]: ${message}`,
                );
                if (message === 'INSUFFICIENT_TOKENS') {
                    throw new HttpException(
                        { error: 'INSUFFICIENT_TOKENS' },
                        HttpStatus.PAYMENT_REQUIRED,
                    );
                }

                if (
                    isFailoverEligibleTool(effectiveToolId) &&
                    user.autoModelFailover !== false
                ) {
                    const failover =
                        await this.modelFailoverService.trySyncOrInlineFailover(
                            {
                                telegramId: params.telegramId,
                                userId: params.userId,
                                failedToolId: effectiveToolId,
                                input,
                                language: user.language,
                                autoModelFailover: true,
                                errorMessage: message,
                                alreadyCharged: 0,
                                preferAsyncJob: true,
                                notifyTelegram: false,
                                sessionId: params.sessionId,
                            },
                        );

                    if (failover.ok && failover.mode === 'async-job') {
                        return {
                            mode: 'async',
                            jobId: failover.jobId,
                            tokenCost: failover.tokenCost,
                            tokenLeft: failover.tokenLeft,
                            toolId: failover.toolId,
                            failoverNotice: failover.notice,
                        };
                    }

                    if (failover.ok && failover.mode === 'sync') {
                        const serialized = this.serializeResult(
                            failover.result,
                        );
                        let jobId: string | undefined;
                        const resultUrl =
                            serialized.url ?? serialized.dataUrl ?? null;
                        if (resultUrl) {
                            const recorded = await this.archiveCompletedJob(
                                {
                                    userId: params.userId,
                                    toolId: failover.toolId,
                                    input,
                                    resultUrl,
                                    tokenCost: failover.tokenCost,
                                    notifyTelegram: false,
                                    sessionId: params.sessionId,
                                    failoverNotice: failover.notice,
                                    failoverFromToolId: effectiveToolId,
                                },
                                failover.result,
                            );
                            jobId = recorded.id;
                        } else {
                            await this.aiService.archiveStandaloneGeneration(
                                failover.toolId,
                                failover.result,
                            );
                        }
                        return {
                            mode: 'sync',
                            result: serialized,
                            tokenCost: failover.tokenCost,
                            tokenLeft:
                                (
                                    await this.tokenBillingService.checkBalance(
                                        params.telegramId,
                                        0,
                                    )
                                ).balance ?? 0,
                            toolId: failover.toolId,
                            failoverNotice: failover.notice,
                            jobId,
                        };
                    }

                    if (failover.ok && failover.mode === 'async-inline') {
                        const serialized = this.serializeResult(
                            failover.result,
                        );
                        let jobId: string | undefined;
                        const resultUrl =
                            serialized.url ?? serialized.dataUrl ?? null;
                        if (resultUrl) {
                            const recorded = await this.archiveCompletedJob(
                                {
                                    userId: params.userId,
                                    toolId: failover.toolId,
                                    input,
                                    resultUrl,
                                    tokenCost: failover.tokenCost,
                                    notifyTelegram: false,
                                    sessionId: params.sessionId,
                                    failoverNotice: failover.notice,
                                    failoverFromToolId: effectiveToolId,
                                },
                                failover.result,
                            );
                            jobId = recorded.id;
                        } else {
                            await this.aiService.archiveStandaloneGeneration(
                                failover.toolId,
                                failover.result,
                            );
                        }
                        return {
                            mode: 'sync',
                            result: serialized,
                            tokenCost: failover.tokenCost,
                            tokenLeft:
                                (
                                    await this.tokenBillingService.checkBalance(
                                        params.telegramId,
                                        0,
                                    )
                                ).balance ?? 0,
                            toolId: failover.toolId,
                            failoverNotice: failover.notice,
                            jobId,
                        };
                    }
                }

                throw error;
            }
        }

        // Reserve before the paid provider call so parallel requests can not
        // all run on a balance that only covers one of them.
        const reservation = await this.tokenBillingService.reserve(
            params.telegramId,
            tokenCost,
        );
        if (!reservation.success) {
            throw new HttpException(
                { error: 'INSUFFICIENT_TOKENS' },
                HttpStatus.PAYMENT_REQUIRED,
            );
        }
        let reservationOpen = true;

        try {
            const generationResult = await this.aiService.generate(
                effectiveToolId,
                input,
                params.telegramId,
            );
            reservationOpen = false;
            const settled = await this.tokenBillingService.settle(
                params.telegramId,
                tokenCost,
                generationResult.actualTokenCost ?? tokenCost,
            );
            const actualCost = settled.charged;
            const serialized = this.serializeResult(generationResult);
            const resultUrl =
                !isChatAssistantTool(effectiveToolId) ||
                generationResult.images?.length
                    ? (serialized.url ??
                      serialized.dataUrl ??
                      serialized.images?.[0])
                    : undefined;
            const archiveId = randomUUID();
            await this.jobMediaResolver.archiveGeneration(
                {
                    id: archiveId,
                    toolId: effectiveToolId,
                    resultUrl,
                    providerJobId: null,
                },
                generationResult,
            );

            let jobId: string | undefined;

            if (resultUrl) {
                const recorded = await this.aiJobService.recordCompletedJob({
                    id: archiveId,
                    userId: params.userId,
                    toolId: effectiveToolId,
                    input,
                    resultUrl,
                    tokenCost: actualCost,
                    notifyTelegram: false,
                    sessionId: params.sessionId,
                });
                jobId = recorded.id;
            }

            if (
                isChatAssistantTool(effectiveToolId) &&
                conversationId &&
                (generationResult.text || generationResult.images?.length)
            ) {
                const storedFiles = input.files
                    ? await Promise.all(
                          input.files.map((file) =>
                              compressGptHistoryImage(file),
                          ),
                      )
                    : undefined;
                const userContent = serializeGptUserMessage(
                    params.promptText ?? input.prompt,
                    storedFiles,
                );
                const assistantImages = generationResult.images?.length
                    ? await Promise.all(
                          generationResult.images.map((image, index) =>
                              compressGptHistoryImage({
                                  buffer: image.buffer,
                                  mimeType: image.mimeType || 'image/png',
                                  fileName: `assistant-${index + 1}.jpg`,
                              }),
                          ),
                      )
                    : undefined;
                const assistantContent = serializeGptAssistantMessage(
                    generationResult.text,
                    assistantImages,
                    jobId,
                );
                await this.gptConversationModelService.appendMessages(
                    conversationId,
                    userContent,
                    assistantContent,
                );

                const prompt = params.promptText ?? input.prompt;
                if (prompt?.trim()) {
                    await this.gptConversationModelService.setTitleIfDefault(
                        conversationId,
                        this.gptConversationModelService.buildTitleFromPrompt(
                            prompt,
                        ),
                    );
                }

                await this.gptConversationModelService.trimOldConversations(
                    params.userId,
                    effectiveToolId,
                );
            }

            return {
                mode: 'sync',
                result: serialized,
                tokenCost: actualCost,
                tokenLeft: settled.balance ?? 0,
                conversationId,
                jobId,
                toolId: effectiveToolId,
            };
        } catch (error) {
            if (reservationOpen) {
                // Provider failed: return the reservation before any failover,
                // which charges the fallback model on its own.
                await this.tokenBillingService.refund(
                    params.telegramId,
                    tokenCost,
                );
            }
            if (error instanceof HttpException || !reservationOpen) {
                // !reservationOpen: the model already answered and was paid
                // for; a failover here would charge the user a second time.
                throw error;
            }
            const message =
                error instanceof Error ? error.message : String(error);
            this.logger.warn(
                { toolId: effectiveToolId, err: message },
                `Sync generation failed [${effectiveToolId}]: ${message}`,
            );

            if (
                isFailoverEligibleTool(effectiveToolId) &&
                user.autoModelFailover !== false
            ) {
                const failover =
                    await this.modelFailoverService.trySyncOrInlineFailover({
                        telegramId: params.telegramId,
                        userId: params.userId,
                        failedToolId: effectiveToolId,
                        input,
                        language: user.language,
                        autoModelFailover: true,
                        errorMessage: message,
                        alreadyCharged: 0,
                        preferAsyncJob: true,
                        notifyTelegram: false,
                        sessionId: params.sessionId,
                    });

                if (failover.ok && failover.mode === 'async-job') {
                    return {
                        mode: 'async',
                        jobId: failover.jobId,
                        tokenCost: failover.tokenCost,
                        tokenLeft: failover.tokenLeft,
                        toolId: failover.toolId,
                        failoverNotice: failover.notice,
                    };
                }

                if (
                    failover.ok &&
                    (failover.mode === 'sync' ||
                        failover.mode === 'async-inline')
                ) {
                    const serialized = this.serializeResult(failover.result);
                    let jobId: string | undefined;
                    const resultUrl =
                        serialized.url ?? serialized.dataUrl ?? null;
                    if (resultUrl) {
                        const recorded = await this.archiveCompletedJob(
                            {
                                userId: params.userId,
                                toolId: failover.toolId,
                                input,
                                resultUrl,
                                tokenCost: failover.tokenCost,
                                notifyTelegram: false,
                                sessionId: params.sessionId,
                                failoverNotice: failover.notice,
                                failoverFromToolId: effectiveToolId,
                            },
                            failover.result,
                        );
                        jobId = recorded.id;
                    } else {
                        await this.aiService.archiveStandaloneGeneration(
                            failover.toolId,
                            failover.result,
                        );
                    }
                    return {
                        mode: 'sync',
                        result: serialized,
                        tokenCost: failover.tokenCost,
                        tokenLeft:
                            (
                                await this.tokenBillingService.checkBalance(
                                    params.telegramId,
                                    0,
                                )
                            ).balance ?? 0,
                        toolId: failover.toolId,
                        failoverNotice: failover.notice,
                        jobId,
                    };
                }
            }

            throw error;
        }
    }

    private applyVideoStyle(
        toolId: AiToolId,
        input: AiGenerationInput,
    ): AiGenerationInput {
        const styleOption = this.videoCapabilitiesService.resolveStyleOption(
            toolId,
            input.videoStyleId,
        );

        let prompt = input.prompt;
        if (styleOption.source === 'builtin' && styleOption.promptSuffix) {
            const trimmed = prompt?.trim();
            prompt = trimmed
                ? `${trimmed}. ${styleOption.promptSuffix}`
                : styleOption.promptSuffix;
        }

        return {
            ...input,
            prompt,
            videoStylePassthrough: styleOption.passthrough,
        };
    }

    private serializeResult(result: AiGenerationResult) {
        let dataUrl: string | undefined;
        if (result.buffer && result.mimeType) {
            dataUrl = `data:${result.mimeType};base64,${result.buffer.toString('base64')}`;
        } else if (result.voiceBuffer && result.voiceMimeType) {
            dataUrl = `data:${result.voiceMimeType};base64,${result.voiceBuffer.toString('base64')}`;
        }

        const images = result.images?.map(
            (image) =>
                `data:${image.mimeType || 'image/png'};base64,${image.buffer.toString('base64')}`,
        );

        return {
            type: result.type,
            text: result.text,
            url: result.url,
            mimeType: result.mimeType ?? result.voiceMimeType,
            dataUrl,
            images,
            googleInteractionId: result.googleInteractionId,
        };
    }

    private async archiveCompletedJob(
        params: Parameters<AiJobService['recordCompletedJob']>[0],
        result: AiGenerationResult,
    ) {
        const id = randomUUID();
        await this.jobMediaResolver.archiveGeneration(
            {
                id,
                toolId: params.toolId,
                resultUrl: params.resultUrl,
                providerJobId: null,
            },
            result,
        );
        return this.aiJobService.recordCompletedJob({ ...params, id });
    }
}
