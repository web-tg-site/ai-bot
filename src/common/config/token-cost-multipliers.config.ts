import { AiToolId } from '@/common/services/ai/types';

const IMAGE_RESOLUTION_MULTIPLIERS: Record<string, number> = {
    '512': 0.75,
    '1K': 1.0,
    '2K': 1.5,
    '4K': 2.0,
};

const IMAGE_QUALITY_MULTIPLIERS: Record<string, number> = {
    auto: 1.0,
    low: 1.0,
    medium: 1.0,
    high: 1.5,
};

const VIDEO_RESOLUTION_MULTIPLIERS: Record<string, number> = {
    '480p': 1.0,
    '720p': 1.0,
    '1080p': 1.25,
    '4k': 2.0,
    '4K': 2.0,
};

const VIDEO_QUALITY_MULTIPLIERS: Record<string, number> = {
    standard: 1.0,
    high: 1.5,
};

const IMAGE_TOOLS_WITH_RESOLUTION_COST: AiToolId[] = [
    AiToolId.GPT_IMAGES,
    AiToolId.FLUX,
    AiToolId.NANO_BANANA,
    AiToolId.SEEDREAM,
];

const IMAGE_TOOLS_WITH_QUALITY_COST: AiToolId[] = [
    AiToolId.GPT_IMAGES,
    AiToolId.FLUX,
    AiToolId.MIDJOURNEY,
];

const VIDEO_TOOLS_WITH_RESOLUTION_COST: AiToolId[] = [
    AiToolId.SEEDANCE,
    AiToolId.HEYGEN,
    AiToolId.KLING,
    AiToolId.KLING_MOTION,
    AiToolId.VEO,
    AiToolId.LUMA_RAY,
];

const VIDEO_TOOLS_WITH_QUALITY_COST: AiToolId[] = [];

export function getImageResolutionMultiplier(
    toolId: AiToolId,
    resolution?: string,
): number {
    if (!resolution || !IMAGE_TOOLS_WITH_RESOLUTION_COST.includes(toolId)) {
        return 1.0;
    }
    return IMAGE_RESOLUTION_MULTIPLIERS[resolution] ?? 1.0;
}

export function getImageQualityMultiplier(
    toolId: AiToolId,
    quality?: string,
): number {
    if (!quality || !IMAGE_TOOLS_WITH_QUALITY_COST.includes(toolId)) {
        return 1.0;
    }
    // gpt-image-2.6: a high-quality picture costs ~4× a medium one
    // (≈ $0.13–0.19 vs $0.03–0.05). «auto» is sent as medium.
    if (toolId === AiToolId.GPT_IMAGES) {
        if (quality === 'high') return 2.5;
        if (quality === 'low') return 0.5;
        return 1.0;
    }
    return IMAGE_QUALITY_MULTIPLIERS[quality] ?? 1.0;
}

export function getVideoResolutionMultiplier(
    toolId: AiToolId,
    resolution?: string,
): number {
    if (!resolution || !VIDEO_TOOLS_WITH_RESOLUTION_COST.includes(toolId)) {
        return 1.0;
    }
    // Seedance 2.5 is billed per video token (pixels × frames), so cost
    // grows with the area: ≈ $0.10 / $0.23 / $0.52 per second at 480p / 720p / 1080p.
    if (toolId === AiToolId.SEEDANCE) {
        if (resolution === '1080p') return 5.0;
        if (resolution === '720p') return 2.25;
        return 1.0;
    }
    // Veo 3.1 Fast: $0.10 / $0.12 / $0.30 per second at 720p / 1080p / 4K.
    if (
        toolId === AiToolId.VEO &&
        (resolution === '4k' || resolution === '4K')
    ) {
        return 3.0;
    }
    // Luma Ray 3.2 1080p costs 4× its 720p (400 vs 100 credits per 5 s).
    if (toolId === AiToolId.LUMA_RAY && resolution === '1080p') {
        return 2.25;
    }
    if (
        (toolId === AiToolId.KLING || toolId === AiToolId.KLING_MOTION) &&
        resolution === '1080p'
    ) {
        return 1.5;
    }
    return VIDEO_RESOLUTION_MULTIPLIERS[resolution] ?? 1.0;
}

export function getVideoQualityMultiplier(
    toolId: AiToolId,
    quality?: string,
): number {
    if (!quality || !VIDEO_TOOLS_WITH_QUALITY_COST.includes(toolId)) {
        return 1.0;
    }
    return VIDEO_QUALITY_MULTIPLIERS[quality] ?? 1.0;
}

export function applyImageCostMultipliers(
    toolId: AiToolId,
    baseCost: number,
    options?: {
        resolution?: string;
        quality?: string;
        nanoThinkingLevel?: 'minimal' | 'high';
        nanoGoogleSearch?: boolean;
    },
): number {
    const resolutionMult = getImageResolutionMultiplier(
        toolId,
        options?.resolution,
    );
    const qualityMult = getImageQualityMultiplier(toolId, options?.quality);
    let thinkingMult = 1.0;
    let searchMult = 1.0;
    if (toolId === AiToolId.NANO_BANANA) {
        if (options?.nanoThinkingLevel === 'high') {
            thinkingMult = 1.25;
        }
        searchMult = 1.15;
    }
    return Math.ceil(
        baseCost * resolutionMult * qualityMult * thinkingMult * searchMult,
    );
}

export function applyVideoCostMultipliers(
    toolId: AiToolId,
    baseCost: number,
    options?: { resolution?: string; quality?: string },
): number {
    const resolutionMult = getVideoResolutionMultiplier(
        toolId,
        options?.resolution,
    );
    const qualityMult = getVideoQualityMultiplier(toolId, options?.quality);
    return Math.ceil(baseCost * resolutionMult * qualityMult);
}
