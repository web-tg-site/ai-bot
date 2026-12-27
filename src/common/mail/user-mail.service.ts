import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { tokenSchedule } from '@/common/models/user/token-schedule';
import { BotService } from '@/common/services/bot';
import { PrismaService } from '@/common/services/prisma';
import { currentTariffs, periodLabel } from '@/common/tariffs/tariff-config';
import type { Payment } from '@/generated/prisma/client';
import {
    PaymentProvider,
    PaymentStatus,
    UserLanguage,
} from '@/generated/prisma/enums';
import { MailService } from './mail.service';
import {
    endedEmail,
    endingEmail,
    formatNumber,
    paymentEmail,
    paymentFailedEmail,
    renderUserEmail,
    type UserEmail,
} from './user-emails';

const SITE_URL = 'https://endora-ai.com';
const DAY_MS = 24 * 60 * 60_000;

const METHOD: Record<PaymentProvider, string> = {
    ANTILOPAY: 'СБП',
    SHKEEPER: 'USDT',
    CRYPTO_PAY: 'USDT',
    TELEGRAM_STARS: 'Telegram Stars',
};

function amountOf(payment: Payment): string {
    if (payment.amountRub) return `${formatNumber(+payment.amountRub)} ₽`;
    if (payment.amountStars) return `${formatNumber(payment.amountStars)} ⭐`;
    return `${formatNumber(Number(payment.amountUsd))} USDT`;
}

/**
 * Service emails to users who left an address. An email never breaks what
 * caused it: failures are logged. No offers here, they need a consent.
 */
@Injectable()
export class UserMailService {
    constructor(
        private readonly mail: MailService,
        private readonly prisma: PrismaService,
        private readonly moduleRef: ModuleRef,
        @InjectPinoLogger(UserMailService.name)
        private readonly logger: PinoLogger,
    ) {}

    paid(orderId: string, endsAt: Date): Promise<void> {
        return this.attempt('paid', async () => {
            const payment = await this.payment(orderId);
            if (!payment) return;
            const { subscribeType, subscribePlan } = payment;
            const [now] = tokenSchedule(
                subscribeType,
                subscribePlan,
                new Date(),
            );
            await this.send(
                payment.receiptEmail ?? payment.user.email,
                paymentEmail(
                    {
                        tariff: subscribeType,
                        period: this.period(payment),
                        tokensNow: now.amount,
                        amount: amountOf(payment),
                        method: METHOD[payment.provider],
                        endsAt,
                    },
                    this.links(),
                ),
            );
        });
    }

    notCompleted(orderId: string): Promise<void> {
        return this.attempt('not completed', async () => {
            const payment = await this.payment(orderId);
            // An old invoice is no news.
            if (
                !payment ||
                payment.status === PaymentStatus.PAID ||
                payment.hiddenAt ||
                payment.createdAt.getTime() < Date.now() - DAY_MS
            )
                return;
            // The buyer went on with another invoice: that one will tell.
            const newer = await this.prisma.payment.count({
                where: {
                    userId: payment.userId,
                    createdAt: { gt: payment.createdAt },
                },
            });
            if (newer) return;
            await this.send(
                payment.receiptEmail ?? payment.user.email,
                paymentFailedEmail(
                    {
                        tariff: payment.subscribeType,
                        period: this.period(payment),
                        amount: amountOf(payment),
                    },
                    this.links(),
                ),
            );
        });
    }

    ending(telegramId: string, days: number): Promise<void> {
        return this.attempt('ending', async () => {
            const user = await this.reader(telegramId);
            if (!user?.subscriptionEndsAt || user.nextSubscription) return;
            await this.send(
                user.address,
                endingEmail(
                    {
                        tariff: user.subscribeType,
                        days,
                        left: user.tokenLeft,
                        endsAt: user.subscriptionEndsAt,
                    },
                    this.links(),
                ),
            );
        });
    }

    ended(telegramId: string, tariff: string): Promise<void> {
        return this.attempt('ended', async () => {
            const user = await this.reader(telegramId);
            if (!user) return;
            await this.send(
                user.address,
                endedEmail({ tariff, endedAt: new Date() }, this.links()),
            );
        });
    }

    /** Reminders are in Russian only; others still get them in the bot. */
    private async reader(telegramId: string) {
        const user = await this.prisma.user.findUnique({
            where: { telegramId },
            include: {
                nextSubscription: { select: { id: true } },
                payments: {
                    where: {
                        status: PaymentStatus.PAID,
                        receiptEmail: { not: null },
                    },
                    orderBy: { paidAt: 'desc' },
                    take: 1,
                    select: { receiptEmail: true },
                },
            },
        });
        if (!user || user.language !== UserLanguage.RU) return null;
        return {
            ...user,
            address: user.email ?? user.payments[0]?.receiptEmail,
        };
    }

    private payment(orderId: string) {
        return this.prisma.payment.findUnique({
            where: { orderId },
            include: { user: { select: { email: true } } },
        });
    }

    private period({ subscribePlan }: Payment) {
        return periodLabel(currentTariffs().periods[subscribePlan], 'ru');
    }

    private links() {
        const bot: BotService = this.moduleRef.get(BotService, {
            strict: false,
        });
        const username = bot.getUsername();
        return {
            app: username ? `https://t.me/${username}` : SITE_URL,
            tariffs: SITE_URL,
        };
    }

    private async send(to: string | null | undefined, email: UserEmail) {
        if (!to || !this.mail.isConfigured()) return;
        await this.mail.send({
            from: `Endora <${this.mail.address}>`,
            to,
            ...renderUserEmail(email),
        });
    }

    private async attempt(kind: string, action: () => Promise<void>) {
        try {
            await action();
        } catch (error) {
            this.logger.error(
                { kind, err: String(error) },
                'User email failed',
            );
        }
    }
}
