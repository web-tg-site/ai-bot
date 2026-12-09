import { Telegraf } from 'telegraf';
import {
    getChooseSubKeyboard,
    getSubsPlanLabel,
    getSubsPlansKeyboard,
    getSubsTypesKeyboard,
} from '../keyboards/subs.keyboard';
import { SubscribePlan, SubscribeType } from '@/generated/prisma/enums';
import { SUB_PLAN_TO_COST } from '../records';
import { formatRub } from '../utils';
import { getI18nForUser } from '../i18n';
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

    for (const plan of Object.keys(SubscribePlan) as SubscribePlan[]) {
        registerLocalizedHears(
            bot,
            (i18n) => i18n.records.subPlanToPeriod[plan],
            async (ctx) => {
                if (!ctx.from) return;

                const user = await userModelService.getUserByTelegramId(
                    ctx.from.id.toString(),
                );
                const i18n = getI18nForUser(user);

                await userModelService.updateUserLastActivityAt(
                    ctx.from.id.toString(),
                );
                await ctx.reply(i18n.subs.subTextForPeriod(plan), {
                    ...getSubsPlansKeyboard(i18n, plan),
                    parse_mode: 'HTML',
                });
            },
        );
    }

    for (const plan of Object.keys(SubscribePlan) as SubscribePlan[]) {
        for (const type of Object.keys(SubscribeType) as SubscribeType[]) {
            if (
                type === SubscribeType.FREE ||
                type === SubscribeType.NOT_SUBSCRIBED
            )
                continue;

            const label = `${type} ${formatRub(SUB_PLAN_TO_COST[plan][type].stars)} ⭐`;

            bot.hears([getSubsPlanLabel(plan, type), label], async (ctx) => {
                if (!ctx.from) return;

                const user = await userModelService.getUserByTelegramId(
                    ctx.from.id.toString(),
                );
                const i18n = getI18nForUser(user);

                await userModelService.updateUserLastActivityAt(
                    ctx.from.id.toString(),
                );
                await ctx.reply(i18n.subs.subTextForSubType(type, plan), {
                    ...getSubsTypesKeyboard(i18n, plan, type),
                    parse_mode: 'HTML',
                });
            });
        }
    }

    for (const plan of Object.keys(SubscribePlan) as SubscribePlan[]) {
        for (const type of Object.keys(SubscribeType) as SubscribeType[]) {
            if (
                type === SubscribeType.FREE ||
                type === SubscribeType.NOT_SUBSCRIBED
            ) {
                continue;
            }

            const amountStars = SUB_PLAN_TO_COST[plan][type].stars;

            registerLocalizedHears(
                bot,
                (i18n) => i18n.buttons.stars(formatRub(amountStars)),
                async (ctx) => {
                    if (!ctx.from) return;

                    const user = await userModelService.getUserByTelegramId(
                        ctx.from.id.toString(),
                    );

                    if (!user) return;

                    const i18n = getI18nForUser(user);

                    await userModelService.updateUserLastActivityAt(
                        ctx.from.id.toString(),
                    );

                    if (!telegramStarsService.isConfigured()) {
                        await ctx.reply(i18n.payment.starsNotConfigured, {
                            parse_mode: 'HTML',
                        });
                        return;
                    }

                    try {
                        const invoice =
                            await telegramStarsService.createPendingPayment({
                                userId: user.id,
                                subscribeType: type,
                                subscribePlan: plan,
                                amountStars,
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
                },
            );
        }
    }
};
