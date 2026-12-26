/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await */
import { AdminMailerService } from './admin-mailer.service';

const logger: any = { warn: jest.fn(), error: jest.fn() };
const config = (vars: Record<string, string>): any => ({
    get: (key: string) => vars[key],
});

describe('AdminMailerService', () => {
    afterEach(() => jest.restoreAllMocks());

    it('sends through Resend from info@endora-ai.com by default', async () => {
        const fetchMock = jest
            .spyOn(global, 'fetch')
            .mockResolvedValue(new Response('{"id":"x"}', { status: 200 }));
        const mailer = new AdminMailerService(
            config({ RESEND_API_KEY: 're_test' }),
            logger,
        );
        expect(mailer.isConfigured()).toBe(true);
        await mailer.sendLoginCode('owner@example.com', '123456');
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://api.resend.com/emails');
        expect((init.headers as Record<string, string>).Authorization).toBe(
            'Bearer re_test',
        );
        const body = JSON.parse(String(init.body));
        expect(body.from).toBe('Endora CRM <info@endora-ai.com>');
        expect(body.to).toBe('owner@example.com');
        expect(body.subject).toContain('123 456');
    });

    it('surfaces Resend errors', async () => {
        jest.spyOn(global, 'fetch').mockResolvedValue(
            new Response('domain not verified', { status: 403 }),
        );
        const mailer = new AdminMailerService(
            config({ RESEND_API_KEY: 're_test' }),
            logger,
        );
        await expect(mailer.sendLoginCode('a@b.c', '123456')).rejects.toThrow(
            'Resend 403',
        );
    });

    it('is not configured without any mail settings', () => {
        expect(new AdminMailerService(config({}), logger).isConfigured()).toBe(
            false,
        );
    });
});
