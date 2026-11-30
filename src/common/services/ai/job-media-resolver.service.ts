import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import {
    mkdir,
    mkdtemp,
    readFile,
    rename,
    rm,
    writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { AiGenerationResult, AiToolId } from './types';
import { getToolById } from '@/common/config/ai-tools.registry';
import {
    downloadRemoteFile,
    getAuthHeadersForUrl,
} from '@/common/utils/download-remote-file';
import { parseDataUrl } from '@/common/utils/parse-data-url';
import {
    ELEVENLABS_DUBBING_RESULT_PREFIX,
    ElevenLabsProvider,
    isElevenLabsDubbingResultUrl,
} from './providers/elevenlabs.provider';
import { HiggsfieldProvider } from './providers/higgsfield.provider';
import { GoogleProvider } from './providers/google.provider';
import { KlingProvider } from './providers/kling.provider';
import { BytePlusProvider } from './providers/byteplus.provider';
import { TopazProvider } from './providers/topaz.provider';
import { TempPublicMediaService } from './temp-public-media.service';
import { transcodeVideoToH264 } from '@/common/utils/transcode-video-h264';

export type ResolvedJobMedia = {
    buffer: Buffer;
    mimeType: string;
};

type ArchiveAsset = { filename: string; mimeType: string };
type ArchiveManifest = { primary: ArchiveAsset | null };

export function canResolveJobMedia(job: {
    resultUrl: string | null;
    providerJobId: string | null;
    toolId: string;
}): boolean {
    return Boolean(
        job.resultUrl ||
        (job.toolId === String(AiToolId.VEO) &&
            job.providerJobId?.startsWith('projects/')),
    );
}

@Injectable()
export class JobMediaResolverService {
    private static readonly MEDIA_CACHE_MAX = 80;
    private static readonly MEDIA_CACHE_MAX_BYTES = 200 * 1024 * 1024;
    private readonly mediaCache = new Map<
        string,
        { buffer: Buffer; mimeType: string; accessedAt: number }
    >();
    private mediaCacheBytes = 0;
    private readonly klingArchiveDir: string;
    private readonly generationArchiveDir: string;

    constructor(
        private readonly bytePlusProvider: BytePlusProvider,
        private readonly elevenLabsProvider: ElevenLabsProvider,
        private readonly higgsfieldProvider: HiggsfieldProvider,
        private readonly tempPublicMedia: TempPublicMediaService,
        private readonly topazProvider: TopazProvider,
        private readonly googleProvider: GoogleProvider,
        private readonly klingProvider: KlingProvider,
        config: ConfigService,
    ) {
        const storageRoot =
            config.get<string>('RAILWAY_VOLUME_MOUNT_PATH') ||
            config.get<string>('VOICE_PREVIEWS_DIR') ||
            join(process.cwd(), 'storage');
        this.klingArchiveDir = join(storageRoot, 'kling-results');
        this.generationArchiveDir =
            config.get<string>('GENERATION_RESULTS_DIR') ||
            join(storageRoot, 'generation-results');
    }

    async resolveCompletedJobMedia(job: {
        id: string;
        resultUrl: string | null;
        providerJobId: string | null;
        toolId: AiToolId;
    }): Promise<ResolvedJobMedia> {
        const cached = this.getCachedMedia(job.id);
        if (cached) {
            return cached;
        }

        const archived = await this.readArchivedGeneration(job.id);
        const jobLocal =
            archived ??
            (this.isKlingVideo(job.toolId)
                ? await this.archiveKlingVideo(job)
                : this.tempPublicMedia.getByJobId(job.id));
        const raw = jobLocal
            ? {
                  buffer: jobLocal.buffer,
                  mimeType: jobLocal.mimeType,
              }
            : job.resultUrl
              ? await this.resolveJobMedia(
                    job.resultUrl,
                    job.providerJobId,
                    job.toolId,
                )
              : await this.resolveVertexVeoMedia(job.toolId, job.providerJobId);

        const media = await this.prepareWebPlayback(job.toolId, raw);
        this.setCachedMedia(job.id, media.buffer, media.mimeType);
        this.tempPublicMedia.put({
            buffer: media.buffer,
            mimeType: media.mimeType,
            fileName: `generation-${job.id.slice(0, 8)}`,
            jobId: job.id,
        });

        return media;
    }

    async archiveGeneration(
        job: {
            id: string;
            toolId: AiToolId;
            providerJobId: string | null;
            resultUrl?: string | null;
        },
        result: AiGenerationResult,
    ): Promise<ResolvedJobMedia | null> {
        const directory = this.generationDirectory(job.id);
        const existing = await this.readArchiveManifest(directory);
        if (existing) return this.readArchivedGeneration(job.id, existing);

        await mkdir(this.generationArchiveDir, {
            recursive: true,
            mode: 0o700,
        });
        const staging = await mkdtemp(
            join(this.generationArchiveDir, '.pending-'),
        );
        try {
            const resultUrl = job.resultUrl ?? result.url;
            const firstImage = result.images?.[0];
            const media = result.buffer?.length
                ? {
                      buffer: result.buffer,
                      mimeType: result.mimeType ?? 'application/octet-stream',
                  }
                : (firstImage ??
                  (result.voiceBuffer?.length
                      ? {
                            buffer: result.voiceBuffer,
                            mimeType: result.voiceMimeType ?? 'audio/mpeg',
                        }
                      : resultUrl
                        ? await this.resolveJobMedia(
                              resultUrl,
                              job.providerJobId,
                              job.toolId,
                          )
                        : job.toolId === AiToolId.VEO &&
                            job.providerJobId?.startsWith('projects/')
                          ? await this.resolveVertexVeoMedia(
                                job.toolId,
                                job.providerJobId,
                            )
                          : null));

            const primary = media
                ? await this.writeArchiveAsset(staging, 'result', media)
                : null;
            const assets: ArchiveAsset[] = [];
            for (const [index, image] of (result.images ?? []).entries()) {
                if (image === firstImage && media === firstImage) continue;
                assets.push(
                    await this.writeArchiveAsset(
                        staging,
                        `image-${index + 1}`,
                        image,
                    ),
                );
            }
            if (
                result.voiceBuffer?.length &&
                media?.buffer !== result.voiceBuffer
            ) {
                assets.push(
                    await this.writeArchiveAsset(staging, 'voice', {
                        buffer: result.voiceBuffer,
                        mimeType: result.voiceMimeType ?? 'audio/mpeg',
                    }),
                );
            }
            const details = result.resultJson;
            const additionalUrls = new Set([
                ...(result.additionalUrls ?? []),
                details?.gridUrl,
                ...(details?.images ?? []),
                ...(details?.tracks ?? []).flatMap((track) => [
                    track.audioUrl,
                    track.imageUrl,
                ]),
            ]);
            additionalUrls.delete(resultUrl);
            for (const url of additionalUrls) {
                if (!url) continue;
                const asset =
                    parseDataUrl(url) ??
                    (await downloadRemoteFile(url, getAuthHeadersForUrl(url)));
                assets.push(
                    await this.writeArchiveAsset(
                        staging,
                        `asset-${assets.length + 1}`,
                        asset,
                    ),
                );
            }
            if (result.text) {
                assets.push(
                    await this.writeArchiveAsset(staging, 'text', {
                        buffer: Buffer.from(result.text),
                        mimeType: 'text/plain',
                    }),
                );
            }
            await writeFile(
                join(staging, 'manifest.json'),
                JSON.stringify({
                    id: job.id,
                    toolId: job.toolId,
                    primary,
                    assets,
                }),
            );
            try {
                await rename(staging, directory);
            } catch (error) {
                // Another worker may have finished archiving this generation.
                const published = await this.readArchiveManifest(directory);
                if (!published) throw error;
                return this.readArchivedGeneration(job.id, published);
            }
            return media;
        } finally {
            await rm(staging, { recursive: true, force: true });
        }
    }

    private generationDirectory(jobId: string): string {
        return join(
            this.generationArchiveDir,
            createHash('sha256').update(jobId).digest('hex'),
        );
    }

    async hasArchivedMedia(jobId: string): Promise<boolean> {
        const manifest = await this.readArchiveManifest(
            this.generationDirectory(jobId),
        );
        return Boolean(manifest?.primary);
    }

    private async writeArchiveAsset(
        directory: string,
        name: string,
        media: ResolvedJobMedia,
    ): Promise<ArchiveAsset> {
        if (!media.buffer.length)
            throw new Error('Generation archive received an empty file');
        const subtype = media.mimeType.split(';')[0].split('/')[1];
        const extension =
            subtype === 'mpeg' && media.mimeType.startsWith('audio/')
                ? 'mp3'
                : subtype === 'plain'
                  ? 'txt'
                  : subtype && /^[a-z0-9]+$/i.test(subtype)
                    ? subtype
                    : 'bin';
        const filename = `${name}.${extension}`;
        await writeFile(join(directory, filename), media.buffer);
        return { filename, mimeType: media.mimeType };
    }

    private async readArchiveManifest(
        directory: string,
    ): Promise<ArchiveManifest | null> {
        const manifest = await readFile(
            join(directory, 'manifest.json'),
            'utf8',
        ).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return null;
        });
        return manifest ? (JSON.parse(manifest) as ArchiveManifest) : null;
    }

    private async readArchivedGeneration(
        jobId: string,
        existing?: ArchiveManifest,
    ): Promise<ResolvedJobMedia | null> {
        const directory = this.generationDirectory(jobId);
        const manifest =
            existing ?? (await this.readArchiveManifest(directory));
        if (!manifest?.primary) return null;
        return {
            buffer: await readFile(join(directory, manifest.primary.filename)),
            mimeType: manifest.primary.mimeType,
        };
    }

    async archiveKlingVideo(
        job: {
            id: string;
            resultUrl: string | null | undefined;
            providerJobId: string | null;
            toolId: AiToolId;
        },
        generatedBuffer?: Buffer,
    ): Promise<ResolvedJobMedia | null> {
        if (!this.isKlingVideo(job.toolId)) return null;

        const filename = createHash('sha256').update(job.id).digest('hex');
        const file = join(this.klingArchiveDir, `${filename}.mp4`);
        const stored = await readFile(file).catch(
            (error: NodeJS.ErrnoException) => {
                if (error.code !== 'ENOENT') throw error;
                return null;
            },
        );
        if (stored?.length) return { buffer: stored, mimeType: 'video/mp4' };

        let buffer = generatedBuffer;
        if (!buffer?.length && job.resultUrl) {
            try {
                ({ buffer } = await this.resolveJobMedia(
                    job.resultUrl,
                    job.providerJobId,
                    job.toolId,
                ));
            } catch (error) {
                if (!job.providerJobId) throw error;
            }
        }
        if (!buffer?.length && job.providerJobId) {
            const { result } = await this.klingProvider.getJobStatus(
                job.providerJobId,
            );
            buffer = result?.buffer;
        }
        if (!buffer?.length)
            throw new Error('Не удалось сохранить видео Kling');

        await mkdir(this.klingArchiveDir, { recursive: true });
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await writeFile(temporary, buffer);
            await rename(temporary, file);
        } finally {
            await rm(temporary, { force: true });
        }
        return { buffer, mimeType: 'video/mp4' };
    }

    private isKlingVideo(toolId: AiToolId): boolean {
        return toolId === AiToolId.KLING || toolId === AiToolId.KLING_MOTION;
    }

    private async resolveVertexVeoMedia(
        toolId: AiToolId,
        providerJobId: string | null,
    ): Promise<ResolvedJobMedia> {
        if (toolId === AiToolId.VEO && providerJobId?.startsWith('projects/')) {
            const { result } =
                await this.googleProvider.getJobStatus(providerJobId);
            if (result?.buffer?.length) {
                return {
                    buffer: result.buffer,
                    mimeType: result.mimeType ?? 'video/mp4',
                };
            }
        }
        throw new Error('Файл не найден');
    }

    async resolveJobMedia(
        resultUrl: string,
        providerJobId: string | null,
        toolId: AiToolId,
    ): Promise<ResolvedJobMedia> {
        const buffered = await this.resolveBufferedJobMedia(
            resultUrl,
            providerJobId,
            toolId,
        );
        if (buffered) {
            return buffered;
        }

        try {
            return await downloadRemoteFile(
                resultUrl,
                getAuthHeadersForUrl(resultUrl),
            );
        } catch (remoteError) {
            if (this.isKlingVideo(toolId) && providerJobId) {
                const { result } =
                    await this.klingProvider.getJobStatus(providerJobId);
                if (result?.buffer?.length) {
                    return {
                        buffer: result.buffer,
                        mimeType: result.mimeType ?? 'video/mp4',
                    };
                }
            }
            if (toolId === AiToolId.TOPAZ && providerJobId) {
                const refreshed =
                    await this.topazProvider.fetchResultMedia(providerJobId);
                if (refreshed) {
                    return refreshed;
                }
            }
            if (toolId === AiToolId.SEEDANCE && providerJobId) {
                const status =
                    await this.bytePlusProvider.getJobStatus(providerJobId);
                if (status.result?.buffer) {
                    return {
                        buffer: status.result.buffer,
                        mimeType: status.result.mimeType ?? 'video/mp4',
                    };
                }
            }
            throw remoteError;
        }
    }

    /** Returns buffer for data URLs and ElevenLabs dubbing; null for streamable remote URLs. */
    async resolveBufferedJobMedia(
        resultUrl: string,
        providerJobId: string | null,
        toolId?: AiToolId,
    ): Promise<ResolvedJobMedia | null> {
        const dataUrl = parseDataUrl(resultUrl);
        if (dataUrl) {
            return { buffer: dataUrl.buffer, mimeType: dataUrl.mimeType };
        }

        if (
            toolId === AiToolId.SEEDANCE &&
            providerJobId &&
            /bytepluses?\.com|byteplus|tos-cn|tos-ap|ark\./i.test(resultUrl)
        ) {
            const status =
                await this.bytePlusProvider.getJobStatus(providerJobId);
            if (status.result?.buffer) {
                return {
                    buffer: status.result.buffer,
                    mimeType: status.result.mimeType ?? 'video/mp4',
                };
            }
        }

        if (isElevenLabsDubbingResultUrl(resultUrl) && providerJobId) {
            const parsed = this.parseElevenLabsDubbingUrl(resultUrl);
            const downloaded =
                await this.elevenLabsProvider.downloadDubbingResult(
                    providerJobId,
                    {
                        type: parsed.mimeType.startsWith('video/')
                            ? 'video'
                            : 'audio',
                        url: resultUrl,
                        mimeType: parsed.mimeType,
                    },
                );
            if (!downloaded.buffer || !downloaded.mimeType) {
                throw new Error('Empty dubbing result');
            }
            return {
                buffer: downloaded.buffer,
                mimeType: downloaded.mimeType,
            };
        }

        if (toolId === AiToolId.HIGGSFIELD && providerJobId) {
            return this.higgsfieldProvider.fetchResultMedia(providerJobId);
        }

        if (toolId === AiToolId.TOPAZ && providerJobId) {
            return this.topazProvider.fetchResultMedia(providerJobId);
        }

        return null;
    }

    resolveMediaType(
        toolId: AiToolId,
        mimeType: string,
    ): 'image' | 'video' | 'audio' {
        if (mimeType.startsWith('video/')) return 'video';
        if (mimeType.startsWith('audio/')) return 'audio';
        if (this.isVideoTool(toolId)) return 'video';
        if (this.isVoiceTool(toolId)) return 'audio';
        return 'image';
    }

    buildMediaFilename(jobId: string, mimeType: string): string {
        const base = `generation-${jobId.slice(0, 8)}`;
        const ext = mimeType.startsWith('video/')
            ? 'mp4'
            : mimeType.startsWith('audio/')
              ? 'mp3'
              : mimeType.includes('png')
                ? 'png'
                : 'jpg';
        return `${base}.${ext}`;
    }

    /**
     * Telegram WebView cannot play HEVC/non-faststart MP4 (Topaz, some Seedance).
     * Skip when already H.264-compatible — ffmpeg probe returns early.
     */
    private async prepareWebPlayback(
        toolId: AiToolId,
        media: ResolvedJobMedia,
    ): Promise<ResolvedJobMedia> {
        if (
            media.mimeType.startsWith('image/') ||
            media.mimeType.startsWith('audio/')
        ) {
            return media;
        }
        if (!media.mimeType.startsWith('video/') && !this.isVideoTool(toolId)) {
            return media;
        }
        try {
            const buffer = await transcodeVideoToH264(media.buffer, {
                timeoutMs: 180_000,
                fitSideRange: { minSide: 64, maxSide: 4096 },
            });
            return { buffer, mimeType: 'video/mp4' };
        } catch {
            return media;
        }
    }

    private parseElevenLabsDubbingUrl(url: string): { mimeType: string } {
        const raw = url.slice(ELEVENLABS_DUBBING_RESULT_PREFIX.length);
        const parts = raw.split('/');
        const encodedMime = parts[2] ?? 'audio/mpeg';
        try {
            return { mimeType: decodeURIComponent(encodedMime) };
        } catch {
            return { mimeType: 'audio/mpeg' };
        }
    }

    private getCachedMedia(jobId: string): ResolvedJobMedia | null {
        const entry = this.mediaCache.get(jobId);
        if (!entry) return null;
        entry.accessedAt = Date.now();
        return { buffer: entry.buffer, mimeType: entry.mimeType };
    }

    private setCachedMedia(
        jobId: string,
        buffer: Buffer,
        mimeType: string,
    ): void {
        const existing = this.mediaCache.get(jobId);
        if (existing) {
            this.mediaCacheBytes -= existing.buffer.length;
        }
        this.mediaCacheBytes += buffer.length;
        this.mediaCache.set(jobId, {
            buffer,
            mimeType,
            accessedAt: Date.now(),
        });
        this.evictMediaCache();
    }

    private evictMediaCache(): void {
        while (
            (this.mediaCache.size > JobMediaResolverService.MEDIA_CACHE_MAX ||
                this.mediaCacheBytes >
                    JobMediaResolverService.MEDIA_CACHE_MAX_BYTES) &&
            this.mediaCache.size > 0
        ) {
            let oldest: string | null = null;
            let oldestTime = Infinity;
            for (const [key, val] of this.mediaCache) {
                if (val.accessedAt < oldestTime) {
                    oldestTime = val.accessedAt;
                    oldest = key;
                }
            }
            if (!oldest) break;
            const entry = this.mediaCache.get(oldest)!;
            this.mediaCacheBytes -= entry.buffer.length;
            this.mediaCache.delete(oldest);
        }
    }

    private isVideoTool(toolId: AiToolId) {
        const tool = getToolById(toolId);
        return tool?.category === 'video';
    }

    private isVoiceTool(toolId: AiToolId) {
        const tool = getToolById(toolId);
        return tool?.category === 'audio' || toolId === AiToolId.VIDEO_TO_AUDIO;
    }
}
