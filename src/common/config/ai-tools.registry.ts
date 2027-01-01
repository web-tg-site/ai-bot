import {
    AiInputType,
    AiProviderId,
    AiToolCategory,
    AiToolId,
} from '@/common/services/ai/types';
import { calculateTopazTokenCost } from '@/common/config/image-editor-capabilities.config';
import {
    applyImageCostMultipliers,
    applyVideoCostMultipliers,
} from '@/common/config/token-cost-multipliers.config';
import {
    resolveApiframeActionTokenCost,
    type ApiframeAction,
} from '@/common/config/apiframe.config';
import { ru } from '@/common/services/bot/i18n/locales/ru';
import { en } from '@/common/services/bot/i18n/locales/en';

export type AiToolConfig = {
    id: AiToolId;
    label: string;
    category: AiToolCategory;
    provider: AiProviderId;
    model?: string;
    baseTokenCost: number;
    perSecondCost?: number;
    defaultDurationSeconds?: number;
    accepts: AiInputType[];
    isAsync: boolean;
    instruction: string;
    /** Adults only: the user must pass the 18+ check before generating. */
    ageRestricted?: boolean;
};

export const AI_TOOLS_REGISTRY: AiToolConfig[] = [
    {
        id: AiToolId.GPT,
        label: 'GPT',
        category: 'text',
        provider: AiProviderId.OPENAI,
        baseTokenCost: 1,
        accepts: ['text', 'photo', 'document', 'video', 'voice', 'audio'],
        isAsync: false,
        instruction: 'Отправьте текст, фото, файл или видео.',
    },
    {
        // Cheap everyday chat (Maksim, 2026-12-31): ~20× cheaper than GPT,
        // so a message usually costs the 1-token minimum.
        id: AiToolId.GPT_LITE,
        label: 'GPT Lite',
        category: 'text',
        provider: AiProviderId.OPENAI,
        baseTokenCost: 1,
        accepts: ['text', 'photo', 'document', 'voice', 'audio'],
        isAsync: false,
        instruction: 'Отправьте текст, фото или файл.',
    },
    {
        id: AiToolId.CLAUDE_SONNET,
        label: 'Claude Sonnet',
        category: 'text',
        provider: AiProviderId.OPENROUTER,
        model: 'anthropic/claude-sonnet-4.6',
        baseTokenCost: 3,
        accepts: ['text', 'photo', 'document'],
        isAsync: false,
        instruction: 'Отправьте текст, фото или файл.',
    },
    {
        id: AiToolId.GPT_IMAGES,
        label: 'Sora',
        category: 'image',
        provider: AiProviderId.OPENAI,
        model: 'gpt-image-2.6-sunburst',
        baseTokenCost: 40,
        accepts: ['text', 'photo'],
        isAsync: false,
        instruction:
            'Опишите задачу и при желании добавьте референсы (до 10 изображений). Чем точнее вы укажете роль каждого изображения, тем предсказуемее будет результат.',
    },
    {
        id: AiToolId.FLUX,
        label: 'Flux',
        category: 'image',
        provider: AiProviderId.BFL,
        model: 'flux-2-pro',
        baseTokenCost: 25,
        accepts: ['text', 'photo'],
        isAsync: true,
        instruction:
            'Flux 2 Pro: генерация и редактирование по промпту (до 8 референсов). ' +
            'Одно фото без текста — улучшение резкости. Два фото (исходник + маска) — удаление объекта. ' +
            'Человек + одежда — virtual try-on. В параметрах можно расширить кадр (outpaint).',
    },
    {
        id: AiToolId.NANO_BANANA,
        label: 'Nano Banana',
        category: 'image',
        provider: AiProviderId.GOOGLE,
        model: 'gemini-3.1-flash-image',
        baseTokenCost: 33,
        accepts: ['text', 'photo', 'video'],
        isAsync: false,
        instruction:
            'Опишите задачу и при желании добавьте референсы (до 14 изображений или видео). Можно включить поиск Google и thinking. Повторный промпт без новых референсов продолжает правку прошлого результата.',
    },
    {
        id: AiToolId.SEEDREAM,
        label: 'Seedream',
        category: 'image',
        provider: AiProviderId.OPENROUTER,
        model: 'bytedance-seed/seedream-5-5',
        baseTokenCost: 10,
        accepts: ['text', 'photo'],
        isAsync: false,
        ageRestricted: true,
        instruction:
            'Опишите задачу и при желании добавьте референсы (до 10 изображений). Чем точнее вы укажете роль каждого изображения, тем предсказуемее будет результат.',
    },
    {
        id: AiToolId.MIDJOURNEY,
        label: 'Midjourney',
        category: 'image',
        provider: AiProviderId.APIFRAME,
        model: 'midjourney',
        baseTokenCost: 30,
        accepts: ['text', 'photo'],
        isAsync: true,
        instruction:
            'Опишите изображение. Можно прикрепить до 10 фото. После генерации нажмите #1–#4, чтобы выбрать кадр из сетки.',
    },
    {
        id: AiToolId.KLING,
        label: 'Kling',
        category: 'video',
        provider: AiProviderId.KLING,
        model: 'kling-v3',
        baseTokenCost: 0,
        perSecondCost: 82,
        defaultDurationSeconds: 5,
        accepts: ['text', 'photo', 'video'],
        isAsync: true,
        instruction:
            'Прикрепите до 4 фото или одно видео-референс (можно пропустить), настройте параметры и опишите сцену. С видео-референсом звук не генерируется.',
    },
    {
        id: AiToolId.KLING_MOTION,
        label: 'Kling Motion',
        category: 'video',
        provider: AiProviderId.KLING,
        model: 'kling-v3',
        baseTokenCost: 0,
        perSecondCost: 82,
        defaultDurationSeconds: 5,
        accepts: ['text', 'photo', 'video'],
        isAsync: true,
        instruction:
            'Загрузите фото персонажа и видео движения. «Поза с фото» — клип короче 10 сек; «Поза из видео» — до 30 сек.',
    },
    {
        id: AiToolId.VEO,
        label: 'Veo',
        category: 'video',
        provider: AiProviderId.GOOGLE,
        model: 'veo-3.1-fast-generate-001',
        baseTokenCost: 0,
        perSecondCost: 50,
        defaultDurationSeconds: 4,
        accepts: ['text', 'photo', 'video'],
        isAsync: true,
        instruction:
            'Veo 3.1 Fast: 16:9 или 9:16, 720p/1080p/4K (звук всегда). 1–2 фото — first/last frame; до 3 reference images.',
    },
    {
        id: AiToolId.SEEDANCE,
        label: 'Seedance',
        category: 'video',
        provider: AiProviderId.BYTEPLUS,
        model: 'dreamina-seedance-2-5-260628',
        baseTokenCost: 0,
        perSecondCost: 52,
        defaultDurationSeconds: 5,
        accepts: ['text', 'photo', 'video', 'audio'],
        isAsync: true,
        instruction:
            'Опишите сцену (до 30 сек). Можно прикрепить до 30 фото, до 10 видео и до 10 аудио-референсов.',
    },
    {
        id: AiToolId.LUMA_RAY,
        label: 'Luma Ray',
        category: 'video',
        provider: AiProviderId.LUMA,
        model: 'ray-3.2',
        baseTokenCost: 0,
        perSecondCost: 89,
        defaultDurationSeconds: 5,
        accepts: ['text', 'photo', 'video'],
        isAsync: true,
        instruction:
            'Прикрепите фото или видео. Видео + промпт — редактирование. ' +
            'Видео без промпта — смена формата кадра в параметрах.',
    },
    {
        id: AiToolId.HIGGSFIELD,
        label: 'Higgsfield',
        category: 'video',
        provider: AiProviderId.HIGGSFIELD,
        baseTokenCost: 0,
        perSecondCost: 15,
        defaultDurationSeconds: 5,
        accepts: ['text', 'photo'],
        isAsync: true,
        instruction:
            'Опишите сцену. Для оживления фото загрузите изображение; для эффектов — изображение обязательно.',
    },
    {
        id: AiToolId.HEYGEN,
        label: 'HeyGen',
        category: 'video',
        provider: AiProviderId.HEYGEN,
        baseTokenCost: 0,
        perSecondCost: 48,
        defaultDurationSeconds: 5,
        accepts: ['text', 'photo', 'audio'],
        isAsync: true,
        instruction:
            'Текст сценария или голосовой файл озвучки. Можно прикрепить фото — будет говорящий портрет.',
    },
    {
        id: AiToolId.TOPAZ,
        label: 'Topaz AI',
        category: 'video',
        provider: AiProviderId.TOPAZ,
        baseTokenCost: 40,
        accepts: ['video', 'photo'],
        isAsync: true,
        instruction:
            'Отправьте видео или фото для улучшения качества (апскейл).',
    },
    {
        id: AiToolId.ELEVENLABS_VOICE,
        label: 'ElevenLabs',
        category: 'audio',
        provider: AiProviderId.ELEVENLABS,
        baseTokenCost: 40,
        accepts: ['text'],
        isAsync: false,
        instruction:
            'Отправьте текст — бот озвучит его дословно (до 5000 символов, 4 токена за каждые 100 символов, минимум 10).',
    },
    {
        id: AiToolId.VOICE_CLONE,
        label: 'Клонирование голоса',
        category: 'audio',
        provider: AiProviderId.ELEVENLABS,
        baseTokenCost: 50,
        accepts: ['text', 'voice', 'audio'],
        isAsync: false,
        instruction:
            '<b>Шаг 1:</b> отправьте голосовое или аудиофайл (образец голоса).\n' +
            '<b>Шаг 2:</b> отправьте текст — бот озвучит его этим голосом.',
    },
    {
        id: AiToolId.VIDEO_TO_AUDIO,
        label: 'Озвучка к видео',
        category: 'audio',
        provider: AiProviderId.ELEVENLABS,
        baseTokenCost: 60,
        perSecondCost: 5,
        defaultDurationSeconds: 10,
        accepts: ['video', 'audio'],
        isAsync: true,
        instruction:
            'Отправьте видео или аудио, где кто-то говорит. Бот переведёт речь на русский (или укажите язык: en, «на английском», es, de…). Беззвучное видео озвучить нельзя — звуки делаются в «Генерации звуков».',
    },
    {
        id: AiToolId.SOUND_GENERATOR,
        label: 'Генерация звуков',
        category: 'audio',
        provider: AiProviderId.ELEVENLABS,
        baseTokenCost: 60,
        defaultDurationSeconds: 5,
        accepts: ['text'],
        isAsync: false,
        instruction:
            'Опишите именно звук, а не сцену (например: «стук каблуков по металлу», «громкий гром», «шаги по гравию»). Длительность — в «⚙️ Параметры».',
    },
    {
        id: AiToolId.SUNO,
        label: 'Suno',
        category: 'audio',
        provider: AiProviderId.APIFRAME,
        model: 'suno',
        baseTokenCost: 55,
        accepts: ['text'],
        isAsync: true,
        instruction:
            'Отправьте описание песни (или задайте жанр/настроение/текст в «⚙️ Параметры»). После генерации доступны Extend, Cover, Add vocals и Stems.',
    },
];

