import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Markup } from 'telegraf';
import type {
    ForceReply,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    ReplyKeyboardMarkup,
    ReplyKeyboardRemove,
} from 'telegraf/types';
import { PrismaService } from '@/common/services/prisma';
import { BotService } from '@/common/services/bot';
import { getPublicAssetPath } from '@/common/services/bot/utils/menu-photo';
import { formatDate, formatNumber } from '@/common/services/bot/i18n/format';
import { currentTariffs, periodLabel } from '@/common/tariffs/tariff-config';
/** A trial has no monthly share: its tokens count as one. */
import { TRIAL_TOKENS as TRIAL_BASE } from '@/common/config';
import {
    JobStatus,
    PaymentStatus,
    SubscribeType,
    UserLanguage,
} from '@/generated/prisma/enums';
import type { ProcessInvoicePaidResult } from '@/common/services/payment/payment.types';
import {
    bannerFile,
    EVENT_BANNER,
    tariffBanner,
    tokensBanner,
} from './banners';
import * as T from './texts';

import { REMINDERS_OFF_ACTION } from './token';

const SUPPORT_URL = 'https://endora-ai.com/support';
const DAY_MS = 24 * 60 * 60 * 1000;

type Activated = Extract<ProcessInvoicePaidResult, { status: 'activated' }>;
type Partial = NonNullable<
    Extract<ProcessInvoicePaidResult, { status: 'pending' }>['partial']
>;

type ReplyMarkup =
    | InlineKeyboardMarkup
    | ReplyKeyboardMarkup
    | ReplyKeyboardRemove
    | ForceReply;

type Receiver = {
    telegramId: string;
    language: UserLanguage;
};

type Button =
    | 'open'
    | 'tariffs'
    | 'chooseTariff'
    | 'renew'
    | 'payAgain'
    | 'support'
    | 'activateTrial'
    | 'remindersOff';

type Send = {
    kind: string;
    /** The same key is never sent twice; null for replies to an action. */
    dedupeKey: string | null;
    text: (lang: T.Lang) => string;
    banner: string | null;
    buttons?: Button[];
    /** A reply keyboard to keep instead of inline buttons. */
    replyMarkup?: ReplyMarkup;
};

/** Paid tariffs are called by their key (START, LITE, PRO, BUSINESS). */
const TARIFF_NAMES: { [type: string]: { ru: string; en: string } | undefined } =
    {
        FREE: { ru: 'Тестовый доступ', en: 'Trial' },
        NOT_SUBSCRIBED: { ru: '—', en: '—' },
    };
const tariffName = (type: string, lang: 'ru' | 'en'): string =>
    TARIFF_NAMES[type]?.[lang] ?? type;

const dayKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * System messages of the bot: a banner from the approved set, the text with
 * the person's own numbers under it, and buttons. Russian banners go to RU
 * users only; others get the same text without a picture. A message never
 * breaks what caused it, and one event is never sent twice.
 */
@Injectable()
export class UserBotNotifyService {
    /** Telegram file ids of uploaded banners: each file is uploaded once. */
    private readonly fileIds = new Map<string, string>();

    constructor(
        private readonly prisma: PrismaService,
        private readonly moduleRef: ModuleRef,
        @InjectPinoLogger(UserBotNotifyService.name)
        private readonly logger: PinoLogger,
    ) {}

    // ── payments ─────────────────────────────────────────────────────

    async paymentResults(results: ProcessInvoicePaidResult[]): Promise<void> {
        for (const result of results) {
            if (result.status === 'activated') await this.paid(result);
            else if (result.status === 'expired')
                await this.notCompleted(result.orderId);
            else if (result.status === 'pending' && result.partial)
                await this.usdtPartial(result.partial);
        }
    }

    paid(result: Activated): Promise<boolean> {
        return this.attempt('paid', async () => {
            const user = await this.receiver(result.telegramId);
            if (!user) return;
            const months = currentTariffs().periods[result.subscribePlan];
            const extended = !!result.extended;
            await this.send(user, {
                kind: extended ? 'extended' : 'paid',
                dedupeKey: `paid:${result.orderId}`,
                banner: tariffBanner(
                    extended ? 'B' : 'A',
                    result.subscribeType,
                    months,
                ),
                buttons: ['open'],
                text: (lang) =>
                    T.paidText(lang, {
                        tariff: tariffName(result.subscribeType, lang),
                        period: periodLabel(months, lang),
                        endsAt: this.date(result.subscriptionEndsAt, lang),
                        balance: this.num(user.tokenLeft, lang),
                        extended,
                    }),
            });
        });
    }

