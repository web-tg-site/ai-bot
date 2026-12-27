import { Telegraf } from 'telegraf';
import {
    getChooseSubKeyboard,
    getSubsPlansKeyboard,
    getSubsTypesKeyboard,
} from '../keyboards/subs.keyboard';
import { SUB_PLAN_TO_COST } from '../records';
import { formatRub } from '../utils';
import { getI18nForUser } from '../i18n';
import { parseTariffButton } from '../i18n/tariff-buttons';
import { registerLocalizedHears } from '../i18n/register-localized-hears';
import { BotHandlerDeps } from '../types/bot-handler-deps.type';
import { replyMenuPhoto } from '../utils/menu-photo';

export const registerSubHandler = (
    bot: Telegraf,
    deps: Pick<BotHandlerDeps, 'userModelService' | 'telegramStarsService'>,
) => {
    const { userModelService, telegramStarsService } = deps;

    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.subsTariffs,
        async (ctx) => {
            if (!ctx.from) return;

            const user = await userModelService.getUserByTelegramId(
                ctx.from.id.toString(),
            );
            const i18n = getI18nForUser(user);

            await userModelService.updateUserLastActivityAt(
                ctx.from.id.toString(),
            );
            await replyMenuPhoto(
                ctx,
                'tarrifs.png',
                i18n.subs.chooseSub,
                getChooseSubKeyboard(i18n),
            );
        },
    );

    bot.hears(matchTariffButton, async (ctx) => {
        // Matched again here: prices may change between the two.
        const button = parseTariffButton(ctx.message.text) ?? { kind: 'stale' };
        const telegramId = ctx.from.id.toString();
        const user = await userModelService.getUserByTelegramId(telegramId);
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
            await ctx.reply(i18n.subs.subTextForPeriod(button.plan), {
                ...getSubsPlansKeyboard(i18n, button.plan),
                parse_mode: 'HTML',
            });
            return;
        }

        const { plan, type } = button;
        if (button.kind === 'tariff') {
            await ctx.reply(i18n.subs.subTextForSubType(type, plan), {
                ...getSubsTypesKeyboard(i18n, plan, type),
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
            const invoice = await telegramStarsService.createPendingPayment({
                userId: user.id,
                subscribeType: type,
                subscribePlan: plan,
                amountStars: SUB_PLAN_TO_COST[plan][type].stars,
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
