import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '@/common/services/prisma';
import { JobStatus } from '@/generated/prisma/enums';
import { AiService } from '../ai.service';
import { AiGenerationInput, AiToolId } from '../types';
import { getToolById } from '@/common/config/ai-tools.registry';
import { TokenBillingService } from '../billing/token-billing.service';
import { resolveBillingDurationSeconds } from '../utils/resolve-billing-duration';
import { isVideoFlowTool } from '@/common/config/video-editor-capabilities.config';
import {
    AI_JOB_MAX_AGE_MS,
    AI_JOB_POLL_BATCH_SIZE,
} from '@/common/config/ai-job.config';
import {
    jobPromptForDb,
    toPersistedInputJson,
} from '../utils/persist-generation-input';
import { stripAttachmentMentionManifest } from '@/common/services/bot/utils/image-references';
import { reviveGenerationInput } from '../failover/model-failover.helpers';
import {
    isProviderCapacityError,
    isSilentProviderResubmitError,
    nextCapacityRetry,
} from './provider-capacity-retry';
import { Prisma } from '@/generated/prisma/client';

export type JobListItem = {
    id: string;
    toolId: string;
    status: JobStatus;
    resultUrl: string | null;
    hasResult: boolean;
    resultJson: unknown;
    providerJobId: string | null;
    errorMessage: string | null;
    tokenCost: number;
    prompt: string;
    sessionId: string | null;
    failoverNotice: string | null;
    failoverFromToolId: string | null;
    /** How many input files were sent (survives stripInputFiles). */
    inputFileCount: number;
    createdAt: Date;
    updatedAt: Date;
};

@Injectable()
export class AiJobService {
    constructor(
        private readonly prismaService: PrismaService,
        private readonly aiService: AiService,
        private readonly tokenBillingService: TokenBillingService,
        @InjectPinoLogger(AiJobService.name)
        private readonly logger: PinoLogger,
    ) {}

    async createJob(params: {
        userId: string;
        telegramId: string;
        toolId: AiToolId;
        input: AiGenerationInput;
        notifyTelegram?: boolean;
        sessionId?: string;
        statusMessageId?: number;
    }) {
        const tool = getToolById(params.toolId);
        if (!tool) {
            throw new Error(`Unknown tool: ${params.toolId}`);
        }

        const input = this.withBillingDuration(params.toolId, params.input);

        const tokenCost = this.tokenBillingService.calculateCost(tool, {
            durationSeconds: input.durationSeconds,
            topazScale: input.topazScale,
            quality: input.quality,
            resolution: input.resolution,
            apiframeAction: input.apiframeAction,
        });

        // Reserve tokens before the paid provider call. Charging afterwards let
        // parallel requests on one balance all reach the provider while only
        // one of them was paid for.
        const deductResult = await this.tokenBillingService.reserve(
            params.telegramId,
            tokenCost,
        );
        if (!deductResult.success) {
            throw new Error('INSUFFICIENT_TOKENS');
        }

        let submitted: Awaited<
            ReturnType<AiJobService['submitOrQueueCapacityRetry']>
        >;
        try {
            submitted = await this.submitOrQueueCapacityRetry(
                params.toolId,
                input,
                params.telegramId,
            );
        } catch (error) {
            await this.tokenBillingService.refund(params.telegramId, tokenCost);
            throw error;
        }

        let job: Awaited<
            ReturnType<PrismaService['aiGenerationJob']['create']>
        >;
        try {
            job = await this.prismaService.aiGenerationJob.create({
                data: {
                    userId: params.userId,
                    toolId: params.toolId,
                    providerJobId: submitted.providerJobId,
                    status: JobStatus.PENDING,
                    tokenCost,
                    inputJson: toPersistedInputJson(input, {
                        includeFiles: true,
                    }),
                    prompt: jobPromptForDb(input),
                    notifyTelegram: params.notifyTelegram ?? true,
                    sessionId: params.sessionId ?? null,
                    statusMessageId: params.statusMessageId ?? null,
                    providerRetryCount: submitted.providerRetryCount,
                    providerRetryAt: submitted.providerRetryAt,
                },
            });
        } catch (error) {
            await this.tokenBillingService.refund(params.telegramId, tokenCost);
            throw error;
        }

        this.logger.info(
            {
                jobId: job.id,
                toolId: params.toolId,
                providerJobId: submitted.providerJobId,
                tokenCost,
                durationSeconds: input.durationSeconds,
            },
            `AI job created [${params.toolId}]`,
        );

        return { job, tokenCost, balance: deductResult.balance };
    }

