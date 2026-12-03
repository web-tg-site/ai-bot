import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JobMediaResolverService } from './job-media-resolver.service';
import { getToolById } from '@/common/config/ai-tools.registry';
import {
    AiGenerationInput,
    AiGenerationResult,
    AiJobCreateResult,
    AiJobStatusResult,
    AiProviderId,
    AiToolId,
} from './types';
import {
    ElevenLabsProvider,
    HiggsfieldProvider,
    HeyGenProvider,
    OpenAiProvider,
    OpenRouterProvider,
    GoogleProvider,
    SharpiiProvider,
    ApiframeProvider,
    TopazProvider,
    BflProvider,
    LumaProvider,
    BytePlusProvider,
    KlingProvider,
    isElevenLabsDubbingResultUrl,
} from './providers';
import { ProviderBalanceAlertService } from './jobs/provider-balance-alert.service';
import { isProviderCapacityError } from './jobs/provider-capacity-retry';

@Injectable()
export class AiService {
    constructor(
        private readonly openAiProvider: OpenAiProvider,
        private readonly openRouterProvider: OpenRouterProvider,
        private readonly googleProvider: GoogleProvider,
        private readonly sharpiiProvider: SharpiiProvider,
        private readonly apiframeProvider: ApiframeProvider,
        private readonly heyGenProvider: HeyGenProvider,
        private readonly higgsfieldProvider: HiggsfieldProvider,
        private readonly topazProvider: TopazProvider,
        private readonly elevenLabsProvider: ElevenLabsProvider,
        private readonly bflProvider: BflProvider,
        private readonly lumaProvider: LumaProvider,
        private readonly bytePlusProvider: BytePlusProvider,
        private readonly klingProvider: KlingProvider,
        private readonly providerBalanceAlert: ProviderBalanceAlertService,
        private readonly jobMediaResolver: JobMediaResolverService,
    ) {}

    async archiveStandaloneGeneration(
        toolId: AiToolId,
        result: AiGenerationResult,
    ): Promise<void> {
        await this.jobMediaResolver.archiveGeneration(
            { id: randomUUID(), toolId, providerJobId: null },
            result,
        );
    }

    async listAccessibleElevenLabsVoices() {
        return this.elevenLabsProvider.listAccessibleVoices();
    }

    async listHiggsfieldMotions() {
        return this.higgsfieldProvider.listMotions();
    }

    async listHeyGenVoices(options?: { language?: string; gender?: string }) {
        return this.heyGenProvider.listPublicVoices(options);
    }

    async listHeyGenAvatars() {
        return this.heyGenProvider.listPublicLooks();
    }

    async generate(
        toolId: AiToolId,
        input: AiGenerationInput,
        telegramId?: string,
    ): Promise<AiGenerationResult> {
        const tool = getToolById(toolId);
        if (!tool) {
            throw new Error(`Unknown tool: ${toolId}`);
        }

        try {
            switch (tool.provider) {
                case AiProviderId.OPENAI:
                    return await this.openAiProvider.generate(toolId, input);
                case AiProviderId.OPENROUTER:
                    return await this.openRouterProvider.generate(
                        toolId,
                        input,
                    );
                case AiProviderId.GOOGLE:
                    return await this.googleProvider.generate(toolId, input);
                case AiProviderId.SHARPII:
                    return await this.sharpiiProvider.generate(toolId, input);
                case AiProviderId.APIFRAME:
                    return await this.apiframeProvider.generate(toolId, input);
                case AiProviderId.ELEVENLABS:
                    return await this.elevenLabsProvider.generate(
                        toolId,
                        input,
                    );
                case AiProviderId.BFL:
                    throw new Error(
                        `Sync generation not supported for BFL — use async job`,
                    );
                case AiProviderId.LUMA:
                    throw new Error(
                        `Sync generation not supported for Luma — use async job`,
                    );
                case AiProviderId.BYTEPLUS:
                    throw new Error(
                        `Sync generation not supported for BytePlus — use async job`,
                    );
                case AiProviderId.KLING:
                    throw new Error(
                        `Sync generation not supported for Kling — use async job`,
                    );
                default:
                    throw new Error(
                        `Sync generation not supported for provider ${String(tool.provider)}`,
                    );
            }
        } catch (error) {
            if (telegramId) {
                this.providerBalanceAlert.notifyGenerationFailure({
                    toolId,
                    telegramId,
                    input,
                    error,
                });
            } else {
                this.providerBalanceAlert.notifyIfNeeded(
                    toolId,
                    error instanceof Error ? error.message : String(error),
                );
            }
            throw error;
        }
    }

