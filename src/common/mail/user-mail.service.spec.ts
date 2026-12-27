import { UserMailService } from './user-mail.service';

const PAYMENT = {
    orderId: 'o1',
    userId: 'u1',
    provider: 'ANTILOPAY',
    subscribeType: 'PRO',
    subscribePlan: 'MONTHLY',
    amountRub: '5990.00',
    receiptEmail: 'buyer@example.com',
    hiddenAt: null,
    createdAt: new Date(),
    user: { email: 'old@example.com' },
};
const USER = {
    language: 'RU',
    email: null,
    subscribeType: 'PRO',
    subscriptionEndsAt: new Date('2027-01-26T09:00:00Z'),
    tokenLeft: 2180,
    nextSubscription: null,
    payments: [{ receiptEmail: 'buyer@example.com' }],
};

function setup(payment: object | null, user: object | null = null, newer = 0) {
    const send = jest.fn().mockResolvedValue(undefined);
    const logger = { error: jest.fn() };
    const service = new UserMailService(
        { send, isConfigured: () => true, address: 'info@x.io' } as never,
        {
            payment: {
                findUnique: jest.fn().mockResolvedValue(payment),
                count: jest.fn().mockResolvedValue(newer),
            },
            user: { findUnique: jest.fn().mockResolvedValue(user) },
        } as never,
        { get: () => ({ getUsername: () => 'demo_bot' }) } as never,
        logger as never,
    );
    return { service, send, logger };
}

type Sent = { to: string; subject: string; text: string; from: string };
const sent = (send: jest.Mock) => (send.mock.calls as [Sent][])[0][0];

describe('UserMailService', () => {
    it('confirms a payment to the address typed at the checkout', async () => {
        const { service, send } = setup(PAYMENT);
        await service.paid('o1', new Date('2027-01-26T09:00:00Z'));
        const email = sent(send);
        expect(email.to).toBe('buyer@example.com');
        expect(email.from).toBe('Endora <info@x.io>');
        expect(email.text).toContain('5\u00A0990 ₽');
        expect(email.text).toContain('26.01.2027');
        expect(email.text).toContain('https://t.me/demo_bot');
    });

    it('stays silent without an address', async () => {
        const { service, send } = setup({
            ...PAYMENT,
            receiptEmail: null,
            user: { email: null },
        });
        await service.paid('o1', new Date());
        expect(send).not.toHaveBeenCalled();
    });

    it('tells about an abandoned payment once, and only a fresh one', async () => {
        const fresh = setup(PAYMENT);
        await fresh.service.notCompleted('o1');
        expect(sent(fresh.send).subject).toContain('не завершена');

        for (const { service, send } of [
            setup({ ...PAYMENT, hiddenAt: new Date() }),
            setup({ ...PAYMENT, createdAt: new Date('2026-08-03') }),
            setup(PAYMENT, null, 1),
        ]) {
            await service.notCompleted('o1');
            expect(send).not.toHaveBeenCalled();
        }
    });

    it('reminds about the end, unless the next period is paid', async () => {
        const plain = setup(null, USER);
        await plain.service.ending('1', 3);
        expect(sent(plain.send).to).toBe('buyer@example.com');
        expect(sent(plain.send).text).toContain('2\u00A0180 токенов');

        for (const change of [
            { nextSubscription: { id: 'n' } },
            { language: 'EN' },
        ]) {
            const { service, send } = setup(null, { ...USER, ...change });
            await service.ending('1', 3);
            expect(send).not.toHaveBeenCalled();
        }
    });

    it('never fails the payment when the mail does', async () => {
        const { service, send, logger } = setup(PAYMENT);
        send.mockRejectedValue(new Error('Resend 500'));
        await expect(service.paid('o1', new Date())).resolves.toBeUndefined();
        expect(logger.error).toHaveBeenCalled();
    });
});