    notCompleted(orderId: string): Promise<boolean> {
        return this.attempt('not completed', async () => {
            const payment = await this.prisma.payment.findUnique({
                where: { orderId },
                include: { user: true },
            });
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
            await this.send(payment.user, {
                kind: 'not_completed',
                dedupeKey: `not_completed:${orderId}`,
                banner: EVENT_BANNER.notCompleted,
                buttons: ['payAgain', 'support'],
                text: (lang) =>
                    T.notCompletedText(lang, {
                        tariff: tariffName(payment.subscribeType, lang),
                    }),
            });
        });
    }

    usdtPartial(p: Partial): Promise<boolean> {
        return this.attempt('usdt partial', async () => {
            const user = await this.receiver(p.telegramId);
            if (!user) return;
            const remaining = Math.max(0, Number(p.total) - Number(p.received));
            await this.send(user, {
                kind: 'usdt_partial',
                dedupeKey: `usdt_partial:${p.orderId}:${p.received}`,
                banner: EVENT_BANNER.usdtPartial,
                buttons: ['support'],
                text: (lang) =>
                    T.usdtPartialText(lang, {
                        tariff: tariffName(p.subscribeType, lang),
                        paid: String(+Number(p.received).toFixed(6)),
                        total: String(+Number(p.total).toFixed(6)),
                        remaining: String(+remaining.toFixed(6)),
                        network: p.network,
                    }),
            });
        });
    }

    // ── subscription ─────────────────────────────────────────────────

    ending(telegramId: string, days: 3 | 1): Promise<boolean> {
        return this.attempt('ending', async () => {
            const user = await this.receiver(telegramId);
            if (!user?.subscriptionEndsAt || !user.isSubscriptionActive) return;
            const endsAt = user.subscriptionEndsAt;
            await this.send(user, {
                kind: `ending_${days}`,
                dedupeKey: `ending_${days}:${telegramId}:${dayKey(endsAt)}`,
                banner:
                    days === 3 ? EVENT_BANNER.ending3 : EVENT_BANNER.ending1,
                buttons: ['renew'],
                text: (lang) =>
                    T.endingText(lang, days, {
                        tariff: tariffName(user.subscribeType, lang),
                        endsAt: this.date(endsAt, lang),
                        balance: this.num(user.tokenLeft, lang),
                    }),
            });
        });
    }

    ended(telegramId: string, type: SubscribeType): Promise<boolean> {
        return this.attempt('ended', async () => {
            const user = await this.receiver(telegramId);
            if (!user) return;
            await this.send(user, {
                kind: 'ended',
                dedupeKey: `ended:${telegramId}:${dayKey(new Date())}`,
                banner: EVENT_BANNER.ended,
                buttons: ['chooseTariff'],
                text: (lang) =>
                    T.endedText(lang, { tariff: tariffName(type, lang) }),
            });
        });
    }

    nextActivated(telegramId: string): Promise<boolean> {
        return this.attempt('next activated', async () => {
            const user = await this.receiver(telegramId);
            if (!user?.subscriptionEndsAt || !user.subscribePlan) return;
            const endsAt = user.subscriptionEndsAt;
            const months = currentTariffs().periods[user.subscribePlan];
            const share = await this.prisma.tokenGrant.findFirst({
                where: { userId: user.id, issuedAt: { not: null } },
                orderBy: { issuedAt: 'desc' },
                select: { amount: true },
            });
            await this.send(user, {
                kind: 'next_activated',
                dedupeKey: `next_activated:${telegramId}:${dayKey(new Date())}`,
                banner: tariffBanner('C', user.subscribeType, months),
                buttons: ['open'],
                text: (lang) =>
                    T.nextActivatedText(lang, {
                        tariff: tariffName(user.subscribeType, lang),
                        endsAt: this.date(endsAt, lang),
                        amount: this.num(share?.amount ?? 0, lang),
                    }),
            });
        });
    }

