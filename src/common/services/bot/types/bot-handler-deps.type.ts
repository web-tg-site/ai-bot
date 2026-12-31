import { GptConversationModelService } from '@/common/models/gpt-conversation';
import { UserAiToolSettingsModelService } from '@/common/models/user-ai-tool-settings';
import { UserModelService } from '@/common/models/user';
import {
    AiJobService,
    AiService,
    ImageCapabilitiesService,
    VideoCapabilitiesService,
    TokenBillingService,
    ElevenLabsVoicePreviewService,
    ModelFailoverService,
} from '@/common/services/ai';
import { TelegramStarsService } from '@/common/services/telegram-stars';
import { RedisService } from '@/common/services/redis';

import { SupportService } from '@/common/support/support.service';
import { PromoService } from '@/common/promo/promo.service';
import { AgeCheckService } from '@/common/age-check';
import type { UserBotNotifyService } from '@/common/notifications/user-bot-notify.service';

export type BotHandlerDeps = {
    userModelService: UserModelService;
    gptConversationModelService: GptConversationModelService;
    userAiToolSettingsModelService: UserAiToolSettingsModelService;
    imageCapabilitiesService: ImageCapabilitiesService;
    videoCapabilitiesService: VideoCapabilitiesService;
    aiService: AiService;
    tokenBillingService: TokenBillingService;
    aiJobService: AiJobService;
    modelFailoverService: ModelFailoverService;
    telegramStarsService: TelegramStarsService;
    elevenLabsVoicePreviewService: ElevenLabsVoicePreviewService;
    redisService: RedisService;
    promoService: PromoService;
    supportService: SupportService;
    ageCheckService: AgeCheckService;
    notifyService: UserBotNotifyService;
};
