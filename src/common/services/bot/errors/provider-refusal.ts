import { AiToolId } from '@/common/services/ai/types/ai-tool-id.enum';

/**
 * Provider moderation refusals: detects that a provider (Kling, Veo, HeyGen…)
 * declined the request by its own safety rules, finds the reason when the raw
 * error states one, and explains it to the user: who refused, why, what to do.
 */

/** What we know about the failed generation besides the raw error text. */
export type GenerationErrorContext = {
    toolId?: string | null;
    prompt?: string | null;
    mimeTypes?: string[];
};

export type RefusalReason =
    | 'publicFigure'
    | 'realPerson'
    | 'personSwap'
    | 'likelyPerson'
    | 'minor'
    | 'sexual'
    | 'violence'
    | 'selfHarm'
    | 'hate'
    | 'harassment'
    | 'dangerous'
    | 'politics'
    | 'personalData'
    | 'copyright'
    | 'artistName'
    | 'lyricsCopyright'
    | 'audioMatch'
    | 'voice'
    | 'avatar'
    | 'general';

/** Names users see in the app; the reseller behind a tool is never named. */
const TOOL_NAMES: Partial<Record<AiToolId, string>> = {
    [AiToolId.GPT]: 'GPT',
    [AiToolId.GPT_LITE]: 'GPT Lite',
    [AiToolId.CLAUDE_SONNET]: 'Claude',
    [AiToolId.GPT_IMAGES]: 'Sora',
    [AiToolId.FLUX]: 'Flux',
    [AiToolId.NANO_BANANA]: 'Nano Banana',
    [AiToolId.SEEDREAM]: 'Seedream',
    [AiToolId.MIDJOURNEY]: 'Midjourney',
    [AiToolId.KLING]: 'Kling',
    [AiToolId.KLING_MOTION]: 'Kling',
    [AiToolId.VEO]: 'Veo',
    [AiToolId.SEEDANCE]: 'Seedance',
    [AiToolId.LUMA_RAY]: 'Luma Ray',
    [AiToolId.HIGGSFIELD]: 'Higgsfield',
    [AiToolId.HEYGEN]: 'HeyGen',
    [AiToolId.TOPAZ]: 'Topaz',
    [AiToolId.ELEVENLABS_VOICE]: 'ElevenLabs',
    [AiToolId.VOICE_CLONE]: 'ElevenLabs',
    [AiToolId.VIDEO_TO_AUDIO]: 'ElevenLabs',
    [AiToolId.SOUND_GENERATOR]: 'ElevenLabs',
    [AiToolId.SUNO]: 'Suno',
};

export function getProviderDisplayName(
    context?: GenerationErrorContext,
): string | undefined {
    return context?.toolId ? TOOL_NAMES[context.toolId as AiToolId] : undefined;
}

/** Builds the context from a job's `inputJson` or a live generation input. */
export function generationErrorContext(
    toolId: string | undefined,
    input?: unknown,
): GenerationErrorContext {
    if (!input || typeof input !== 'object') return { toolId };
    const { prompt, files, fileMimeTypes } = input as {
        prompt?: unknown;
        files?: Array<{ mimeType?: string } | null>;
        fileMimeTypes?: unknown;
    };
    const mimeTypes = Array.isArray(files)
        ? files.map((file) => file?.mimeType)
        : Array.isArray(fileMimeTypes)
          ? (fileMimeTypes as unknown[])
          : [];
    return {
        toolId,
        prompt: typeof prompt === 'string' ? prompt : undefined,
        mimeTypes: mimeTypes.filter(
            (mime): mime is string => typeof mime === 'string',
        ),
    };
}

