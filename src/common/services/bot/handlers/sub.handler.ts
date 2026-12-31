import { Context, Telegraf } from 'telegraf';
import { UserLanguage } from '@/generated/prisma/enums';
import type { PromoCode } from '@/generated/prisma/client';
import {
    appliedText,
    isDiscount,
    offerLabel,
    priceOf,
    quote,
} from '@/common/promo/promo-price';
import { PromoError } from '@/common/promo/promo-text';
import { BotSession } from '@/common/services/ai';
import { getHomeKeyboardRegistered } from '../keyboards/home.keyboard';
import {
    getChooseSubKeyboard,
    getSubsPlansKeyboard,
    getSubsTypesKeyboard,
} from '../keyboards/subs.keyboard';
import { formatRub } from '../utils';
import { getI18nForUser, I18nBundle } from '../i18n';
import { parseTariffButton } from '../i18n/tariff-buttons';
import { registerLocalizedHears } from '../i18n/register-localized-hears';
import { BotHandlerDeps } from '../types/bot-handler-deps.type';
import { getSupportInnerKeyboard } from '../keyboards/support.keyboard';
import { replyMenuPhoto } from '../utils/menu-photo';

type BotContext = Context & { session: BotSession };

function setPendingPromo(ctx: Context, pending: boolean) {
    const botCtx = ctx as BotContext;
    botCtx.session ??= {};
    botCtx.session.pendingPromo = pending || undefined;
}

const langOf = (i18n: I18nBundle) =>
    i18n.lang === UserLanguage.EN ? 'en' : 'ru';

/** Heads the tariff texts while the user has a discount. */
const withPromo = (i18n: I18nBundle, promo: PromoCode | null, text: string) =>
    promo
        ? `${i18n.promo.active(promo.code, offerLabel(promo, langOf(i18n)))}\n\n${text}`
        : text;

export const registerSubHandler = (
    bot: Telegraf,
    deps: Pick<
        BotHandlerDeps,
        | 'userModelService'
        | 'telegramStarsService'
        | 'promoService'
        | 'notifyService'
    >,
) => {
    const { userModelService, telegramStarsService, promoService } = deps;

    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.subsTariffs,
        async (ctx) => {
            if (!ctx.from) return;

            const user = await userModelService.getUserByTelegramId(
                ctx.from.id.toString(),
            );
            const i18n = getI18nForUser(user);
            const promo = user && (await promoService.activeDiscount(user.id));

            setPendingPromo(ctx, false);
            await userModelService.updateUserLastActivityAt(
                ctx.from.id.toString(),
            );
            await replyMenuPhoto(
                ctx,
                'tarrifs.png',
                withPromo(i18n, promo, i18n.subs.chooseSub),
                getChooseSubKeyboard(i18n),
            );
        },
    );

    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.promo,
        async (ctx) => {
            if (!ctx.from) return;
            const user = await userModelService.getUserByTelegramId(
                ctx.from.id.toString(),
            );
            const i18n = getI18nForUser(user);
            if (!user) return;

            setPendingPromo(ctx, true);
            await ctx.reply(i18n.promo.ask, {
                ...getSupportInnerKeyboard(i18n),
                parse_mode: 'HTML',
            });
        },
    );

    // Before the tariff buttons and the tools: a code may look like anything.
    bot.on('text', async (ctx, next) => {
        const { text } = ctx.message;
        if (
            !(ctx as unknown as BotContext).session?.pendingPromo ||
            text.startsWith('/') ||
            // An old keyboard is still open in the chat.
            parseTariffButton(text)
        )
            return next();

        const user = await userModelService.getUserByTelegramId(
            ctx.from.id.toString(),
        );
        if (!user) return next();
        const i18n = getI18nForUser(user);

        try {
            const applied = await promoService.apply(text, user.id, user.id);
            setPendingPromo(ctx, false);
            const reply = i18n.promo.applied(
                appliedText(applied, langOf(i18n)),
            );
            // Tokens and a tariff can be spent at once.
            const keyboard =
                isDiscount(applied.promo.kind) || applied.needsPlan
                    ? getChooseSubKeyboard(i18n)
                    : getHomeKeyboardRegistered(i18n);
            const sent = await deps.notifyService.promoApplied(
                ctx.from.id.toString(),
                reply,
                keyboard.reply_markup,
            );
            if (!sent) await ctx.reply(reply, keyboard);
        } catch (error) {
            if (!(error instanceof PromoError)) throw error;
            await ctx.reply(
                i18n.promo.failed(error.text(langOf(i18n))),
                getSupportInnerKeyboard(i18n),
            );
        }
    });

    bot.hears(matchTariffButton, async (ctx) => {
        // Matched again here: prices may change between the two.
        const telegramId = ctx.from.id.toString();
        const user = await userModelService.getUserByTelegramId(telegramId);
        const promo = user && (await promoService.activeDiscount(user.id));
        const button = parseTariffButton(ctx.message.text, promo) ?? {
            kind: 'stale',
        };
        const i18n = getI18nForUser(user);

        await userModelService.updateUserLastActivityAt(telegramId);

        if (button.kind === 'stale') {
            await ctx.reply(i18n.subs.pricesChanged, {
                ...getChooseSubKeyboard(i18n),
                parse_mode: 'HTML',
            });
            return;
        }

        if (button.kind === 'period') {
            await ctx.reply(
                withPromo(i18n, promo, i18n.subs.subTextForPeriod(button.plan)),
                {
                    ...getSubsPlansKeyboard(i18n, button.plan, promo),
                    parse_mode: 'HTML',
                },
            );
            return;
        }

        const { plan, type } = button;
        if (button.kind === 'tariff') {
            const text = i18n.subs.subTextForSubType(type, plan);
            const before = priceOf(null, type, plan).stars;
            const after = priceOf(promo, type, plan).stars;
            const price =
                after < before
                    ? `\n\n${i18n.promo.starsPrice(formatRub(before), formatRub(after))}`
                    : '';
            await ctx.reply(withPromo(i18n, promo, text) + price, {
                ...getSubsTypesKeyboard(i18n, plan, type, promo),
                parse_mode: 'HTML',
            });
            return;
        }

        if (!user) return;

        if (!telegramStarsService.isConfigured()) {
            await ctx.reply(i18n.payment.starsNotConfigured, {
                parse_mode: 'HTML',
            });
            return;
        }

        try {
            const { stars, promoId } = quote(promo, type, plan);
            const invoice = await telegramStarsService.createPendingPayment({
                userId: user.id,
                subscribeType: type,
                subscribePlan: plan,
                amountStars: stars,
                promoId,
                periodLabel: i18n.records.subPlanToPeriod[plan],
                tariffLabel: i18n.records.subTypeToText[type],
            });

            await ctx.reply(
                i18n.payment.invoiceCreatedStars(
                    formatRub(invoice.amountStars),
                    i18n.records.subTypeToText[type],
                    i18n.records.subPlanToPeriod[plan],
                ),
                { parse_mode: 'HTML' },
            );

            await ctx.replyWithInvoice({
                title: invoice.title,
                description: invoice.description,
                payload: invoice.orderId,
                provider_token: '',
                currency: 'XTR',
                prices: invoice.prices,
            });
        } catch {
            await ctx.reply(i18n.payment.error, {
                parse_mode: 'HTML',
            });
        }
    });
};

/** Telegraf only needs a truthy match; the handler reads the button itself. */
const matchTariffButton = (text: string) =>
    parseTariffButton(text) ? /^[\s\S]*$/.exec(text) : null;
