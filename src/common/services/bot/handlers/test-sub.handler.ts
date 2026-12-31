import { UserModelService } from '@/common/models/user';
import { Telegraf } from 'telegraf';
import {
    getFreeSubKeyboard,
    getMySubKeyboard,
    getSubActivateKeyboard,
} from '../keyboards';
import { getDateEndSub, getDateEndSubToDb } from '../utils';
import { SubscribeType } from '@/generated/prisma/enums';
import { TRIAL_TOKENS } from '@/common/config';
import { getI18nForUser } from '../i18n';
import { registerLocalizedHears } from '../i18n/register-localized-hears';
import type { UserBotNotifyService } from '@/common/notifications/user-bot-notify.service';

export const registerTestSubHandler = (
    bot: Telegraf,
    userModelService: UserModelService,
    notifyService: UserBotNotifyService,
) => {
    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.freeWeek,
        async (ctx) => {
            if (!ctx.from) return;

            const user = await userModelService.getUserByTelegramId(
                ctx.from.id.toString(),
            );
            const i18n = getI18nForUser(user);

            await userModelService.updateUserLastActivityAt(
                ctx.from.id.toString(),
            );
            await ctx.reply(i18n.freeSub.text, {
                ...getFreeSubKeyboard(i18n),
                parse_mode: 'HTML',
            });
        },
    );

    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.activateTrial,
        async (ctx) => {
            if (!ctx.from) return;

            const user = await userModelService.getUserByTelegramId(
                ctx.from.id.toString(),
            );
            const i18n = getI18nForUser(user);

            // Old keyboards still have this button: a second trial must not
            // be given, and a paid subscription must not be overwritten.
            if (!user || user.useFreeSub || user.isSubscriptionActive) {
                await ctx.reply(i18n.freeSub.unavailable, {
                    ...getMySubKeyboard(i18n),
                    parse_mode: 'HTML',
                });
                return;
            }

            await userModelService.updateUserByTelegramId(
                ctx.from.id.toString(),
                {
                    subscribeType: SubscribeType.FREE,
                    useFreeSub: true,
                    subscriptionEndsAt: getDateEndSubToDb(7),
                    isSubscriptionActive: true,
                    lastSubscriptionType: SubscribeType.FREE,
                    // Tokens from a promo code stay.
                    tokenLeft: { increment: TRIAL_TOKENS },
                },
            );

            await userModelService.updateUserLastActivityAt(
                ctx.from.id.toString(),
            );

            const keyboard = getSubActivateKeyboard(i18n);
            const sent = await notifyService.trialActivated(
                ctx.from.id.toString(),
                keyboard.reply_markup,
            );
            if (!sent)
                await ctx.reply(i18n.freeSub.activateText(getDateEndSub(7)), {
                    ...keyboard,
                    parse_mode: 'HTML',
                });
        },
    );
};