export const getToolById = (id: AiToolId): AiToolConfig | undefined =>
    AI_TOOLS_REGISTRY.find((t) => t.id === id);

export const isAgeRestrictedTool = (id: AiToolId | string): boolean =>
    AI_TOOLS_REGISTRY.some(
        (tool) => (tool.id as string) === id && tool.ageRestricted,
    );

export const getToolByLabel = (label: string): AiToolConfig | undefined => {
    for (const tool of AI_TOOLS_REGISTRY) {
        if (
            ru.tools.labels[tool.id] === label ||
            en.tools.labels[tool.id] === label
        ) {
            return tool;
        }
    }
    return undefined;
};

export const getToolsByCategory = (category: AiToolCategory): AiToolConfig[] =>
    AI_TOOLS_REGISTRY.filter(
        (tool) =>
            tool.category === category ||
            (category === 'image' && tool.id === AiToolId.TOPAZ),
    );

export type ToolCostOptions = {
    durationSeconds?: number;
    topazScale?: number;
    quality?: string;
    resolution?: string;
    apiframeAction?: ApiframeAction;
    nanoThinkingLevel?: 'minimal' | 'high';
    nanoGoogleSearch?: boolean;
};

export const calculateToolTokenCost = (
    tool: AiToolConfig,
    options?: ToolCostOptions | number,
): number => {
    const normalized: ToolCostOptions =
        typeof options === 'number'
            ? { durationSeconds: options }
            : (options ?? {});

    if (
        (tool.id === AiToolId.MIDJOURNEY || tool.id === AiToolId.SUNO) &&
        normalized.apiframeAction
    ) {
        return resolveApiframeActionTokenCost(normalized.apiframeAction);
    }

    if (tool.id === AiToolId.TOPAZ) {
        const scale = normalized.topazScale ?? 2;
        return calculateTopazTokenCost(tool.baseTokenCost, scale);
    }

    if (tool.perSecondCost) {
        const duration =
            normalized.durationSeconds ?? tool.defaultDurationSeconds ?? 5;
        const baseCost = tool.baseTokenCost + tool.perSecondCost * duration;
        return applyVideoCostMultipliers(tool.id, baseCost, {
            resolution: normalized.resolution,
            quality: normalized.quality,
        });
    }

    if (tool.category === 'image') {
        return applyImageCostMultipliers(tool.id, tool.baseTokenCost, {
            resolution: normalized.resolution,
            quality: normalized.quality,
            nanoThinkingLevel: normalized.nanoThinkingLevel,
            nanoGoogleSearch: normalized.nanoGoogleSearch,
        });
    }

    return tool.baseTokenCost;
};
