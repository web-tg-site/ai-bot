/* eslint-disable @typescript-eslint/require-await -- async mocks mirror the real service signatures */
import { AiJobService } from './ai-job.service';
import { AiToolId } from '../types/ai-tool-id.enum';
import { JobStatus } from '@/generated/prisma/enums';

/**
 * Billing race guards: tokens are reserved before the paid provider call,
 * and terminal status transitions (and their refunds) happen at most once.
 */
describe('AiJobService billing races', () => {
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

    function makeService(
        balance: { value: number },
        initialStatus: JobStatus = JobStatus.PENDING,
    ) {
        const job = { status: initialStatus };
        const aiService = {
            createJob: jest.fn().mockResolvedValue({ providerJobId: 'prov-1' }),
        };
        // atomic like the real updateMany(... tokenLeft gte ...)
        const commit = jest.fn(async (_t: string, cost: number) => {
            if (balance.value < cost)
                return { success: false, balance: balance.value };
            balance.value -= cost;
            return { success: true, balance: balance.value };
        });
        const billing = {
            calculateCost: jest.fn().mockReturnValue(100),
            reserve: commit,
            commit,
            refund: jest.fn(async (_t: string, amount: number) => {
                balance.value += amount;
                return { success: true, balance: balance.value };
            }),
        };
        const prisma = {
            aiGenerationJob: {
                create: jest.fn().mockResolvedValue({ id: 'job-1' }),
                update: jest.fn().mockResolvedValue({}),
                // conditional UPDATE: only matches while the status is allowed
                updateMany: jest.fn(
                    async (args: {
                        where: { status: { in: JobStatus[] } };
                        data: { status: JobStatus };
                    }) => {
                        if (!args.where.status.in.includes(job.status)) {
                            return { count: 0 };
                        }
                        job.status = args.data.status;
                        return { count: 1 };
                    },
                ),
            },
            $executeRaw: jest.fn().mockResolvedValue(0),
        };
        const service = new AiJobService(
            prisma as never,
            aiService as never,
            billing as never,
            logger as never,
        );
        return { service, aiService, billing, prisma, job };
    }

    const params = {
        userId: 'u1',
        telegramId: '42',
        toolId: AiToolId.KLING,
        input: { prompt: 'cat', durationSeconds: 5 } as never,
        notifyTelegram: false,
    };

    it('two parallel requests with balance for one: only one reaches the provider', async () => {
        const balance = { value: 100 };
        const { service, aiService } = makeService(balance);

        const results = await Promise.allSettled([
            service.createJob(params),
            service.createJob(params),
        ]);

        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(aiService.createJob).toHaveBeenCalledTimes(1);
        expect(balance.value).toBe(0);
    });

    it('provider error on create returns the reserved tokens', async () => {
        const balance = { value: 100 };
        const { service, aiService } = makeService(balance);
        aiService.createJob.mockRejectedValueOnce(new Error('boom'));

        await expect(service.createJob(params)).rejects.toThrow('boom');
        expect(balance.value).toBe(100);
    });

    it('failJobWithRefund refunds only once for the same job', async () => {
        const balance = { value: 0 };
        const { service } = makeService(balance);
        const p = {
            jobId: 'job-1',
            telegramId: '42',
            tokenCost: 100,
            errorMessage: 'timeout',
        };
        await expect(service.failJobWithRefund(p)).resolves.toBe(true);
        await expect(service.failJobWithRefund(p)).resolves.toBe(false);
        expect(balance.value).toBe(100);
    });

    it('a COMPLETED job can not be failed or refunded afterwards', async () => {
        const balance = { value: 0 };
        const { service, job } = makeService(balance, JobStatus.COMPLETED);

        await expect(
            service.updateJobStatus(
                'job-1',
                JobStatus.FAILED,
                {},
                { skipFileStrip: true },
            ),
        ).resolves.toBe(false);
        await service.failJobWithRefund({
            jobId: 'job-1',
            telegramId: '42',
            tokenCost: 100,
            errorMessage: 'timeout',
        });
        expect(job.status).toBe(JobStatus.COMPLETED);
        expect(balance.value).toBe(0);
    });

    it('a job failed by timeout is not completed later', async () => {
        const { service, job } = makeService({ value: 0 }, JobStatus.FAILED);
        await expect(
            service.updateJobStatus('job-1', JobStatus.COMPLETED, {
                resultUrl: 'https://x',
            }),
        ).resolves.toBe(false);
        expect(job.status).toBe(JobStatus.FAILED);
    });
});
