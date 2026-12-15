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
            .mockReturnValueOnce(of({ data: { data: { id: 'photo' } } }))
            .mockReturnValueOnce(of({ data: { data: { id: 'speech' } } }))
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
        expect(post.mock.calls[1][1]).toBe(buffer);
        expect(post.mock.calls[1][2].headers['Content-Type']).toBe(
            'audio/mpeg',
        );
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
