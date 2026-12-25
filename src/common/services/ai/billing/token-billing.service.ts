import { Injectable } from '@nestjs/common';
import { UserModelService } from '@/common/models/user';
import { calculateToolTokenCost } from '@/common/config/ai-tools.registry';
import { AiToolConfig } from '@/common/config/ai-tools.registry';

export type TokenReserveResult = {
    allowed: boolean;
    balance: number;
    cost: number;
};

@Injectable()
export class TokenBillingService {
    constructor(private readonly userModelService: UserModelService) {}

    calculateCost(
        tool: AiToolConfig,
        options?:
            | {
                  durationSeconds?: number;
                  topazScale?: number;
                  quality?: string;
                  resolution?: string;
                  apiframeAction?: import('@/common/config/apiframe.config').ApiframeAction;
                  nanoThinkingLevel?: 'minimal' | 'high';
                  nanoGoogleSearch?: boolean;
              }
            | number,
    ): number {
        return calculateToolTokenCost(tool, options);
    }

    async checkBalance(
        telegramId: string,
        cost: number,
    ): Promise<TokenReserveResult> {
        const user =
            await this.userModelService.getUserByTelegramId(telegramId);

        if (!user) {
            return { allowed: false, balance: 0, cost };
        }

        return {
            allowed: user.tokenLeft >= cost,
            balance: user.tokenLeft,
            cost,
        };
    }

    async commit(
        telegramId: string,
        cost: number,
    ): Promise<{ success: boolean; balance: number }> {
        return this.userModelService.deductTokens(telegramId, cost);
    }

    /**
     * Charge the expected cost up front, before any paid provider call.
     * deductTokens is a single conditional UPDATE, so parallel requests can
     * never spend the same balance twice.
     */
    async reserve(
        telegramId: string,
        cost: number,
    ): Promise<{ success: boolean; balance: number }> {
        if (cost <= 0) {
            const check = await this.checkBalance(telegramId, 0);
            return { success: true, balance: check.balance };
        }
        return this.commit(telegramId, cost);
    }

    /**
     * Reconcile a reservation with the real cost once the provider answered
     * (chat models bill by usage). Extra cost is charged only if the balance
     * still covers it; the user already has the result either way.
     */
    async settle(
        telegramId: string,
        reserved: number,
        actual: number,
    ): Promise<{ balance: number; charged: number }> {
        const delta = actual - reserved;
        if (delta > 0) {
            const extra = await this.commit(telegramId, delta);
            if (extra.success) {
                return { balance: extra.balance, charged: actual };
            }
            const check = await this.checkBalance(telegramId, 0);
            return { balance: check.balance, charged: reserved };
        }
        if (delta < 0) {
            const back = await this.refund(telegramId, -delta);
            return { balance: back.balance, charged: actual };
        }
        const check = await this.checkBalance(telegramId, 0);
        return { balance: check.balance, charged: actual };
    }

    async refund(
        telegramId: string,
        amount: number,
    ): Promise<{ success: boolean; balance: number }> {
        return this.userModelService.creditTokens(telegramId, amount);
    }
}
