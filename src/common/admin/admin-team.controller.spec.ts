import { ValidationPipe } from '@nestjs/common';
import type { AdminSession } from './admin-auth.service';
import { AdminTeamController } from './admin-team.controller';

const OWNER = {
    id: 'owner',
    email: 'o@x.io',
    name: 'O',
    role: 'OWNER',
} as AdminSession;
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQ';

function setup(before: object | null = null) {
    const admin = {
        findUnique: jest.fn().mockResolvedValue(before),
        create: jest.fn(({ data }: { data: object }) =>
            Promise.resolve({ id: 'new', ...data }),
        ),
        update: jest.fn(({ data }: { data: object }) =>
            Promise.resolve({ ...before, ...data, email: 'm@x.io' }),
        ),
    };
    const audit = { record: jest.fn() };
    const mailer = { sendInvite: jest.fn().mockResolvedValue(undefined) };
    const controller = new AdminTeamController(
        { admin } as never,
        audit as never,
        {} as never,
        mailer as never,
        { error: jest.fn() } as never,
    );
    return { admin, audit, mailer, controller };
}

/** Runs the same validation as the real request. */
function parse(method: 'add' | 'update', value: object): Promise<never> {
    const types = Reflect.getMetadata(
        'design:paramtypes',
        AdminTeamController.prototype,
        method,
    ) as Array<new () => object>;
    return new ValidationPipe({ transform: true }).transform(value, {
        type: 'body',
        metatype: types[types.length - 1],
    }) as Promise<never>;
}

describe('AdminTeamController', () => {
    it('adds a person with a normalized email and keeps the photo out of the log', async () => {
        const { admin, audit, mailer, controller } = setup();
        const body = await parse('add', {
            email: ' New@Mail.RU ',
            name: ' Аня ',
            role: 'SUPPORT',
            avatar: PHOTO,
        });
        await controller.add(OWNER, body);
        expect(admin.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: {
                    email: 'new@mail.ru',
                    name: 'Аня',
                    role: 'SUPPORT',
                    avatar: PHOTO,
                },
            }),
        );
        expect(JSON.stringify(audit.record.mock.calls)).not.toContain('base64');
        expect(mailer.sendInvite).toHaveBeenCalledWith({
            email: 'new@mail.ru',
            name: 'Аня',
            role: 'Поддержка',
            invitedBy: 'O',
        });
    });

    it('answers 409 for an email that is already in the team', async () => {
        const { admin, controller } = setup();
        admin.create.mockRejectedValue({ code: 'P2002' });
        await expect(
            controller.add(OWNER, {
                email: 'a@b.io',
                name: 'A',
                role: 'SUPPORT',
            }),
        ).rejects.toMatchObject({ status: 409 });
    });

    it.each([
        ['bad email', { email: 'nope', name: 'A', role: 'SUPPORT' }],
        ['empty name', { email: 'a@b.io', name: '  ', role: 'SUPPORT' }],
        ['unknown role', { email: 'a@b.io', name: 'A', role: 'GOD' }],
        [
            'svg photo',
            {
                email: 'a@b.io',
                name: 'A',
                role: 'SUPPORT',
                avatar: 'data:image/svg+xml;base64,AAAA',
            },
        ],
        [
            'huge photo',
            {
                email: 'a@b.io',
                name: 'A',
                role: 'SUPPORT',
                avatar: PHOTO + 'A'.repeat(90_000),
            },
        ],
    ])('rejects %s', async (_, value) => {
        await expect(parse('add', value)).rejects.toMatchObject({
            status: 400,
        });
    });

    it.each([{ role: 'SUPPORT' as const }, { isActive: false }])(
        'does not let the owner lock themselves out: %j',
        async (body) => {
            const { admin, controller } = setup({ id: 'owner', role: 'OWNER' });
            await expect(
                controller.update(OWNER, 'owner', body),
            ).rejects.toMatchObject({ status: 400 });
            expect(admin.update).not.toHaveBeenCalled();
        },
    );

    it('closes access and can remove the photo', async () => {
        const { admin, controller } = setup({ id: 'm', role: 'MANAGER' });
        const body = await parse('update', { isActive: false, avatar: null });
        await controller.update(OWNER, 'm', body);
        expect(admin.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: {
                    isActive: false,
                    avatar: null,
                },
            }),
        );
    });
});
