import { WebsiteSupportController } from './website-support.controller';

const AUTH = 'Bearer site-secret';
const BODY = { email: 'a@example.com', username: 'demo', message: 'Помогите' };

function setup() {
    const mail = { send: jest.fn().mockResolvedValue(undefined) };
    const bot = { sendMessage: jest.fn().mockResolvedValue({}) };
    const support = { receive: jest.fn().mockResolvedValue('t1') };
    const controller = new WebsiteSupportController(
        { get: () => 'site-secret' } as never,
        mail as never,
        bot as never,
        support as never,
        { error: jest.fn() } as never,
    );
    return { mail, bot, support, controller };
}

describe('WebsiteSupportController', () => {
    it('saves the request and sends it to the mailbox and the support chat', async () => {
        const { mail, bot, support, controller } = setup();
        await controller.create(AUTH, '1.1.1.1', BODY);
        expect(mail.send).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'info@endora-ai.com',
                replyTo: 'a@example.com',
                subject: 'Заявка с сайта: Помогите',
            }),
        );
        const [, text] = bot.sendMessage.mock.calls[0] as [string, string];
        expect(text).toContain('Telegram: @demo');
        expect(text).toContain('crm.endora-ai.com/support?id=t1');
        expect(support.receive).toHaveBeenCalledWith(
            expect.objectContaining({ source: 'SITE', text: 'Помогите' }),
        );
    });

    it('fails only when nobody got the request', async () => {
        const { mail, bot, support, controller } = setup();
        support.receive.mockRejectedValue(new Error('down'));
        mail.send.mockRejectedValue(new Error('down'));
        await expect(controller.create(AUTH, '1', BODY)).resolves.toEqual({
            ok: true,
        });
        bot.sendMessage.mockRejectedValue(new Error('down'));
        await expect(controller.create(AUTH, '1', BODY)).rejects.toMatchObject({
            status: 503,
        });
    });

    it('refuses strangers and floods', async () => {
        const { controller } = setup();
        await expect(
            controller.create('Bearer x', '1', BODY),
        ).rejects.toMatchObject({ status: 403 });
        for (let i = 0; i < 5; i++) await controller.create(AUTH, '1', BODY);
        await expect(controller.create(AUTH, '1', BODY)).rejects.toMatchObject({
            status: 429,
        });
        await expect(controller.create(AUTH, '2', BODY)).resolves.toBeDefined();
    });
});