    /** A monthly share of a long tariff opened. */
    tokensIssued(telegramId: string, amount: number): Promise<boolean> {
        return this.attempt('tokens issued', async () => {
            const user = await this.receiver(telegramId);
            if (!user) return;
            const part = await this.currentPart(user.id);
            await this.send(user, {
                kind: 'tokens_issued',
                dedupeKey: `tokens_issued:${telegramId}:${dayKey(new Date())}`,
                banner: part ? tokensBanner(part.months, part.number) : null,
                buttons: ['open'],
                text: (lang) =>
                    T.tokensIssuedText(lang, {
                        tariff: tariffName(user.subscribeType, lang),
                        amount: this.num(amount, lang),
                        balance: this.num(user.tokenLeft, lang),
                        nextAt: part?.nextAt && this.date(part.nextAt, lang),
                    }),
            });
        });
    }

    /**
     * Runs every few minutes over people who spent tokens a moment ago:
     * one «running low» at 20% of the month's share and one «run out» per
     * share. A charge that is still in flight may be refunded, so people with
     * an unfinished generation wait for the next run.
     */
    async checkTokenBalances(now = new Date()): Promise<void> {
        const users = await this.prisma.user.findMany({
            where: {
                isSubscriptionActive: true,
                lastSpentAt: {
                    gte: new Date(now.getTime() - 60 * 60 * 1000),
                    lte: new Date(now.getTime() - 2 * 60 * 1000),
                },
                aiGenerationJobs: {
                    none: {
                        status: {
                            in: [JobStatus.PENDING, JobStatus.PROCESSING],
                        },
                    },
                },
            },
        });
        for (const user of users) {
            await this.attempt('tokens balance', () => this.tokenBalance(user));
        }
    }

    private async tokenBalance(
        user: Receiver & {
            id: string;
            tokenLeft: number;
            subscribeType: SubscribeType;
            subscriptionEndsAt: Date | null;
            lastTokenIssueAt: Date | null;
        },
    ) {
        const share = await this.prisma.tokenGrant.findFirst({
            where: { userId: user.id, issuedAt: { not: null } },
            orderBy: { issuedAt: 'desc' },
            select: { amount: true },
        });
        const base =
            share?.amount ??
            (user.subscribeType === SubscribeType.FREE ? TRIAL_BASE : 0);
        const marker = (
            user.lastTokenIssueAt ??
            user.subscriptionEndsAt ??
            new Date(0)
        ).toISOString();
        const out = user.tokenLeft < 1;
        const low = !out && base > 0 && user.tokenLeft <= base * 0.2;
        if (!out && !low) return;

        const next = await this.prisma.tokenGrant.findFirst({
            where: { userId: user.id, issuedAt: null },
            orderBy: { dueAt: 'asc' },
            select: { amount: true, dueAt: true },
        });
        const params = (lang: T.Lang): T.TokensParams => ({
            tariff: tariffName(user.subscribeType, lang),
            left: this.num(user.tokenLeft, lang),
            endsAt: user.subscriptionEndsAt
                ? this.date(user.subscriptionEndsAt, lang)
                : undefined,
            next: next
                ? {
                      amount: this.num(next.amount, lang),
                      at: this.date(next.dueAt, lang),
                  }
                : undefined,
        });
        if (out) {
            // «Running low» is old news once the balance is empty.
            await this.claim(
                user.telegramId,
                'tokens_low',
                `tokens_low:${user.telegramId}:${marker}`,
            );
            await this.send(user, {
                kind: 'tokens_out',
                dedupeKey: `tokens_out:${user.telegramId}:${marker}`,
                banner: EVENT_BANNER.tokensOut,
                buttons: ['tariffs'],
                text: (lang) => T.tokensOutText(lang, params(lang)),
            });
            return;
        }
        await this.send(user, {
            kind: 'tokens_low',
            dedupeKey: `tokens_low:${user.telegramId}:${marker}`,
            banner: EVENT_BANNER.tokensLow,
            buttons: ['tariffs'],
            text: (lang) => T.tokensLowText(lang, params(lang)),
        });
    }

    // ── trial ────────────────────────────────────────────────────────

    /** The reply to «Активировать»: keeps the bot's own keyboard. */
    trialActivated(
        telegramId: string,
        replyMarkup?: ReplyMarkup,
    ): Promise<boolean> {
        return this.attempt('trial activated', async () => {
            const user = await this.receiver(telegramId);
            if (!user?.subscriptionEndsAt) return;
            const endsAt = user.subscriptionEndsAt;
            await this.send(user, {
                kind: 'trial_activated',
                dedupeKey: null,
                banner: EVENT_BANNER.trialActivated,
                replyMarkup,
                text: (lang) =>
                    T.trialActivatedText(lang, {
                        endsAt: this.date(endsAt, lang),
                    }),
            });
        });
    }

