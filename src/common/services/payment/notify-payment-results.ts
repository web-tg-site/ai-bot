import type { UserMailService } from '@/common/mail/user-mail.service';
import { BotService } from '@/common/services/bot';
import { UserModelService } from '@/common/models/user';
import type { ProcessInvoicePaidResult } from './payment.types';
import { getI18nForUser } from '@/common/services/bot/i18n';
import { formatDate } from '@/common/services/bot/i18n/format';

export async function notifyPaymentResults(
    botService: BotService,
    userModelService: UserModelService,
    userMail: UserMailService,
    results: ProcessInvoicePaidResult[],
): Promise<void> {
    for (const result of results) {
        if (result.status === 'expired') {
            await userMail.notCompleted(result.orderId);
            continue;
        }
        if (result.status !== 'activated') {
            continue;
        }

        // First: a blocked bot must not cost the buyer the email.
        await userMail.paid(result.orderId, result.subscriptionEndsAt);

        const user = await userModelService.getUserByTelegramId(
            result.telegramId,
        );
        const i18n = getI18nForUser(user);

        await botService.sendMessage(
            result.telegramId,
            i18n.payment.success(
                i18n.records.subTypeToText[result.subscribeType],
                i18n.records.subPlanToPeriod[result.subscribePlan],
                formatDate(result.subscriptionEndsAt, i18n.lang),
            ),
            { parse_mode: 'HTML' },
        );
    }
}