    /**
     * Create a pending job after tokens were already settled by failover logic.
     */
    async createJobWithoutCharge(params: {
        userId: string;
        telegramId: string;
        toolId: AiToolId;
        input: AiGenerationInput;
        tokenCost: number;
        notifyTelegram?: boolean;
        sessionId?: string;
        failoverNotice?: string | null;
        failoverFromToolId?: string | null;
        failoverTriedToolIds?: string[];
    }) {
        const submitted = await this.submitOrQueueCapacityRetry(
            params.toolId,
            params.input,
            params.telegramId,
        );

        const job = await this.prismaService.aiGenerationJob.create({
            data: {
                userId: params.userId,
                toolId: params.toolId,
                providerJobId: submitted.providerJobId,
                status: JobStatus.PENDING,
                tokenCost: params.tokenCost,
                providerRetryCount: submitted.providerRetryCount,
                providerRetryAt: submitted.providerRetryAt,
                inputJson: toPersistedInputJson(params.input, {
                    includeFiles: true,
                }),
                prompt: jobPromptForDb(params.input),
                notifyTelegram: params.notifyTelegram ?? true,
                sessionId: params.sessionId ?? null,
                failoverNotice: params.failoverNotice ?? null,
                failoverFromToolId: params.failoverFromToolId ?? null,
                failoverTriedToolIds: params.failoverTriedToolIds ?? undefined,
            },
        });

        return { job, tokenCost: params.tokenCost };
    }

    /**
     * Attach the Telegram status message so job delivery can clean it up.
     * Used when the message is only sent after the job row exists (failover).
     */
    async setStatusMessageId(jobId: string, statusMessageId: number) {
        await this.prismaService.aiGenerationJob.update({
            where: { id: jobId },
            data: { statusMessageId },
        });
    }

    async reassignJobForFailover(params: {
        jobId: string;
        toolId: AiToolId;
        providerJobId: string;
        tokenCost: number;
        failoverNotice: string;
        failoverFromToolId: string;
        failoverTriedToolIds: string[];
    }) {
        await this.prismaService.aiGenerationJob.update({
            where: { id: params.jobId },
            data: {
                toolId: params.toolId,
                providerJobId: params.providerJobId,
                tokenCost: params.tokenCost,
                status: JobStatus.PENDING,
                errorMessage: null,
                pollAttempts: 0,
                pollErrorCount: 0,
                lastPolledAt: null,
                staleReminderSent: false,
                providerRetryCount: 0,
                providerRetryAt: null,
                failoverNotice: params.failoverNotice,
                failoverFromToolId: params.failoverFromToolId,
                failoverTriedToolIds: params.failoverTriedToolIds,
            },
        });
    }

    /** Persist a finished sync generation so mini-app history works for all tools. */
    async recordCompletedJob(params: {
        id?: string;
        userId: string;
        toolId: AiToolId;
        input: AiGenerationInput;
        resultUrl?: string | null;
        tokenCost: number;
        notifyTelegram?: boolean;
        sessionId?: string;
        failoverNotice?: string | null;
        failoverFromToolId?: string | null;
    }) {
        return this.prismaService.aiGenerationJob.create({
            data: {
                id: params.id,
                userId: params.userId,
                toolId: params.toolId,
                status: JobStatus.COMPLETED,
                tokenCost: params.tokenCost,
                inputJson: toPersistedInputJson(params.input, {
                    includeFiles: false,
                }),
                prompt: jobPromptForDb(params.input),
                resultUrl: params.resultUrl ?? null,
                notifyTelegram: params.notifyTelegram ?? true,
                sessionId: params.sessionId ?? null,
                failoverNotice: params.failoverNotice ?? null,
                failoverFromToolId: params.failoverFromToolId ?? null,
            },
        });
    }

