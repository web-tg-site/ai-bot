/* eslint-disable @typescript-eslint/require-await -- async mocks mirror the real service signatures */
import { TokenBillingService } from './token-billing.service';

describe('TokenBillingService reserve/settle', () => {
    function make(start: number) {
        const balance = { value: start };
        const users = {
            getUserByTelegramId: jest.fn(async () => ({
                tokenLeft: balance.value,
            })),
            deductTokens: jest.fn(async (_t: string, amount: number) => {
                if (balance.value < amount)
                    return { success: false, balance: balance.value };
                balance.value -= amount;
                return { success: true, balance: balance.value };
            }),
            creditTokens: jest.fn(async (_t: string, amount: number) => {
                balance.value += amount;
                return { success: true, balance: balance.value };
            }),
        };
        return {
            service: new TokenBillingService(users as never),
            balance,
        };
    }

    it('reserve fails without touching the balance when it is too low', async () => {
        const { service, balance } = make(50);
        await expect(service.reserve('1', 100)).resolves.toMatchObject({
            success: false,
        });
        expect(balance.value).toBe(50);
    });

    it('settle refunds the difference when the real cost is lower', async () => {
        const { service, balance } = make(100);
        await service.reserve('1', 100);
        const settled = await service.settle('1', 100, 30);
        expect(settled).toEqual({ balance: 70, charged: 30 });
        expect(balance.value).toBe(70);
    });

    it('settle charges extra when the real cost is higher and the balance allows', async () => {
        const { service } = make(200);
        await service.reserve('1', 100);
        await expect(service.settle('1', 100, 150)).resolves.toEqual({
            balance: 50,
            charged: 150,
        });
    });

    it('settle keeps only the reservation when the extra does not fit', async () => {
        const { service } = make(110);
        await service.reserve('1', 100);
        await expect(service.settle('1', 100, 150)).resolves.toEqual({
            balance: 10,
            charged: 100,
        });
    });
});
