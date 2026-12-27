import type { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { AxiosError, type AxiosResponse } from 'axios';
import type { PinoLogger } from 'nestjs-pino';
import { of, throwError } from 'rxjs';
import { AiToolId } from '../types';
import { BflProvider } from './bfl.provider';
import { HiggsfieldProvider } from './higgsfield.provider';
import { LumaProvider } from './luma.provider';

const logger = { warn: jest.fn(), error: jest.fn() } as unknown as PinoLogger;
const config = new ConfigService({
    BFL_API_KEY: 'k',
    LUMA_API_KEY: 'k',
    HIGGSFIELD_API_KEY: 'k',
    HIGGSFIELD_API_SECRET: 's',
});
const http = (data: unknown) =>
    ({ get: () => of({ data }) }) as unknown as HttpService;

describe('providers keep the refusal reason', () => {
    it('Higgsfield: nsfw is moderation, not an outage', async () => {
        const provider = new HiggsfieldProvider(
            http({ status: 'nsfw', request_id: 'r' }),
            config,
            logger,
        );
        const result = await provider.getJobStatus('r');
        expect(result).toMatchObject({
            status: 'failed',
            errorMessage: expect.stringContaining('nsfw') as string,
        });
    });

    it('BFL: passes the moderation reasons', async () => {
        const provider = new BflProvider(
            http({
                status: 'Content Moderated',
                result: null,
                details: { 'Moderation Reasons': ['Sexual Content'] },
            }),
            config,
            logger,
        );
        const result = await provider.getJobStatus('https://api.bfl.ai/x');
        expect(result.errorMessage).toBe(
            'BFL: Content Moderated, Sexual Content',
        );
    });

    it('Luma: passes the HTTP error detail', async () => {
        const error = new AxiosError('Request failed with status code 422');
        error.response = {
            status: 422,
            data: { detail: 'Input was moderated' },
        } as AxiosResponse;
        const provider = new LumaProvider(
            { post: () => throwError(() => error) } as unknown as HttpService,
            config,
            logger,
        );
        await expect(
            provider.createJob(AiToolId.LUMA_RAY, { prompt: 'A cat' }),
        ).rejects.toThrow('Luma: Input was moderated (HTTP 422)');
    });
});