    trialEnding(telegramId: string): Promise<boolean> {
        return this.attempt('trial ending', async () => {
            const user = await this.receiver(telegramId);
            if (
                !user?.subscriptionEndsAt ||
                user.subscribeType !== SubscribeType.FREE
            )
                return;
            const endsAt = user.subscriptionEndsAt;
            await this.send(user, {
                kind: 'trial_ending',
                dedupeKey: `trial_ending:${telegramId}:${dayKey(endsAt)}`,
                banner: EVENT_BANNER.trialEnding,
                buttons: ['chooseTariff'],
                text: (lang) =>
                    T.trialEndingText(lang, {
                        endsAt: this.date(endsAt, lang),
                    }),
            });
        });
    }

    trialEnded(telegramId: string): Promise<boolean> {
        return this.attempt('trial ended', async () => {
            const user = await this.receiver(telegramId);
            if (!user) return;
            await this.send(user, {
                kind: 'trial_ended',
                dedupeKey: `trial_ended:${telegramId}`,
                banner: EVENT_BANNER.trialEnded,
                buttons: ['chooseTariff'],
                text: (lang) => T.trialEndedText(lang),
            });
        });
    }

    // ── reminders (can be turned off) ───────────────────────────────

    trialNotActivated(telegramId: string, days: 2 | 7 | 30): Promise<boolean> {
        return this.attempt('trial not activated', async () => {
            const user = await this.receiver(telegramId);
            if (!user || user.remindersOff) return;
            await this.send(user, {
                kind: `trial_not_activated_${days}`,
                dedupeKey: `trial_not_activated_${days}:${telegramId}:${dayKey(new Date())}`,
                banner: EVENT_BANNER.trialNotActivated,
                buttons: ['activateTrial', 'remindersOff'],
                text: (lang) => T.trialNotActivatedText(lang, days),
            });
        });
    }

    trialLapsed(telegramId: string, days: 2 | 7): Promise<boolean> {
        return this.attempt('trial lapsed', async () => {
            const user = await this.receiver(telegramId);
            if (!user || user.remindersOff) return;
            await this.send(user, {
                kind: `trial_lapsed_${days}`,
                dedupeKey: `trial_lapsed_${days}:${telegramId}`,
                banner: EVENT_BANNER.trialLapsed,
                buttons: ['chooseTariff', 'remindersOff'],
                text: (lang) => T.trialLapsedText(lang, days),
            });
        });
    }

    async turnRemindersOff(telegramId: string): Promise<T.Lang> {
        const user = await this.prisma.user.update({
            where: { telegramId },
            data: { remindersOff: true },
            select: { language: true },
        });
        return user.language === UserLanguage.EN ? 'en' : 'ru';
    }

    // ── promo ────────────────────────────────────────────────────────

    /** The reply to an accepted promo code, with its own text and keyboard. */
    promoApplied(
        telegramId: string,
        text: string,
        replyMarkup?: ReplyMarkup,
    ): Promise<boolean> {
        return this.attempt('promo applied', async () => {
            const user = await this.receiver(telegramId);
            if (!user) return;
            await this.send(user, {
                kind: 'promo_applied',
                dedupeKey: null,
                banner: EVENT_BANNER.promoApplied,
                replyMarkup,
                text: () => text,
            });
        });
    }

    // ── sending ──────────────────────────────────────────────────────

    private async send(user: Receiver, message: Send): Promise<void> {
        if (
            message.dedupeKey &&
            !(await this.claim(
                user.telegramId,
                message.kind,
                message.dedupeKey,
            ))
        )
            return;
        const lang: T.Lang = user.language === UserLanguage.EN ? 'en' : 'ru';
        const text = message.text(lang);
        const reply_markup =
            message.replyMarkup ?? this.keyboard(lang, message.buttons);
        const extra = {
            parse_mode: 'HTML' as const,
            ...(reply_markup ? { reply_markup } : {}),
        };
        try {
            await this.deliver(
                user.telegramId,
                lang,
                message.banner,
                text,
                extra,
            );
        } catch (error) {
            // A blocked bot stays blocked; anything else may pass next time.
            const blocked =
                error instanceof Error &&
                'code' in error &&
                (error.code === 403 || error.code === 400);
            if (message.dedupeKey && !blocked)
                await this.prisma.botNotification
                    .deleteMany({ where: { dedupeKey: message.dedupeKey } })
                    .catch(() => undefined);
            throw error;
        }
    }

