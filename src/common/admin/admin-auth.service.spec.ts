/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { HttpException, UnauthorizedException } from '@nestjs/common';
import { AdminAuthService } from './admin-auth.service';
import { hashAdminPassword } from './admin-password';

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
    it('logs in with password + emailed code and returns a working session', async () => {
        const ctx = setup();
        ctx.admin.password = await hashAdminPassword('correct-horse-1');
        const { challengeId } = await ctx.service.startLogin(
            'Owner@Example.com ',
            'correct-horse-1',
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

    it('rejects a wrong password and locks after 5 failures', async () => {
        const ctx = setup();
        ctx.admin.password = await hashAdminPassword('correct-horse-1');
        for (let i = 0; i < 5; i++) {
            await expect(
                ctx.service.startLogin(
                    ctx.admin.email,
                    'wrong-pass',
                    '2.2.2.2',
                ),
            ).rejects.toBeInstanceOf(UnauthorizedException);
        }
        await expect(
            ctx.service.startLogin(
                ctx.admin.email,
                'correct-horse-1',
                '2.2.2.2',
            ),
        ).rejects.toMatchObject({ status: 429 });
    });

    it('burns the challenge after 5 wrong codes', async () => {
        const ctx = setup();
        ctx.admin.password = await hashAdminPassword('correct-horse-1');
        const { challengeId } = await ctx.service.startLogin(
            ctx.admin.email,
            'correct-horse-1',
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
        ctx.admin.password = await hashAdminPassword('correct-horse-1');
        await expect(
            ctx.service.startLogin(
                ctx.admin.email,
                'correct-horse-1',
                '4.4.4.4',
            ),
        ).rejects.toBeInstanceOf(HttpException);
    });

    it('rejects tokens that are not admin sessions', async () => {
        const ctx = setup();
        await expect(
            ctx.service.authenticate('garbage'),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });
});
