import type { SubscribePlan, SubscribeType } from '@/generated/prisma/enums';

export type ProcessInvoicePaidResult =
    | { status: 'not_found' }
    | { status: 'already_paid' }
    | { status: 'pending' }
    /** Closed without a payment. */
    | { status: 'expired'; orderId: string }
    | {
          status: 'activated';
          orderId: string;
          telegramId: string;
          subscribeType: SubscribeType;
          subscribePlan: SubscribePlan;
          subscriptionEndsAt: Date;
      };
