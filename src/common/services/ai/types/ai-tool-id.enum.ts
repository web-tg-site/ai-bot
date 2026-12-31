export enum AiToolId {
    GPT = 'gpt',
    GPT_LITE = 'gpt_lite',
    CLAUDE_SONNET = 'claude_sonnet',
    GPT_IMAGES = 'gpt_images',
    FLUX = 'flux',
    NANO_BANANA = 'nano_banana',
    SEEDREAM = 'seedream',
    MIDJOURNEY = 'midjourney',
    KLING = 'kling',
    KLING_MOTION = 'kling_motion',
    VEO = 'veo',
    SEEDANCE = 'seedance',
    LUMA_RAY = 'luma_ray',
    HIGGSFIELD = 'higgsfield',
    HEYGEN = 'heygen',
    TOPAZ = 'topaz',
    ELEVENLABS_VOICE = 'elevenlabs_voice',
    VOICE_CLONE = 'voice_clone',
    VIDEO_TO_AUDIO = 'video_to_audio',
    SOUND_GENERATOR = 'sound_generator',
    SUNO = 'suno',
}

export enum AiProviderId {
    OPENAI = 'openai',
    OPENROUTER = 'openrouter',
    GOOGLE = 'google',
    SHARPII = 'sharpii',
    APIFRAME = 'apiframe',
    BYTEPLUS = 'byteplus',
    ELEVENLABS = 'elevenlabs',
    HEYGEN = 'heygen',
    HIGGSFIELD = 'higgsfield',
    TOPAZ = 'topaz',
    BFL = 'bfl',
    LUMA = 'luma',
    KLING = 'kling',
}

export type AiInputType =
    | 'text'
    | 'photo'
    | 'document'
    | 'video'
    | 'voice'
    | 'audio';

export type AiToolCategory = 'text' | 'image' | 'video' | 'audio';

export type AiAttachmentRole =
    | 'source'
    | 'mask'
    | 'person'
    | 'garment'
    | 'start_frame'
    | 'end_frame'
    | 'reference';

export type LumaStyle = 'auto' | 'manga';

export type LumaOutputFormat = 'png' | 'jpeg';