    /**
     * Lightweight history list: never read full inputJson / resultUrl — those
     * columns hold multi-MB buffers. File counts are loaded via a scalar-only
     * JSON extract so retry can warn when attachments are gone.
     */
    async listJobsForUser(params: {
        userId: string;
        toolId?: string;
        toolIds?: string[];
        take?: number;
    }): Promise<JobListItem[]> {
        const jobs = await this.prismaService.aiGenerationJob.findMany({
            where: {
                userId: params.userId,
                ...(params.toolId ? { toolId: params.toolId } : {}),
                ...(params.toolIds?.length && !params.toolId
                    ? { toolId: { in: params.toolIds } }
                    : {}),
            },
            orderBy: { createdAt: 'desc' },
            take: params.take ?? 30,
            select: {
                id: true,
                toolId: true,
                status: true,
                resultJson: true,
                providerJobId: true,
                errorMessage: true,
                tokenCost: true,
                prompt: true,
                sessionId: true,
                failoverNotice: true,
                failoverFromToolId: true,
                createdAt: true,
                updatedAt: true,
            },
        });

        const fileCounts = await this.inputFileCountsByIds(
            jobs.map((job) => job.id),
        );

        return jobs.map((job) => ({
            id: job.id,
            toolId: job.toolId,
            status: job.status,
            resultUrl: null,
            hasResult: job.status === JobStatus.COMPLETED,
            resultJson: job.resultJson,
            providerJobId: job.providerJobId,
            errorMessage: job.errorMessage,
            tokenCost: job.tokenCost,
            prompt: stripAttachmentMentionManifest(job.prompt ?? ''),
            sessionId: job.sessionId,
            failoverNotice: job.failoverNotice,
            failoverFromToolId: job.failoverFromToolId,
            inputFileCount: fileCounts.get(job.id) ?? 0,
            createdAt: job.createdAt,
            updatedAt: job.updatedAt,
        }));
    }

    /** Scalar extract only — avoids loading base64 file buffers into Node. */
    private async inputFileCountsByIds(
        ids: string[],
    ): Promise<Map<string, number>> {
        if (!ids.length) return new Map();
        const rows = await this.prismaService.$queryRaw<
            Array<{ id: string; cnt: number | null }>
        >`
            SELECT id,
                COALESCE(
                    NULLIF(("inputJson"->>'fileCount'), '')::int,
                    CASE
                        WHEN "inputJson" ? 'files'
                            THEN jsonb_array_length("inputJson"->'files')
                        ELSE 0
                    END
                ) AS cnt
            FROM ai_generation_jobs
            WHERE id IN (${Prisma.join(ids)})
        `;
        return new Map(
            rows.map((row) => [row.id, Math.max(0, Number(row.cnt) || 0)]),
        );
    }

    /**
     * Drop binary payloads once the job can no longer failover.
     * Keep fileCount / fileMimeTypes so the mini-app can warn on "Повторить".
     */
    private async stripInputFiles(jobId: string) {
        await this.prismaService.$executeRaw`
            UPDATE ai_generation_jobs
            SET "inputJson" = (
                ("inputJson" - 'files')
                || jsonb_build_object(
                    'fileCount',
                    COALESCE(
                        NULLIF(("inputJson"->>'fileCount'), '')::int,
                        jsonb_array_length("inputJson"->'files')
                    ),
                    'fileMimeTypes',
                    COALESCE(
                        "inputJson"->'fileMimeTypes',
                        (
                            SELECT COALESCE(jsonb_agg(elem->>'mimeType'), '[]'::jsonb)
                            FROM jsonb_array_elements("inputJson"->'files') AS elem
                        )
                    )
                )
            )
            WHERE id = ${jobId}
              AND "inputJson" ? 'files'
        `;
    }

    async getPendingJobs() {
        return this.prismaService.aiGenerationJob.findMany({
            where: {
                status: { in: [JobStatus.PENDING, JobStatus.PROCESSING] },
                OR: [
                    { providerRetryAt: null },
                    { providerRetryAt: { lte: new Date() } },
                ],
            },
            include: {
                user: {
                    select: {
                        telegramId: true,
                        language: true,
                        autoModelFailover: true,
                    },
                },
            },
            orderBy: { createdAt: 'asc' },
            take: AI_JOB_POLL_BATCH_SIZE,
        });
    }

    async getStuckJobStats() {
        const cutoff = new Date(Date.now() - AI_JOB_MAX_AGE_MS);
        const [pendingCount, processingCount, staleCount] = await Promise.all([
            this.prismaService.aiGenerationJob.count({
                where: { status: JobStatus.PENDING },
            }),
            this.prismaService.aiGenerationJob.count({
                where: { status: JobStatus.PROCESSING },
            }),
            this.prismaService.aiGenerationJob.count({
                where: {
                    status: { in: [JobStatus.PENDING, JobStatus.PROCESSING] },
                    createdAt: { lt: cutoff },
                },
            }),
        ]);

        return { pendingCount, processingCount, staleCount };
    }

    async recordPollAttempt(jobId: string, pollError = false) {
        await this.prismaService.aiGenerationJob.update({
            where: { id: jobId },
            data: {
                pollAttempts: { increment: 1 },
                lastPolledAt: new Date(),
                ...(pollError
                    ? { pollErrorCount: { increment: 1 } }
                    : { pollErrorCount: 0 }),
            },
        });
    }

