import { Context, Markup, Telegraf } from 'telegraf';

const SERVICE_CHAT_NOTICE =
    'Это служебный чат: сюда бот только присылает уведомления. Меню бота здесь отключено.';

function commandOf(ctx: Context): string | undefined {
    const message = ctx.message;
    if (!message || !('text' in message)) return undefined;
    return message.text.match(/^\/([a-z_]+)(?:@\S+)?/i)?.[1]?.toLowerCase();
}

/**
 * Groups are service chats (error / balance alerts), not a place to use the
 * bot. Only /chatid works there; /start removes the reply keyboard; every
 * other update from a group is dropped before the regular handlers.
 */
export const registerChatIdHandler = (bot: Telegraf) => {
    bot.use(async (ctx, next) => {
        const type = ctx.chat?.type;
        if (!type || type === 'private') return next();

        const command = commandOf(ctx);
        if (command === 'chatid') {
            await ctx.reply(`ID этого чата: <code>${ctx.chat.id}</code>`, {
                parse_mode: 'HTML',
                ...Markup.removeKeyboard(),
            });
        } else if (command === 'start' || command === 'menu') {
            await ctx.reply(SERVICE_CHAT_NOTICE, Markup.removeKeyboard());
        } else if (ctx.callbackQuery) {
            await ctx.answerCbQuery().catch(() => undefined);
        }
    });
};
