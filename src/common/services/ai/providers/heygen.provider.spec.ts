import { of } from 'rxjs';
import { AiToolId } from '../types';
import { HeyGenProvider } from './heygen.provider';

it.each(['application/octet-stream', 'audio/mp3', 'audio/mpeg'])(
    'submits a photo and %s MP3 without script or voice',
    async (mimeType) => {
        const post = jest
            .fn<
                unknown,
                [string, unknown, { headers: Record<string, string> }]
            >()
            .mockReturnValueOnce(of({ data: { data: { asset_id: 'photo' } } }))
            .mockReturnValueOnce(of({ data: { data: { asset_id: 'speech' } } }))
            .mockReturnValueOnce(of({ data: { data: { video_id: 'video' } } }));
        const provider = new HeyGenProvider(
            { post } as never,
            { get: () => 'test' } as never,
            {} as never,
        );
        const buffer = Buffer.from('audio');
        const result = await provider.createJob(AiToolId.HEYGEN, {
            files: [
                { buffer, mimeType, fileName: 'voice.mp3' },
                {
                    buffer: Buffer.from('photo'),
                    mimeType: 'image/jpeg',
                    fileName: 'photo.jpg',
                },
            ],
        });
        expect(result.providerJobId).toBe('video');
        for (const [index, type, name, content] of [
            [0, 'image/jpeg', 'asset.jpeg', 'photo'],
            [1, 'audio/mpeg', 'asset.mp3', 'audio'],
        ] as const) {
            const [url, form, config] = post.mock.calls[index];
            expect(url).toBe('https://api.heygen.com/v3/assets');
            expect(config.headers).toEqual({ 'X-Api-Key': 'test' });
            if (!(form instanceof FormData))
                throw new Error('Expected multipart upload');
            const file = form.get('file');
            if (!(file instanceof Blob)) throw new Error('Expected a file');
            expect(file).toMatchObject({ name, type });
            expect(await file.text()).toBe(content);
        }
        expect(post.mock.calls[2][0]).toBe('https://api.heygen.com/v3/videos');
        const body = post.mock.calls[2][1];
        expect(body).toMatchObject({
            type: 'image',
            image: { type: 'asset_id', asset_id: 'photo' },
            audio_asset_id: 'speech',
        });
        expect(body).not.toHaveProperty('script');
        expect(body).not.toHaveProperty('voice_id');
    },
);
