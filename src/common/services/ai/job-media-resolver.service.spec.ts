import { ConfigService } from '@nestjs/config';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobMediaResolverService } from './job-media-resolver.service';
import { AiGenerationResult, AiToolId } from './types';

describe('Generation archive', () => {
    let storage: string;

    const createResolver = () =>
        new JobMediaResolverService(
            ...([
                {},
                {},
                {},
                { put: jest.fn() },
                {},
                {},
                {},
                new ConfigService({ RAILWAY_VOLUME_MOUNT_PATH: storage }),
            ] as unknown as ConstructorParameters<
                typeof JobMediaResolverService
            >),
        );

    beforeEach(async () => {
        storage = await mkdtemp(join(tmpdir(), 'generation-archive-test-'));
    });

    afterEach(async () => {
        await rm(storage, { recursive: true, force: true });
    });

    it('publishes one archive and serves its primary file after a restart', async () => {
        const job = {
            id: 'job-1',
            toolId: AiToolId.ELEVENLABS_VOICE,
            providerJobId: null,
            resultUrl: 'https://example.invalid/expired.mp3',
        };
        const result: AiGenerationResult = {
            type: 'audio',
            buffer: Buffer.from('audio'),
            mimeType: 'audio/mpeg',
            additionalUrls: ['data:audio/mpeg;base64,c2Vjb25k'],
        };
        await Promise.all([
            createResolver().archiveGeneration(job, result),
            createResolver().archiveGeneration(job, result),
        ]);

        const root = join(storage, 'generation-results');
        const directories = await readdir(root);
        expect(directories).toHaveLength(1);
        expect(
            await readFile(join(root, directories[0], 'asset-1.mp3'), 'utf8'),
        ).toBe('second');
        await expect(
            createResolver().resolveCompletedJobMedia(job),
        ).resolves.toEqual({
            buffer: result.buffer,
            mimeType: 'audio/mpeg',
        });
    });

    it('does not publish a partial archive when an asset fails', async () => {
        const job = {
            id: 'incomplete-job',
            toolId: AiToolId.ELEVENLABS_VOICE,
            providerJobId: null,
        };
        const resolver = createResolver();
        await expect(
            resolver.archiveGeneration(job, {
                type: 'audio',
                buffer: Buffer.from('audio'),
                mimeType: 'audio/mpeg',
                images: [{ buffer: Buffer.alloc(0), mimeType: 'image/png' }],
            }),
        ).rejects.toThrow('empty file');
        await expect(resolver.hasArchivedMedia(job.id)).resolves.toBe(false);
        await expect(
            readdir(join(storage, 'generation-results')),
        ).resolves.toEqual([]);
    });
});