    private async deliver(
        telegramId: string,
        lang: T.Lang,
        banner: string | null,
        text: string,
        extra: { parse_mode: 'HTML'; reply_markup?: ReplyMarkup },
    ) {
        const bot = this.bot();
        // Banners are in Russian; a caption is at most 1024 characters.
        if (lang === 'ru' && banner && text.length <= 1024) {
            const file = bannerFile(banner);
            const cached = this.fileIds.get(file);
            const sent = await bot.sendStoredPhoto(
                telegramId,
                cached ?? { source: getPublicAssetPath(file) },
                { caption: text, ...extra },
            );
            const id = sent.photo?.[sent.photo.length - 1]?.file_id;
            if (!cached && id) this.fileIds.set(file, id);
            return;
        }
        await bot.sendMessage(telegramId, text, extra);
    }

    /** False when this event was already sent. */
    private async claim(
        telegramId: string,
        kind: string,
        dedupeKey: string,
    ): Promise<boolean> {
        const { count } = await this.prisma.botNotification.createMany({
            data: [{ telegramId, kind, dedupeKey }],
            skipDuplicates: true,
        });
        return count === 1;
    }

    private keyboard(lang: T.Lang, buttons?: Button[]) {
        if (!buttons?.length) return undefined;
        const labels = T.BUTTONS[lang];
        const username = this.bot().getUsername();
        const app = username ? `https://t.me/${username}/app` : null;
        const tariffs = app && `${app}?startapp=tariffs`;
        const rows: InlineKeyboardButton[][] = [];
        for (const button of buttons) {
            if (button === 'support') {
                rows.push([Markup.button.url(labels.support, SUPPORT_URL)]);
            } else if (button === 'remindersOff') {
                rows.push([
                    Markup.button.callback(
                        labels.remindersOff,
                        REMINDERS_OFF_ACTION,
                    ),
                ]);
            } else if (button === 'open') {
                if (app) rows.push([Markup.button.url(labels.open, app)]);
            } else if (tariffs) {
                rows.push([Markup.button.url(labels[button], tariffs)]);
            }
        }
        return rows.length
            ? Markup.inlineKeyboard(rows).reply_markup
            : undefined;
    }

    private async receiver(telegramId: string) {
        return this.prisma.user.findUnique({ where: { telegramId } });
    }

    /** The month part of the latest purchase: 7 of 12, and when the next opens. */
    private async currentPart(userId: string) {
        const latest = await this.prisma.tokenGrant.findFirst({
            where: { userId, issuedAt: { not: null } },
            orderBy: { issuedAt: 'desc' },
            select: { createdAt: true },
        });
        if (!latest) return null;
        const grants = await this.prisma.tokenGrant.findMany({
            where: { userId, createdAt: latest.createdAt },
            orderBy: { dueAt: 'asc' },
            select: { issuedAt: true, dueAt: true },
        });
        return {
            months: grants.length,
            number: grants.filter((grant) => grant.issuedAt).length,
            nextAt: grants.find((grant) => !grant.issuedAt)?.dueAt,
        };
    }

    private date(date: Date, lang: T.Lang) {
        return formatDate(
            date,
            lang === 'en' ? UserLanguage.EN : UserLanguage.RU,
        );
    }

    private num(value: number, lang: T.Lang) {
        return formatNumber(
            value,
            lang === 'en' ? UserLanguage.EN : UserLanguage.RU,
        );
    }

    private bot(): BotService {
        return this.moduleRef.get(BotService, { strict: false });
    }

    /** A message never breaks what caused it: failures are logged. */
    private async attempt(
        kind: string,
        action: () => Promise<void>,
    ): Promise<boolean> {
        try {
            await action();
            return true;
        } catch (error) {
            this.logger.warn(
                {
                    kind,
                    error:
                        error instanceof Error ? error.message : String(error),
                },
                'System message not sent',
            );
            return false;
        }
    }
}
