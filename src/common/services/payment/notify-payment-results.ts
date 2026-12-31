import type { UserMailService } from '@/common/mail/user-mail.service';
import type { UserBotNotifyService } from '@/common/notifications/user-bot-notify.service';
import type { ProcessInvoicePaidResult } from './payment.types';

/** Emails and bot messages about payments; neither can fail the payment. */
export async function notifyPaymentResults(
    notify: UserBotNotifyService,
    userMail: UserMailService,
    results: ProcessInvoicePaidResult[],
): Promise<void> {
    for (const result of results) {
        if (result.status === 'expired') {
            await userMail.notCompleted(result.orderId);
        } else if (result.status === 'activated') {
            // First: a blocked bot must not cost the buyer the email.
            await userMail.paid(result.orderId, result.subscriptionEndsAt);
        }
    }
    await notify.paymentResults(results);
}
