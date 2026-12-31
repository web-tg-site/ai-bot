import type { SubscribePlan, SubscribeType } from '@/generated/prisma/enums';

export type ProcessInvoicePaidResult =
    | { status: 'not_found' }
    | { status: 'already_paid' }
    | {
          status: 'pending';
          /** A crypto invoice got part of the sum: the buyer should top up. */
          partial?: {
              orderId: string;
              telegramId: string;
              subscribeType: SubscribeType;
              received: string;
              total: string;
              network: string;
          };
      }
    /** Closed without a payment. */
    | { status: 'expired'; orderId: string }
    | {
          status: 'activated';
          orderId: string;
          telegramId: string;
          subscribeType: SubscribeType;
          subscribePlan: SubscribePlan;
          subscriptionEndsAt: Date;
          /** Paid while a subscription was running: its end moved further. */
          extended?: boolean;
      };
