import { readFileSync } from 'fs';

const key = readFileSync('.env', 'utf8')
    .match(/HEYGEN_API_KEY=(.+)/)?.[1]
    ?.replace(/"/g, '')
    .trim();

const imgRes = await fetch(
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400',
);
const imgBuf = Buffer.from(await imgRes.arrayBuffer());

const form = new FormData();
form.append('file', new Blob([imgBuf], { type: 'image/jpeg' }), 'photo.jpg');
const upload = await fetch('https://api.heygen.com/v3/assets', {
    method: 'POST',
    headers: { 'X-Api-Key': key },
    body: form,
});
const uploadJson = await upload.json();
console.log('upload', upload.status, uploadJson.data?.asset_id);
if (!upload.ok || !uploadJson.data?.asset_id) throw new Error('Upload failed');

const gen = await fetch('https://api.heygen.com/v3/videos', {
    method: 'POST',
    headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
        type: 'image',
        image: { type: 'asset_id', asset_id: uploadJson.data.asset_id },
        title: 'Talking photo test',
        script: 'Hello, this is a test talking photo.',
        voice_id: '37832e32d4f7475ab7a1cb0db8e5dd66',
        aspect_ratio: '9:16',
    }),
});
const genJson = await gen.json();
console.log('generate', gen.status, JSON.stringify(genJson).slice(0, 600));

if (genJson.data?.video_id) {
    await new Promise((r) => setTimeout(r, 15000));
    const status = await fetch(
        `https://api.heygen.com/v3/videos/${genJson.data.video_id}`,
        {
            headers: { 'X-Api-Key': key },
        },
    );
    console.log('status', (await status.text()).slice(0, 400));
}