    async failStuckJobs(params: { maxAgeMs?: number; errorMessage: string }) {
        const cutoff = new Date(
            Date.now() - (params.maxAgeMs ?? AI_JOB_MAX_AGE_MS),
        );

        const stuck = await this.prismaService.aiGenerationJob.findMany({
            where: {
                status: { in: [JobStatus.PENDING, JobStatus.PROCESSING] },
                createdAt: { lt: cutoff },
            },
            include: {
                user: {
                    select: {
                        telegramId: true,
                        language: true,
                        autoModelFailover: true,
                    },
                },
            },
        });

        if (!stuck.length) {
            return [];
        }

        // Do not flip statuses here: the caller fails each job through
        // failJobWithRefund, whose guarded transition makes sure a job that
        // completed meanwhile is neither failed nor refunded.
        this.logger.warn(
            {
                count: stuck.length,
                jobIds: stuck.map((j) => j.id),
                toolIds: stuck.map((j) => j.toolId),
            },
            'AI jobs exceeded max age — failing with refund',
        );

        return stuck;
    }

    async getJobsNeedingStaleReminder(thresholdMs: number) {
        const cutoff = new Date(Date.now() - thresholdMs);

        return this.prismaService.aiGenerationJob.findMany({
            where: {
                status: { in: [JobStatus.PENDING, JobStatus.PROCESSING] },
                createdAt: { lt: cutoff },
                staleReminderSent: false,
                notifyTelegram: true,
            },
            include: {
                user: {
                    select: {
                        telegramId: true,
                        language: true,
                        autoModelFailover: true,
                    },
                },
            },
            take: 20,
        });
    }

    async markStaleReminderSent(jobId: string) {
        await this.prismaService.aiGenerationJob.update({
            where: { id: jobId },
            data: { staleReminderSent: true },
        });
    }

    async getCompletedJobForUser(jobId: string, userId: string) {
        return this.prismaService.aiGenerationJob.findFirst({
            where: {
                id: jobId,
                userId,
                status: JobStatus.COMPLETED,
            },
            select: {
                id: true,
                toolId: true,
                providerJobId: true,
                resultUrl: true,
                resultJson: true,
                inputJson: true,
                sessionId: true,
            },
        });
    }

    /**
     * Move a job to a new status only from a state that allows it, in one
     * conditional UPDATE. Returns false when another worker already moved the
     * job (completed, failed, refunded), so callers must not act on it again.
     */
    async updateJobStatus(
        jobId: string,
        status: JobStatus,
        data?: {
            resultUrl?: string;
            resultJson?: unknown;
            errorMessage?: string;
            rawError?: string;
        },
        options?: { skipFileStrip?: boolean },
    ): Promise<boolean> {
        const allowedFrom = AiJobService.allowedFromStatuses(status);
        const result = await this.prismaService.aiGenerationJob.updateMany({
            where: { id: jobId, status: { in: allowedFrom } },
            data: {
                status,
                resultUrl: data?.resultUrl,
                ...(data?.resultJson !== undefined
                    ? { resultJson: data.resultJson as object }
                    : {}),
                errorMessage: data?.errorMessage,
                rawError: data?.rawError?.slice(0, 2000),
            },
        });

        if (result.count === 0) {
            this.logger.warn(
                { jobId, status },
                'Job status transition skipped: job is no longer active',
            );
            return false;
        }

        if (
            !options?.skipFileStrip &&
            (status === JobStatus.COMPLETED || status === JobStatus.FAILED)
        ) {
            await this.stripInputFilesSafely(jobId);
        }
        return true;
    }

    private static allowedFromStatuses(status: JobStatus): JobStatus[] {
        return status === JobStatus.PROCESSING
            ? [JobStatus.PENDING]
            : [JobStatus.PENDING, JobStatus.PROCESSING];
    }

    async scheduleCapacityRetry(jobId: string, retryCount: number) {
        const retry = nextCapacityRetry(retryCount);
        if (retry.action === 'give_up') {
            return null;
        }

        await this.prismaService.aiGenerationJob.update({
            where: { id: jobId },
            data: {
                status: JobStatus.PROCESSING,
                errorMessage: null,
                providerRetryCount: retry.retryCount,
                providerRetryAt: retry.retryAt,
            },
        });

        this.logger.warn(
            {
                jobId,
                retryCount: retry.retryCount,
                retryAt: retry.retryAt.toISOString(),
            },
            'Provider silent resubmit scheduled',
        );

        return retry;
    }

