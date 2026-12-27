import { Telegraf } from 'telegraf';

/**
 * /chatid in a group replies with that chat's id, so an admin can wire the
 * group into env vars (CHAT_MODEL_DENAY, CHAT_GENERATION_ERRORS).
 */
export const registerChatIdHandler = (bot: Telegraf) => {
    bot.command('chatid', async (ctx) => {
        if (!ctx.chat || ctx.chat.type === 'private') return;
        await ctx.reply(`ID этого чата: <code>${ctx.chat.id}</code>`, {
            parse_mode: 'HTML',
        });
    });
};
