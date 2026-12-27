import { SupportService } from './support.service';

function setup(open: object | null) {
    const supportTicket = {
        findFirst: jest.fn().mockResolvedValue(open),
        create: jest.fn().mockResolvedValue({ id: 'new' }),
        update: jest.fn().mockResolvedValue({ id: 'open' }),
    };
    return {
        supportTicket,
        service: new SupportService({ supportTicket } as never),
    };
}

describe('SupportService', () => {
    it('continues the open conversation of a bot user', async () => {
        const { supportTicket, service } = setup({ id: 'open' });
        const id = await service.receive({
            source: 'BOT',
            telegramId: '7',
            text: 'Ещё вопрос',
        });
        expect(id).toBe('open');
        expect(supportTicket.create).not.toHaveBeenCalled();
        const [{ data }] = supportTicket.update.mock.calls[0] as [
            { data: object },
        ];
        expect(data).toMatchObject({
            status: 'WAITING',
            messages: { create: { text: 'Ещё вопрос' } },
        });
    });

    it('never joins requests from the site by a typed email', async () => {
        const { supportTicket, service } = setup({ id: 'open' });
        const id = await service.receive({
            source: 'SITE',
            email: 'a@example.com',
            username: '@demo',
            text: 'Вопрос',
        });
        expect(id).toBe('new');
        expect(supportTicket.findFirst).not.toHaveBeenCalled();
        const [{ data }] = supportTicket.create.mock.calls[0] as [
            { data: object },
        ];
        expect(data).toMatchObject({ username: 'demo' });
    });
});
