import { Telegraf } from 'telegraf';
import { REMINDERS_OFF_ACTION } from '@/common/notifications/token';
import { BUTTONS } from '@/common/notifications/texts';
import type { UserBotNotifyService } from '@/common/notifications/user-bot-notify.service';

/** «Не присылать напоминания» under trial and come-back reminders. */
export const registerNotifyHandler = (
    bot: Telegraf,
    notifyService: UserBotNotifyService,
) => {
    bot.action(REMINDERS_OFF_ACTION, async (ctx) => {
        const lang = await notifyService.turnRemindersOff(
            ctx.from.id.toString(),
        );
        await ctx.answerCbQuery(BUTTONS[lang].remindersOffDone);
        // Leave the other buttons, drop this one.
        const markup =
            ctx.callbackQuery.message &&
            'reply_markup' in ctx.callbackQuery.message
                ? ctx.callbackQuery.message.reply_markup
                : undefined;
        const rows = (markup?.inline_keyboard ?? [])
            .map((row) =>
                row.filter(
                    (button) =>
                        !('callback_data' in button) ||
                        button.callback_data !== REMINDERS_OFF_ACTION,
                ),
            )
            .filter((row) => row.length);
        await ctx
            .editMessageReplyMarkup({ inline_keyboard: rows })
            .catch(() => undefined);
    });
};