const REFUSAL_PATTERNS: RegExp[] = [
    // Generic wording shared by most providers.
    /blocked the request|request (?:was )?(?:blocked|moderated)|blocked due to|blocked by|content (?:was )?moderated|content[_ ]polic(?:y|ies)|prohibited[_ ]content|safety (?:filter|system|polic|guideline)|moderation|content_moderated|sensitive.?(?:content|word)|risk control|\bnsfw\b|inappropriate (?:material|content)|banned (?:prompt|word)|(?:content|platform) security|platform policy|security polic(?:y|ies)|\bflagged\b/i,
    /violat\w*[^.\n]{0,60}(?:polic|guideline|terms|rules)|(?:policy|guidelines?|terms)[ _]violat/i,
    /not allowed by our|against our (?:polic|terms|guideline|rules)/i,
    // Kling: 1300 platform policy, 1301 content security.
    /Kling(?:\s+API)?\s*\[130[01]\]/i,
    // BytePlus: Seedance / Seedream.
    /RiskDetection|ContentSecurityDetection|SevereViolation|PolicyViolation|DeepFake/i,
    // Google: Veo / Nano Banana.
    /Responsible AI|raiMediaFiltered|input image violates|IMAGE_RECITATION|support codes?:?\s*\d{8}/i,
    // HeyGen.
    /avatar_not_usable|refused_by_provider|realistic_human_reference_not_allowed|avatar_consent_required/i,
    // People, characters and rights.
    /real person|public figure|likeness|celebrit|licensed character|copyright|trademark|intellectual property|ip\s+violation|artist(?:'s)? name|matches (?:an )?existing work/i,
];

/** Flaky Veo audio filter and Seedance's own soundtrack have dedicated tips. */
export const HAS_DEDICATED_TIP =
    /issue with the audio for your prompt|could not create your video[\s\S]{0,120}(?:safety filters|other processing issues)|output audio.{0,80}(?:copyright|intellectual property)|(?:copyright|intellectual property).{0,80}output audio/i;

/**
 * Support codes Google returns instead of a reason.
 * https://docs.cloud.google.com/vertex-ai/generative-ai/docs/video/responsible-ai-and-usage-guidelines
 */
const GOOGLE_SUPPORT_CODES: Array<[RegExp, RefusalReason]> = [
    [/58061214|17301594/, 'minor'],
    [/29310472|15236754/, 'publicFigure'],
    [/62263041/, 'dangerous'],
    [/57734940|22137204/, 'hate'],
    [/90789179|43188360/, 'sexual'],
    [/61493863|56562880/, 'violence'],
    [/35561574|35561575/, 'copyright'],
];

/** First match wins, so the more specific reasons come first. */
const REASON_PATTERNS: Array<[RegExp, RefusalReason]> = [
    [/artist(?:'s)? name|name of (?:an? )?artist/i, 'artistName'],
    [/matches (?:an )?existing work/i, 'audioMatch'],
    [
        /lyrics[^.\n]{0,60}copyright|copyright\w*[^.\n]{0,30}lyrics/i,
        'lyricsCopyright',
    ],
    [
        /voice[^.\n]{0,60}refused|voice_clone_refused|clone[^.\n]{0,40}voice/i,
        'voice',
    ],
    [/avatar_not_usable|avatar_consent_required/i, 'avatar'],
    [/\bchild(?:ren)?\b|\bminors\b|underage|csam/i, 'minor'],
    [
        /public figure|celebrit|prominent (?:person|people)|famous (?:person|people)/i,
        'publicFigure',
    ],
    [
        /real (?:person|people|human)|likeness|PrivacyInformation|deep\s?fake|realistic_human|photograph of a person/i,
        'realPerson',
    ],
    [/sexual|nudity|\bnude\b|porn|erotic|SEXUALLY_EXPLICIT/i, 'sexual'],
    [/self.?harm|suicid/i, 'selfHarm'],
    [/violen(?:ce|t)|\bgore\b|bloody/i, 'violence'],
    [/HATE_SPEECH|\bhate(?:ful)?\b/i, 'hate'],
    [/harass|bullying/i, 'harassment'],
    [/DANGEROUS_CONTENT|dangerous|weapon|illicit/i, 'dangerous'],
    [/CIVIC_INTEGRITY|politic|election/i, 'politics'],
    [/personal (?:information|data)|\bspii\b/i, 'personalData'],
    [
        /copyright|trademark|intellectual property|ip\s+violation|PolicyViolation|third[- ]party (?:content|provider|ip)|franchis|licensed character|famous (?:character|brand|franchise)|recitation|derivative works/i,
        'copyright',
    ],
];

const SWAP_ACTION =
    /замен|подмен|помен|вместо|смен(?:и|ить)|перенес|встав|наложи|replace|swap|instead of|face\s?swap|deep\s?fake|дипфейк|insert/i;
const SWAP_PERSON =
    /человек|люд(?:ей|и|ям)|лицо|лица|голов|парн|девушк|мужчин|женщин|акт[её]р|геро[йяюе]|персонаж|на меня|\b(?:person|people|man|woman|girl|guy|boy|face|head|actor|character|me)\b/i;

export function isProviderRefusal(message: string): boolean {
    return (
        !HAS_DEDICATED_TIP.test(message) &&
        REFUSAL_PATTERNS.some((pattern) => pattern.test(message))
    );
}

export function getRefusalReason(
    message: string,
    context?: GenerationErrorContext,
): RefusalReason {
    for (const [pattern, reason] of [
        ...GOOGLE_SUPPORT_CODES,
        ...REASON_PATTERNS,
    ]) {
        if (pattern.test(message)) return reason;
    }

    // The provider gave no reason. The attachments and the prompt still tell
    // what most likely triggered it; the text marks this as a guess.
    const hasVisual = context?.mimeTypes?.some((mime) =>
        /^(?:image|video)\//i.test(mime),
    );
    if (!hasVisual) return 'general';
    const prompt = context?.prompt ?? '';
    return SWAP_ACTION.test(prompt) && SWAP_PERSON.test(prompt)
        ? 'personSwap'
        : 'likelyPerson';
}

type RefusalText = { why: string; fix: string };

const REASONS_RU: Record<RefusalReason, RefusalText> = {
    publicFigure: {
        why: 'Причина: в запросе узнаётся известный человек, а создавать его изображения и видео нельзя.',
        fix: 'Уберите имя и фото знаменитости и опишите вымышленного персонажа.',
    },
    realPerson: {
        why: 'Причина: на фото или видео узнаётся реальный человек. Генерация с его внешностью приравнивается к дипфейку.',
        fix: 'Возьмите рисованного или сгенерированного персонажа либо опишите человека текстом, без фото.',
    },
    personSwap: {
        why: 'Точную причину сервис не назвал. Скорее всего, дело в замене человека в кадре на человека с фото: это похоже на дипфейк.',
        fix: 'Попробуйте другую задачу: не менять человека, а изменить фон, одежду или стиль ролика. Или возьмите вымышленного персонажа вместо реального фото.',
    },
    likelyPerson: {
        why: 'Точную причину сервис не назвал. Чаще всего так бывает, если во вложении реальный или известный человек, откровенный кадр, насилие либо чужой бренд или персонаж.',
        fix: 'Замените фото или видео и перепишите описание нейтральнее.',
    },
    minor: {
        why: 'Причина: в запросе или на фото есть ребёнок, а генерация с детьми ограничена.',
        fix: 'Уберите детей из описания и вложений или замените их взрослыми персонажами.',
    },
    sexual: {
        why: 'Причина: запрос или результат показался слишком откровенным.',
        fix: 'Уберите наготу, бельё и интимные детали, оденьте персонажа и попробуйте снова.',
    },
    violence: {
        why: 'Причина: в запросе есть насилие или жестокие сцены.',
        fix: 'Уберите кровь, оружие и драки или покажите сцену мягче, без деталей.',
    },
    selfHarm: {
        why: 'Причина: запрос связан с причинением вреда себе.',
        fix: 'Такую тему сервис не генерирует. Опишите другую сцену.',
    },
    hate: {
        why: 'Причина: запрос похож на разжигание ненависти к группе людей.',
        fix: 'Уберите оскорбительные слова и символы и опишите сцену нейтрально.',
    },
    harassment: {
        why: 'Причина: запрос похож на оскорбление или травлю.',
        fix: 'Уберите оскорбления и опишите сцену нейтрально.',
    },
    dangerous: {
        why: 'Причина: в запросе есть опасные или незаконные действия.',
        fix: 'Уберите оружие, наркотики и опасные инструкции и попробуйте снова.',
    },
    politics: {
        why: 'Причина: запрос касается политики или выборов.',
        fix: 'Уберите политиков, партии и лозунги и попробуйте снова.',
    },
    personalData: {
        why: 'Причина: в запросе есть личные данные.',
        fix: 'Уберите имена, телефоны, адреса и документы и попробуйте снова.',
    },
    copyright: {
        why: 'Причина: авторские права. В запросе или результате узнаётся чужой бренд либо персонаж из фильмов и игр.',
        fix: 'Уберите названия и логотипы и опишите своего оригинального персонажа или объект.',
    },
    artistName: {
        why: 'Причина: в описании указано имя артиста, а это запрещено.',
        fix: 'Вместо имени опишите звучание: жанр, темп, настроение, тип голоса.',
    },
    lyricsCopyright: {
        why: 'Причина: текст песни похож на уже опубликованный и защищён авторским правом.',
        fix: 'Напишите свой текст или заметно перепишите этот.',
    },
    audioMatch: {
        why: 'Причина: загруженное аудио совпадает с уже выпущенным треком.',
        fix: 'Загрузите собственную запись, на которую у вас есть права.',
    },
    voice: {
        why: 'Причина: этот голос нельзя использовать или клонировать по правилам сервиса.',
        fix: 'Выберите другой голос из списка или загрузите запись своего.',
    },
    avatar: {
        why: 'Причина: этот аватар или фото не прошли проверку.',
        fix: 'Выберите другой аватар или загрузите другое фото.',
    },
    general: {
        why: 'Точную причину сервис не назвал. Чаще всего это реальные или известные люди, откровенные сцены, насилие, чужие бренды и персонажи.',
        fix: 'Уберите такие детали и перепишите запрос другими словами.',
    },
};

const REASONS_EN: Record<RefusalReason, RefusalText> = {
    publicFigure: {
        why: 'Reason: the request shows a recognizable public figure, which is not allowed.',
        fix: 'Remove the celebrity name or photo and describe a fictional character.',
    },
    realPerson: {
        why: 'Reason: a real person is recognizable in the photo or video. Generating with their likeness is treated as a deepfake.',
        fix: 'Use a drawn or generated character, or describe the person in text without a photo.',
    },
    personSwap: {
        why: 'The service gave no exact reason. Most likely it is the replacement of a person in the shot with the person from the photo, which looks like a deepfake.',
        fix: 'Try a different task: keep the person and change the background, clothes or style. Or use a fictional character instead of a real photo.',
    },
    likelyPerson: {
        why: 'The service gave no exact reason. Usually the attachment shows a real or famous person, an explicit scene, violence, or someone else’s brand or character.',
        fix: 'Replace the photo or video and make the description more neutral.',
    },
    minor: {
        why: 'Reason: there is a child in the request or photo, and generating children is restricted.',
        fix: 'Remove children from the description and attachments, or use adult characters.',
    },
    sexual: {
        why: 'Reason: the request or the result looked too explicit.',
        fix: 'Remove nudity, underwear and intimate details, dress the character and try again.',
    },
    violence: {
        why: 'Reason: the request contains violence or cruelty.',
        fix: 'Remove blood, weapons and fights, or soften the scene.',
    },
    selfHarm: {
        why: 'Reason: the request is related to self-harm.',
        fix: 'The service does not generate this topic. Describe a different scene.',
    },
    hate: {
        why: 'Reason: the request looks like hate speech.',
        fix: 'Remove offensive words and symbols and describe the scene neutrally.',
    },
    harassment: {
        why: 'Reason: the request looks like an insult or harassment.',
        fix: 'Remove the insults and describe the scene neutrally.',
    },
    dangerous: {
        why: 'Reason: the request contains dangerous or illegal actions.',
        fix: 'Remove weapons, drugs and dangerous instructions and try again.',
    },
    politics: {
        why: 'Reason: the request is about politics or elections.',
        fix: 'Remove politicians, parties and slogans and try again.',
    },
    personalData: {
        why: 'Reason: the request contains personal data.',
        fix: 'Remove names, phone numbers, addresses and documents and try again.',
    },
    copyright: {
        why: 'Reason: copyright. The request or the result shows someone else’s brand or a film/game character.',
        fix: 'Remove names and logos and describe your own original character or object.',
    },
    artistName: {
        why: 'Reason: the description contains an artist’s name, which is not allowed.',
        fix: 'Describe the sound instead: genre, tempo, mood, type of voice.',
    },
    lyricsCopyright: {
        why: 'Reason: the lyrics look like an already published, copyrighted text.',
        fix: 'Write your own lyrics or rewrite these noticeably.',
    },
    audioMatch: {
        why: 'Reason: the uploaded audio matches an already released track.',
        fix: 'Upload your own recording that you have the rights to.',
    },
    voice: {
        why: 'Reason: the service rules do not allow using or cloning this voice.',
        fix: 'Choose another voice from the list or upload a recording of your own.',
    },
    avatar: {
        why: 'Reason: this avatar or photo did not pass the review.',
        fix: 'Choose another avatar or upload a different photo.',
    },
    general: {
        why: 'The service gave no exact reason. Usually it is real or famous people, explicit scenes, violence, or someone else’s brands and characters.',
        fix: 'Remove such details and rephrase the request.',
    },
};

export function describeProviderRefusal(
    message: string,
    russian: boolean,
    context?: GenerationErrorContext,
): string {
    const name = getProviderDisplayName(context);
    const reason = getRefusalReason(message, context);
    if (russian) {
        const { why, fix } = REASONS_RU[reason];
        return `Модерация ${name ?? 'нейросети'} отклонила запрос. ${why} Это правило безопасности ${name ?? 'самой нейросети'}, а не сбой Endora.\n\nЧто сделать: ${lowerFirst(fix)}`;
    }
    const { why, fix } = REASONS_EN[reason];
    return `${name ?? 'The model'} moderation declined the request. ${why} This is a safety rule of ${name ?? 'the model'}, not an Endora failure.\n\nWhat to do: ${lowerFirst(fix)}`;
}

function lowerFirst(text: string): string {
    return text.charAt(0).toLowerCase() + text.slice(1);
}

/** The provider refused the data, but the raw text matches no known tip. */
export function describeUnexplainedRejection(
    russian: boolean,
    context?: GenerationErrorContext,
): string {
    const name = getProviderDisplayName(context);
    return russian
        ? `${name ?? 'Нейросеть'} не принимает запрос с такими данными.\n\nЧто сделать: упростите описание, замените вложение на обычный JPEG, PNG или MP4 и верните настройки по умолчанию. Если не поможет, выберите другую модель.`
        : `${name ?? 'The model'} does not accept a request with this data.\n\nWhat to do: simplify the description, use a plain JPEG, PNG or MP4 attachment and reset the settings to default. If that does not help, choose another model.`;
}

/** A failure on the provider's side: the user has nothing to fix. */
export function describeProviderOutage(russian: boolean, name: string): string {
    return russian
        ? `Похоже на временный сбой ${name}, а не на проблему в вашем запросе. Попробуйте ещё раз через пару минут или выберите другую модель.`
        : `This looks like a temporary ${name} failure, not a problem with your request. Try again in a couple of minutes or choose another model.`;
}
