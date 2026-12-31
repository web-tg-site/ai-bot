import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { HttpModule } from '@nestjs/axios';
import { LoggerModule } from 'nestjs-pino';
import { ScheduleModule } from '@nestjs/schedule';

import { BotService } from '@services/bot';
import { PrismaModule } from '@/common/services/prisma';
import { pinoFactoryConfig } from './core';
import { UserModule } from '@/common/models/user';
import { GptConversationModule } from '@/common/models/gpt-conversation';
import { UserAiToolSettingsModule } from '@/common/models/user-ai-tool-settings';
import { SubscriptionCron } from '@/common/crons/subscription';
import { AiModule } from '@/common/services/ai';
import { RedisService } from '@/common/services/redis';
import {
    ApayVerificationController,
    AntilopayController,
    HealthController,
} from '@/common/controllers';
import { AuthModule } from '@/common/auth';
import { MiniAppModule } from '@/common/mini-app';
import { AdminModule } from '@/common/admin';
import { HubModule } from '@/common/hub';
import { ShkeeperModule } from '@/common/services/shkeeper';
import { WebsitePaymentsController } from '@/common/controllers/website-payments.controller';
import { ShkeeperController } from '@/common/controllers/shkeeper.controller';
import { AntilopayModule } from '@/common/services/antilopay';
import { TelegramStarsModule } from '@/common/services/telegram-stars';
import { SupportModule } from '@/common/support/support.module';
import { MailModule } from '@/common/mail/mail.module';
import { WebsiteSupportController } from '@/common/controllers/website-support.controller';
import { PromoModule } from '@/common/promo/promo.module';
import { AgeCheckModule } from '@/common/age-check';
import { PaymentCron } from '@/common/crons/payment';
import { NotifyModule } from '@/common/notifications';

@Module({
    imports: [
        ConfigModule.forRoot(),
        LoggerModule.forRootAsync({
            imports: [ConfigModule],
            inject: [ConfigService],
            useFactory: (configService: ConfigService) =>
                pinoFactoryConfig(configService),
        }),
        ScheduleModule.forRoot(),
        HttpModule,
        PrismaModule,
        UserModule,
        GptConversationModule,
        UserAiToolSettingsModule,
        AiModule,
        ShkeeperModule,
        AntilopayModule,
        TelegramStarsModule,
        PromoModule,
        AgeCheckModule,
        MailModule,
        NotifyModule,
        SupportModule,
        AuthModule,
        MiniAppModule,
        AdminModule,
        HubModule,
    ],
    controllers: [
        HealthController,
        ApayVerificationController,
        AntilopayController,
        ShkeeperController,
        WebsitePaymentsController,
        WebsiteSupportController,
    ],
    providers: [RedisService, BotService, SubscriptionCron, PaymentCron],
})
export class AppModule {}
