import { AiJobCron } from './ai-job.cron';

/**
 * A job queued for a silent resubmit (provider said "no capacity" on create)
 * has no providerJobId. The cron used to skip such jobs, so the resubmit never
 * ran and the job hung until the 6-hour sweep.
 */
describe('AiJobCron capacity retry of jobs without a provider job', () => {
    const makeJob = (ageMs: number) => ({
        id: 'job-1',
        toolId: 'veo',
        status: 'PENDING',
        providerJobId: null,
        providerRetryCount: 1,
        providerRetryAt: new Date(Date.now() - 1_000),
        createdAt: new Date(Date.now() - ageMs),
        tokenCost: 200,
        inputJson: { prompt: 'p' },
        notifyTelegram: true,
        statusMessageId: null,
        pollErrorCount: 0,
        user: { telegramId: '42', language: 'RU', autoModelFailover: true },
    });

    function setup(job: ReturnType<typeof makeJob>) {
        const aiJobService = {
            getStuckJobStats: jest.fn().mockResolvedValue({ staleCount: 0 }),
            failStuckJobs: jest.fn().mockResolvedValue([]),
            getJobsNeedingStaleReminder: jest.fn().mockResolvedValue([]),
            getPendingJobs: jest.fn().mockResolvedValue([job]),
            resubmitAfterCapacityRetry: jest
                .fn()
                .mockResolvedValue('submitted'),
            failJobWithRefund: jest.fn().mockResolvedValue(true),
        };
        const botService = {
            sendMessage: jest.fn().mockResolvedValue(undefined),
            deleteMessage: jest.fn().mockResolvedValue(undefined),
        };
        const logger = {
            info: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
            debug: jest.fn(),
        };
        const cron = new AiJobCron(
            logger as never,
            aiJobService as never,
            { getJobStatus: jest.fn() } as never,
            {} as never,
            { notifyGenerationFailure: jest.fn() } as never,
            {} as never,
            {} as never,
            { get: () => botService } as never,
        );
        return { cron, aiJobService };
    }

    it('resubmits a freshly queued job', async () => {
        const { cron, aiJobService } = setup(makeJob(2 * 60 * 1000));

        await cron.pollPendingJobs();

        expect(aiJobService.resubmitAfterCapacityRetry).toHaveBeenCalledWith(
            expect.objectContaining({ jobId: 'job-1', retryCount: 1 }),
        );
        expect(aiJobService.failJobWithRefund).not.toHaveBeenCalled();
    });

    it('fails a long-stuck queued job with a refund instead of submitting it', async () => {
        const { cron, aiJobService } = setup(makeJob(4 * 60 * 60 * 1000));

        await cron.pollPendingJobs();

        expect(aiJobService.resubmitAfterCapacityRetry).not.toHaveBeenCalled();
        expect(aiJobService.failJobWithRefund).toHaveBeenCalledWith(
            expect.objectContaining({ jobId: 'job-1', tokenCost: 200 }),
        );
    });
});
