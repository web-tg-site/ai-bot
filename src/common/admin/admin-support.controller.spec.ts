import { AdminSupportController } from './admin-support.controller';

const ADMIN = { id: 'admin' } as never;

function setup(ticket: object) {
    const prisma = {
        supportTicket: {
            findUnique: jest.fn().mockResolvedValue({
                messages: [{ text: 'Где токены?' }],
                ...ticket,
            }),
        },
        user: { findUnique: jest.fn().mockResolvedValue({ language: 'RU' }) },
    };
    const support = { answer: jest.fn().mockResolvedValue(undefined) };
    const mail = {
        address: 'info@endora-ai.com',
        send: jest.fn().mockResolvedValue(undefined),
    };
    const bot = { sendMessage: jest.fn().mockResolvedValue({}) };
    const controller = new AdminSupportController(
        prisma as never,
        support as never,
        mail as never,
        { record: jest.fn() } as never,
        { get: () => bot } as never,
        { error: jest.fn() } as never,
    );
    return { support, mail, bot, controller };
}

describe('AdminSupportController', () => {
    it('answers a bot user in Telegram', async () => {
        const { support, mail, bot, controller } = setup({ telegramId: '7' });
        await controller.answer(ADMIN, 't1', { text: 'Начислили' });
        const [chat, text] = bot.sendMessage.mock.calls[0] as [string, string];
        expect(chat).toBe('7');
        expect(text).toContain('Начислили');
        expect(mail.send).not.toHaveBeenCalled();
        expect(support.answer).toHaveBeenCalledWith('t1', 'admin', 'Начислили');
    });

    it('answers a site request by email and escapes the text', async () => {
        const { mail, controller } = setup({ email: 'a@example.com' });
        await controller.answer(ADMIN, 't1', { text: '<b>Начислили</b>' });
        const [letter] = mail.send.mock.calls[0] as [
            { to: string; html: string; text: string },
        ];
        expect(letter.to).toBe('a@example.com');
        expect(letter.html).toContain('&lt;b&gt;Начислили');
        expect(letter.html).toContain('Где токены?');
        expect(letter.text).toContain('Где токены?');
    });

    it('does not mark the request answered when delivery fails', async () => {
        const { support, bot, controller } = setup({ telegramId: '7' });
        bot.sendMessage.mockRejectedValue(new Error('403: Forbidden'));
        await expect(
            controller.answer(ADMIN, 't1', { text: 'Начислили' }),
        ).rejects.toMatchObject({
            response: {
                error: expect.stringContaining('заблокировал') as string,
            },
        });
        expect(support.answer).not.toHaveBeenCalled();
    });
});