    async createJob(
        toolId: AiToolId,
        input: AiGenerationInput,
        alert?: { telegramId: string; queueCapacityRetry?: boolean },
    ): Promise<AiJobCreateResult> {
        const tool = getToolById(toolId);
        if (!tool) {
            throw new Error(`Unknown tool: ${toolId}`);
        }

        try {
            switch (tool.provider) {
                case AiProviderId.OPENROUTER:
                    return await this.openRouterProvider.createJob(
                        toolId,
                        input,
                    );
                case AiProviderId.GOOGLE:
                    return await this.googleProvider.createJob(toolId, input);
                case AiProviderId.SHARPII:
                    return await this.sharpiiProvider.createJob(toolId, input);
                case AiProviderId.APIFRAME:
                    return await this.apiframeProvider.createJob(toolId, input);
                case AiProviderId.ELEVENLABS:
                    return await this.elevenLabsProvider.createJob(
                        toolId,
                        input,
                    );
                case AiProviderId.HEYGEN:
                    return await this.heyGenProvider.createJob(toolId, input);
                case AiProviderId.HIGGSFIELD:
                    return await this.higgsfieldProvider.createJob(input);
                case AiProviderId.TOPAZ:
                    return await this.topazProvider.createJob(input);
                case AiProviderId.BFL:
                    return await this.bflProvider.createJob(toolId, input);
                case AiProviderId.LUMA:
                    return await this.lumaProvider.createJob(toolId, input);
                case AiProviderId.BYTEPLUS:
                    return await this.bytePlusProvider.createJob(toolId, input);
                case AiProviderId.KLING:
                    return await this.klingProvider.createJob(toolId, input);
                default:
                    throw new Error(
                        `Async generation not supported for provider ${String(tool.provider)}`,
                    );
            }
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            if (
                alert &&
                !(alert.queueCapacityRetry && isProviderCapacityError(message))
            ) {
                this.providerBalanceAlert.notifyGenerationFailure({
                    toolId,
                    telegramId: alert.telegramId,
                    input,
                    error,
                });
            } else {
                this.providerBalanceAlert.notifyIfNeeded(toolId, message);
            }
            throw error;
        }
    }

    async getJobStatus(
        toolId: AiToolId,
        providerJobId: string,
    ): Promise<AiJobStatusResult> {
        const tool = getToolById(toolId);
        if (!tool) {
            throw new Error(`Unknown tool: ${toolId}`);
        }

        switch (tool.provider) {
            case AiProviderId.OPENROUTER:
                return this.openRouterProvider.getJobStatus(providerJobId);
            case AiProviderId.GOOGLE:
                return this.googleProvider.getJobStatus(providerJobId);
            case AiProviderId.SHARPII:
                return this.sharpiiProvider.getJobStatus(providerJobId, toolId);
            case AiProviderId.APIFRAME:
                return this.apiframeProvider.getJobStatus(
                    providerJobId,
                    toolId,
                );
            case AiProviderId.ELEVENLABS:
                return this.elevenLabsProvider.getJobStatus(providerJobId);
            case AiProviderId.HEYGEN:
                return this.heyGenProvider.getJobStatus(providerJobId);
            case AiProviderId.HIGGSFIELD:
                return this.higgsfieldProvider.getJobStatus(providerJobId);
            case AiProviderId.TOPAZ:
                return this.topazProvider.getJobStatus(providerJobId);
            case AiProviderId.BFL:
                return this.bflProvider.getJobStatus(providerJobId);
            case AiProviderId.LUMA:
                return this.lumaProvider.getJobStatus(providerJobId);
            case AiProviderId.BYTEPLUS:
                return this.bytePlusProvider.getJobStatus(providerJobId);
            case AiProviderId.KLING:
                return this.klingProvider.getJobStatus(providerJobId);
            default:
                throw new Error(
                    `Job status not supported for provider ${String(tool.provider)}`,
                );
        }
    }

    async resolveResultForDelivery(
        toolId: AiToolId,
        providerJobId: string,
        result: AiGenerationResult,
    ): Promise<AiGenerationResult> {
        const tool = getToolById(toolId);
        if (
            tool?.provider === AiProviderId.ELEVENLABS &&
            isElevenLabsDubbingResultUrl(result.url)
        ) {
            return this.elevenLabsProvider.downloadDubbingResult(
                providerJobId,
                result,
            );
        }

        return result;
    }

    async generateViaAsyncJob(
        toolId: AiToolId,
        input: AiGenerationInput,
        options?: {
            maxWaitMs?: number;
            pollIntervalMs?: number;
            telegramId?: string;
        },
    ): Promise<AiGenerationResult> {
        const maxWaitMs = options?.maxWaitMs ?? 180_000;
        const pollIntervalMs = options?.pollIntervalMs ?? 2_000;

        const { providerJobId } = await this.createJob(
            toolId,
            input,
            options?.telegramId
                ? { telegramId: options.telegramId }
                : undefined,
        );
        try {
            const deadline = Date.now() + maxWaitMs;

            while (Date.now() < deadline) {
                const status = await this.getJobStatus(toolId, providerJobId);

                if (status.status === 'completed' && status.result) {
                    return await this.resolveResultForDelivery(
                        toolId,
                        providerJobId,
                        status.result,
                    );
                }

                if (status.status === 'failed') {
                    const errorMessage =
                        status.errorMessage ?? 'Генерация не удалась';
                    throw new Error(errorMessage);
                }

                await new Promise((resolve) =>
                    setTimeout(resolve, pollIntervalMs),
                );
            }

            throw new Error('Превышено время ожидания генерации');
        } catch (error) {
            if (options?.telegramId) {
                this.providerBalanceAlert.notifyGenerationFailure({
                    toolId,
                    telegramId: options.telegramId,
                    input,
                    error,
                });
            } else {
                this.providerBalanceAlert.notifyIfNeeded(
                    toolId,
                    error instanceof Error ? error.message : String(error),
                );
            }
            throw error;
        }
    }
}
