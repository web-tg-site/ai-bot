import { UserModelService } from '@/common/models/user';
import { UserLanguage } from '@/generated/prisma/enums';
import { Context, Telegraf } from 'telegraf';
import { getLanguagePickerKeyboard } from '../keyboards';
import { ru } from '../i18n/locales/ru';
import { registerLocalizedHears } from '../i18n/register-localized-hears';
import { enterTechSupport } from '../utils/enter-tech-support';
import { TECH_SUPPORT_START_PAYLOAD } from '../utils/format-tech-support';
import { showHome } from '../utils/show-home';

function getStartPayload(ctx: Context): string | undefined {
    const message = ctx.message;
    if (!message || !('text' in message) || typeof message.text !== 'string') {
        return undefined;
    }

    const match = message.text.match(/^\/start(?:@\S+)?(?:\s+(.+))?$/i);
    return match?.[1]?.trim() || undefined;
}

export const registerStartHandler = (
    bot: Telegraf,
    userModelService: UserModelService,
) => {
    bot.command('start', async (ctx) => {
        if (!ctx.from) return;

        const user = await userModelService.getUserByTelegramId(
            ctx.from.id.toString(),
        );

        if (!user) {
            await ctx.reply(ru.languagePicker.prompt, {
                ...getLanguagePickerKeyboard(ru),
                parse_mode: 'HTML',
            });
            return;
        }

        const currentUsername = ctx.from.username ?? null;
        if (user.telegramUsername !== currentUsername) {
            await userModelService.updateUserByTelegramId(
                ctx.from.id.toString(),
                {
                    telegramUsername: currentUsername,
                },
            );
        }

        if (getStartPayload(ctx) === TECH_SUPPORT_START_PAYLOAD) {
            await enterTechSupport(ctx, userModelService);
            return;
        }

        await showHome(ctx, userModelService);
    });

    bot.action(/^lang:(RU|EN)$/, async (ctx) => {
        if (!ctx.from) return;

        const language = ctx.match[1] as UserLanguage;
        const existingUser = await userModelService.getUserByTelegramId(
            ctx.from.id.toString(),
        );

        if (!existingUser) {
            await userModelService.createUser(
                ctx.from.id.toString(),
                ctx.from.username,
                language,
            );
        }

        await ctx.answerCbQuery();

        try {
            await ctx.deleteMessage();
        } catch {
            // message may already be deleted
        }

        await showHome(ctx, userModelService);
    });

    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.back,
        async (ctx) => {
            await showHome(ctx, userModelService);
        },
    );

    registerLocalizedHears(
        bot,
        (i18n) => i18n.buttons.start,
        async (ctx) => {
            await showHome(ctx, userModelService);
        },
    );
};
