import {
    HttpException,
    HttpStatus,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
    createHash,
    createHmac,
    randomInt,
    timingSafeEqual,
} from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '@/common/services/prisma';
import type { AdminRole } from '@/generated/prisma/enums';
import { AdminMailerService } from './admin-mailer.service';
import { verifyAdminPassword } from './admin-password';

export type AdminSession = {
    id: string;
    email: string;
    name: string | null;
    role: AdminRole;
};

type AdminJwtPayload = { sub: string; kind: 'admin'; role: AdminRole };

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const SESSION_TTL = '12h';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;

/** A real hash of a random password: keeps timing equal for unknown emails. */
const DUMMY_HASH = `scrypt$16384$8$1$${'A'.repeat(22)}$${'A'.repeat(43)}`;

@Injectable()
export class AdminAuthService {
    private readonly secret: string;
    private readonly failures = new Map<string, number[]>();

    constructor(
        configService: ConfigService,
        private readonly prisma: PrismaService,
        private readonly mailer: AdminMailerService,
        @InjectPinoLogger(AdminAuthService.name)
        private readonly logger: PinoLogger,
    ) {
        const base =
            configService.get<string>('ADMIN_JWT_SECRET') ||
            configService.get<string>('JWT_SECRET') ||
            configService.get<string>('TELEGRAM_BOT_TOKEN');
        if (!base) {
            throw new Error('ADMIN_JWT_SECRET / JWT_SECRET is not set');
        }
        // Separate key from mini-app sessions: a user token can never pass as admin.
        this.secret = createHmac('sha256', base)
            .update('endora-admin-session-v1')
            .digest('hex');
    }

    /** Step 1: email + password. Emails a 6-digit code and returns a challenge id. */
    async startLogin(
        emailRaw: string,
        password: string,
        ip: string,
    ): Promise<{ challengeId: string }> {
        const email = emailRaw.trim().toLowerCase();
        const key = `${ip}|${email}`;
        this.assertNotLocked(key);

        const admin = await this.prisma.admin.findUnique({ where: { email } });
        const ok = await verifyAdminPassword(
            password,
            admin?.password ?? DUMMY_HASH,
        );
        if (!admin || !admin.isActive || !ok) {
            this.recordFailure(key);
            this.logger.warn({ email, ip }, 'Admin login failed');
            throw new UnauthorizedException({
                error: 'Неверный email или пароль',
            });
        }

        if (!this.mailer.isConfigured()) {
            throw new HttpException(
                {
                    error: 'Отправка кода не настроена: добавьте ADMIN_SMTP_* в переменные сервера',
                },
                HttpStatus.SERVICE_UNAVAILABLE,
            );
        }

        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        const challenge = await this.prisma.adminLoginChallenge.create({
            data: {
                adminId: admin.id,
                codeHash: this.hashCode(code),
                expiresAt: new Date(Date.now() + CODE_TTL_MS),
            },
            select: { id: true },
        });

        try {
            await this.mailer.sendLoginCode(email, code);
        } catch (error) {
            this.logger.error(
                { err: error instanceof Error ? error.message : String(error) },
                'Admin login code email failed',
            );
            throw new HttpException(
                {
                    error: 'Не удалось отправить письмо с кодом. Попробуйте позже.',
                },
                HttpStatus.BAD_GATEWAY,
            );
        }

        return { challengeId: challenge.id };
    }

    /** Step 2: code from the email. Returns a 12-hour session token. */
    async verifyCode(
        challengeId: string,
        code: string,
    ): Promise<{ accessToken: string; admin: AdminSession }> {
        const challenge = await this.prisma.adminLoginChallenge.findUnique({
            where: { id: challengeId },
            include: { admin: true },
        });
        const invalid = () =>
            new UnauthorizedException({
                error: 'Код неверный или устарел. Войдите заново.',
            });

        if (
            !challenge ||
            challenge.usedAt ||
            challenge.expiresAt < new Date() ||
            challenge.attempts >= MAX_CODE_ATTEMPTS ||
            !challenge.admin.isActive
        ) {
            throw invalid();
        }

        const matches = this.safeEqual(this.hashCode(code), challenge.codeHash);
        if (!matches) {
            await this.prisma.adminLoginChallenge.update({
                where: { id: challenge.id },
                data: { attempts: { increment: 1 } },
            });
            throw invalid();
        }

        // Single use even under parallel submits.
        const used = await this.prisma.adminLoginChallenge.updateMany({
            where: { id: challenge.id, usedAt: null },
            data: { usedAt: new Date() },
        });
        if (used.count === 0) throw invalid();

        await this.prisma.admin.update({
            where: { id: challenge.adminId },
            data: { lastLoginAt: new Date() },
        });

        const admin = challenge.admin;
        const payload: AdminJwtPayload = {
            sub: admin.id,
            kind: 'admin',
            role: admin.role,
        };
        return {
            accessToken: jwt.sign(payload, this.secret, {
                expiresIn: SESSION_TTL,
            }),
            admin: {
                id: admin.id,
                email: admin.email ?? '',
                name: admin.name,
                role: admin.role,
            },
        };
    }

    /** Resolves a session token to an active admin (role read fresh from DB). */
    async authenticate(token: string): Promise<AdminSession> {
        let decoded: unknown;
        try {
            decoded = jwt.verify(token, this.secret);
        } catch {
            throw new UnauthorizedException({ error: 'Сессия истекла' });
        }
        const payload = decoded as Partial<AdminJwtPayload>;
        if (payload.kind !== 'admin' || typeof payload.sub !== 'string') {
            throw new UnauthorizedException({
                error: 'Сессия недействительна',
            });
        }
        const admin = await this.prisma.admin.findUnique({
            where: { id: payload.sub },
        });
        if (!admin || !admin.isActive) {
            throw new UnauthorizedException({ error: 'Доступ отключён' });
        }
        return {
            id: admin.id,
            email: admin.email ?? '',
            name: admin.name,
            role: admin.role,
        };
    }

    private hashCode(code: string): string {
        return createHmac('sha256', this.secret).update(code).digest('hex');
    }

    private safeEqual(a: string, b: string): boolean {
        const left = createHash('sha256').update(a).digest();
        const right = createHash('sha256').update(b).digest();
        return timingSafeEqual(left, right);
    }

    private assertNotLocked(key: string) {
        const now = Date.now();
        const recent = (this.failures.get(key) ?? []).filter(
            (at) => now - at < LOGIN_WINDOW_MS,
        );
        this.failures.set(key, recent);
        if (recent.length >= MAX_LOGIN_FAILURES) {
            throw new HttpException(
                { error: 'Слишком много попыток. Подождите 15 минут.' },
                HttpStatus.TOO_MANY_REQUESTS,
            );
        }
    }

    private recordFailure(key: string) {
        const list = this.failures.get(key) ?? [];
        list.push(Date.now());
        this.failures.set(key, list);
    }
}
