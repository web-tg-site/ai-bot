/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { HttpException, UnauthorizedException } from '@nestjs/common';
import { AdminAuthService } from './admin-auth.service';

function setup(opts: { mailerOk?: boolean } = {}) {
    const challenges = new Map<string, any>();
    const admin = {
        id: 'a1',
        email: 'owner@example.com',
        name: 'Owner',
        role: 'OWNER',
        isActive: true,
        password: '',
    };
    const prisma: any = {
        admin: {
            findUnique: jest.fn(async ({ where }: any) =>
                where.email === admin.email || where.id === admin.id
                    ? admin
                    : null,
            ),
            update: jest.fn(async () => admin),
        },
        adminLoginChallenge: {
            create: jest.fn(async ({ data }: any) => {
                const id = `c${challenges.size + 1}`.padEnd(36, '0');
                challenges.set(id, { id, attempts: 0, usedAt: null, ...data });
                return { id };
            }),
            findUnique: jest.fn(async ({ where }: any) => {
                const c = challenges.get(where.id);
                return c ? { ...c, admin } : null;
            }),
            update: jest.fn(async ({ where }: any) => {
                challenges.get(where.id).attempts += 1;
            }),
            updateMany: jest.fn(async ({ where }: any) => {
                const c = challenges.get(where.id);
                if (!c || c.usedAt) return { count: 0 };
                c.usedAt = new Date();
                return { count: 1 };
            }),
        },
    };
    let sentCode = '';
    const mailer: any = {
        isConfigured: () => opts.mailerOk !== false,
        sendLoginCode: jest.fn(async (_to: string, code: string) => {
            sentCode = code;
        }),
    };
    const config: any = {
        get: (key: string) =>
            key === 'JWT_SECRET' ? 'test-secret' : undefined,
    };
    const logger: any = { warn: jest.fn(), error: jest.fn() };
    const service = new AdminAuthService(config, prisma, mailer, logger);
    return { service, admin, challenges, code: () => sentCode };
}

describe('AdminAuthService', () => {
    it('logs in with an emailed code and returns a working session', async () => {
        const ctx = setup();
        const { challengeId } = await ctx.service.startLogin(
            'Owner@Example.com ',
            '1.1.1.1',
        );
        expect(ctx.code()).toMatch(/^\d{6}$/);
        const { accessToken, admin } = await ctx.service.verifyCode(
            challengeId,
            ctx.code(),
        );
        expect(admin.role).toBe('OWNER');
        await expect(
            ctx.service.authenticate(accessToken),
        ).resolves.toMatchObject({ id: 'a1' });
        // single use
        await expect(
            ctx.service.verifyCode(challengeId, ctx.code()),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('signs out only after three weeks without a visit', async () => {
        const DAY = 24 * 60 * 60 * 1000;
        const ctx = setup();
        const { challengeId } = await ctx.service.startLogin(
            ctx.admin.email,
            '5.5.5.5',
        );
        const { accessToken: first, admin } = await ctx.service.verifyCode(
            challengeId,
            ctx.code(),
        );
        expect(ctx.service.renew(first, admin)).toBeNull();
        const start = Date.now();
        const clock = jest.spyOn(Date, 'now').mockReturnValue(start + 20 * DAY);
        try {
            const second = ctx.service.renew(first, admin) ?? '';
            clock.mockReturnValue(start + 40 * DAY);
            await expect(
                ctx.service.authenticate(second),
            ).resolves.toBeDefined();
            await expect(ctx.service.authenticate(first)).rejects.toMatchObject(
                {
                    status: 401,
                },
            );
            clock.mockReturnValue(start + 42 * DAY);
            await expect(
                ctx.service.authenticate(second),
            ).rejects.toMatchObject({
                status: 401,
            });
        } finally {
            clock.mockRestore();
        }
    });

    it('does not reveal unknown emails and sends nothing to them', async () => {
        const ctx = setup();
        const { challengeId } = await ctx.service.startLogin(
            'stranger@example.com',
            '2.2.2.2',
        );
        expect(challengeId).toHaveLength(36);
        expect(ctx.code()).toBe('');
        await expect(
            ctx.service.verifyCode(challengeId, '123456'),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('limits code requests per email', async () => {
        const ctx = setup();
        for (let i = 0; i < 5; i++) {
            await ctx.service.startLogin(ctx.admin.email, `9.9.9.${i}`);
        }
        await expect(
            ctx.service.startLogin(ctx.admin.email, '9.9.9.99'),
        ).rejects.toMatchObject({ status: 429 });
    });

    it('burns the challenge after 5 wrong codes', async () => {
        const ctx = setup();
        const { challengeId } = await ctx.service.startLogin(
            ctx.admin.email,
            '3.3.3.3',
        );
        const wrong = ctx.code() === '000000' ? '111111' : '000000';
        for (let i = 0; i < 5; i++) {
            await expect(
                ctx.service.verifyCode(challengeId, wrong),
            ).rejects.toBeInstanceOf(UnauthorizedException);
        }
        await expect(
            ctx.service.verifyCode(challengeId, ctx.code()),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refuses to start login when mail is not configured', async () => {
        const ctx = setup({ mailerOk: false });
        await expect(
            ctx.service.startLogin(ctx.admin.email, '4.4.4.4'),
        ).rejects.toBeInstanceOf(HttpException);
    });

    it('rejects tokens that are not admin sessions', async () => {
        const ctx = setup();
        await expect(
            ctx.service.authenticate('garbage'),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('changes the email only with a code sent to the new address', async () => {
        const ctx = setup();
        const session = { id: ctx.admin.id } as never;
        const { challengeId } = await ctx.service.startEmailChange(
            session,
            'new@example.com',
        );
        // The confirmation code can not be used to sign in.
        await expect(
            ctx.service.verifyCode(challengeId, ctx.code()),
        ).rejects.toMatchObject({ status: 401 });
        await expect(
            ctx.service.confirmEmailChange(session, challengeId, 'wrong!'),
        ).rejects.toMatchObject({ status: 400 });
        await expect(
            ctx.service.confirmEmailChange(
                { id: 'someone-else' } as never,
                challengeId,
                ctx.code(),
            ),
        ).rejects.toMatchObject({ status: 400 });
        await expect(
            ctx.service.confirmEmailChange(session, challengeId, ctx.code()),
        ).resolves.toEqual({ email: 'new@example.com' });
    });

    it('does not accept a login code as an email confirmation', async () => {
        const ctx = setup();
        const { challengeId } = await ctx.service.startLogin(
            'owner@example.com',
            '1.1.1.1',
        );
        await expect(
            ctx.service.confirmEmailChange(
                { id: ctx.admin.id } as never,
                challengeId,
                ctx.code(),
            ),
        ).rejects.toMatchObject({ status: 400 });
    });
});
