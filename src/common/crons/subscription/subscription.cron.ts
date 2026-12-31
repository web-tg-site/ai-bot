import { UserMailService } from '@/common/mail/user-mail.service';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { UserModelService } from '@/common/models/user';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SubscribeType } from '@/generated/prisma/enums';
import { UserBotNotifyService } from '@/common/notifications/user-bot-notify.service';

/**
 * Subscription lifecycle and its messages. Every message is sent by
 * UserBotNotifyService: it never fails the run and never repeats an event.
 */
@Injectable()
export class SubscriptionCron implements OnModuleInit {
    constructor(
        private readonly userModelService: UserModelService,
        private readonly userMail: UserMailService,
        private readonly notify: UserBotNotifyService,
        @InjectPinoLogger(SubscriptionCron.name)
        private readonly logger: PinoLogger,
    ) {}

    onModuleInit() {
        this.logger.info('Subscription cron started');
    }

    /** Never switched anything on: 2, 7 and 30 days after the last visit. */
    @Cron(CronExpression.EVERY_DAY_AT_10AM, { name: 'long-standing-activity' })
    public async handleLongStandingActivity() {
        const usersByPeriod =
            await this.userModelService.getUsersWithLongStandingActivityWithoutSubscription();

        for (const days of [2, 7, 30] as const)
            for (const { telegramId } of usersByPeriod[days])
                await this.notify.trialNotActivated(telegramId, days);
    }

    /** The trial ended without a purchase: 2 and 7 days later. */
    @Cron(CronExpression.EVERY_DAY_AT_11AM, {
        name: 'running-out-free-subscription',
    })
    public async handleUserWhoRunningOutFreeSubscription() {
        const usersByPeriod =
            await this.userModelService.getUsersWithoutFreeSubscription();

        for (const days of [2, 7] as const)
            for (const { telegramId } of usersByPeriod[days])
                await this.notify.trialLapsed(telegramId, days);
    }

    @Cron(CronExpression.EVERY_DAY_AT_NOON, {
        name: 'running-out-subscription',
    })
    public async handleUserWhoRunningOutSubscription() {
        const usersByPeriod =
            await this.userModelService.getUserWhoRunningOutSubscription();

        // One email per period is enough; the bot reminds twice.
        for (const { telegramId } of usersByPeriod[3])
            await this.userMail.ending(telegramId, 3);

        for (const days of [3, 1] as const)
            for (const { telegramId } of usersByPeriod[days])
                await this.notify.ending(telegramId, days);

        for (const {
            telegramId,
        } of await this.userModelService.getTrialsEndingTomorrow())
            await this.notify.trialEnding(telegramId);
    }

    // Проверка подписок, их снятие и продление
    @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { name: 'subscription-check' })
    public async handleSubscriptionCheck() {
        this.logger.info('Subscription check cron started');

        const { activatedNextSubUsers, deactivatedUsers } =
            await this.userModelService.processSubscriptionsEndingToday();

        for (const { telegramId, subscribeType } of deactivatedUsers) {
            if (subscribeType === SubscribeType.FREE) {
                await this.notify.trialEnded(telegramId);
                continue;
            }
            await this.userMail.ended(telegramId, subscribeType);
            await this.notify.ended(telegramId, subscribeType);
        }

        // Разблокировка очередной месячной части токенов
        const usersWithNewTokens = await this.userModelService.issueDueTokens();
        for (const { telegramId, amount } of usersWithNewTokens)
            await this.notify.tokensIssued(telegramId, amount);

        // Активация следующей подписки
        for (const { telegramId } of activatedNextSubUsers)
            await this.notify.nextActivated(telegramId);

        this.logger.info('Subscription check cron finished');
    }

    /** «Tokens running low» and «run out» shortly after a charge. */
    @Cron(CronExpression.EVERY_5_MINUTES, { name: 'token-balance-check' })
    public async handleTokenBalances() {
        try {
            await this.notify.checkTokenBalances();
        } catch (err) {
            this.logger.warn(
                `Token balance check failed: ${err instanceof Error ? err.message : String(err)}`,
            );
        }
    }
}