    async resubmitAfterCapacityRetry(params: {
        jobId: string;
        toolId: AiToolId;
        inputJson: unknown;
        retryCount: number;
    }): Promise<'submitted' | 'rescheduled' | 'give_up' | { error: string }> {
        const input = reviveGenerationInput(params.inputJson);

        try {
            const providerJob = await this.aiService.createJob(
                params.toolId,
                input,
            );
            await this.prismaService.aiGenerationJob.update({
                where: { id: params.jobId },
                data: {
                    providerJobId: providerJob.providerJobId,
                    status: JobStatus.PENDING,
                    errorMessage: null,
                    providerRetryAt: null,
                    pollAttempts: 0,
                    pollErrorCount: 0,
                    lastPolledAt: null,
                },
            });
            this.logger.info(
                {
                    jobId: params.jobId,
                    toolId: params.toolId,
                    providerJobId: providerJob.providerJobId,
                    retryCount: params.retryCount,
                },
                'Provider capacity retry submitted',
            );
            return 'submitted';
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            if (!isSilentProviderResubmitError(message)) {
                return { error: message };
            }
            const retry = await this.scheduleCapacityRetry(
                params.jobId,
                params.retryCount,
            );
            return retry ? 'rescheduled' : 'give_up';
        }
    }

    private withBillingDuration(
        toolId: AiToolId,
        input: AiGenerationInput,
    ): AiGenerationInput {
        if (!isVideoFlowTool(toolId)) {
            return input;
        }

        return {
            ...input,
            durationSeconds: resolveBillingDurationSeconds(toolId, input),
        };
    }

    private async submitOrQueueCapacityRetry(
        toolId: AiToolId,
        input: AiGenerationInput,
        telegramId: string,
    ): Promise<{
        providerJobId: string | null;
        providerRetryCount: number;
        providerRetryAt: Date | null;
    }> {
        const retry = nextCapacityRetry(0);
        try {
            const providerJob = await this.aiService.createJob(toolId, input, {
                telegramId,
                queueCapacityRetry: retry.action === 'retry',
            });
            return {
                providerJobId: providerJob.providerJobId,
                providerRetryCount: 0,
                providerRetryAt: null,
            };
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            if (
                !isProviderCapacityError(message) ||
                retry.action === 'give_up'
            ) {
                throw error;
            }
            this.logger.warn(
                { toolId, retryCount: retry.retryCount },
                'Provider at capacity on create — queued silent retry',
            );
            return {
                providerJobId: null,
                providerRetryCount: retry.retryCount,
                providerRetryAt: retry.retryAt,
            };
        }
    }

    async failJobWithRefund(params: {
        jobId: string;
        telegramId: string;
        tokenCost: number;
        errorMessage: string;
        /** Provider's own text, kept for the CRM. */
        rawError?: string;
        /** Plain-text note shown with the error after tokens are back. */
        refundNote?: string;
    }) {
        // Mark failed before touching the heavy input JSON. JPEG / duration
        // rejects always carry the original photo or video, and rewriting that
        // row used to throw before the refund ran.
        const transitioned = await this.updateJobStatus(
            params.jobId,
            JobStatus.FAILED,
            { errorMessage: params.errorMessage, rawError: params.rawError },
            { skipFileStrip: true },
        );
        if (!transitioned) {
            // Already completed or failed (and refunded) by another path.
            return false;
        }

        if (params.tokenCost > 0) {
            await this.tokenBillingService.refund(
                params.telegramId,
                params.tokenCost,
            );

            if (params.refundNote) {
                await this.prismaService.aiGenerationJob
                    .update({
                        where: { id: params.jobId },
                        data: {
                            errorMessage: `${params.errorMessage}\n\n${params.refundNote}`,
                        },
                    })
                    .catch((error: unknown) => {
                        this.logger.warn(
                            {
                                jobId: params.jobId,
                                err:
                                    error instanceof Error
                                        ? error.message
                                        : String(error),
                            },
                            'Tokens refunded, but failed to append the refund note',
                        );
                    });
            }
        }

        await this.stripInputFilesSafely(params.jobId);
        return true;
    }

    private async stripInputFilesSafely(jobId: string) {
        try {
            await this.stripInputFiles(jobId);
        } catch (error) {
            this.logger.warn(
                {
                    jobId,
                    err: error instanceof Error ? error.message : String(error),
                },
                'Failed to strip job input files after terminal status',
            );
        }
    }
}
