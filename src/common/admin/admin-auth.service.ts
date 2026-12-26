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
    randomUUID,
    timingSafeEqual,
} from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '@/common/services/prisma';
import type { AdminRole } from '@/generated/prisma/enums';
import { AdminMailerService } from './admin-mailer.service';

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
const CODES_WINDOW_MS = 15 * 60 * 1000;
const MAX_CODES_PER_EMAIL = 5;
const MAX_CODES_PER_IP = 20;

@Injectable()
export class AdminAuthService {
    private readonly secret: string;
    private readonly hits = new Map<string, number[]>();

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

    /**
     * Step 1: email. Emails a 6-digit code and returns a challenge id.
     * Unknown emails get a dummy id, so the answer never reveals who is an admin.
     */
    async startLogin(
        emailRaw: string,
        ip: string,
    ): Promise<{ challengeId: string }> {
        const email = emailRaw.trim().toLowerCase();
        // Every request counts: limits code spam and guessing across codes.
        this.hit(`ip|${ip}`, MAX_CODES_PER_IP, CODES_WINDOW_MS);
        this.hit(`email|${email}`, MAX_CODES_PER_EMAIL, CODES_WINDOW_MS);

        if (!this.mailer.isConfigured()) {
            throw new HttpException(
                {
                    error: 'Отправка кода не настроена: добавьте ADMIN_SMTP_* в переменные сервера',
                },
                HttpStatus.SERVICE_UNAVAILABLE,
            );
        }

        const admin = await this.prisma.admin.findUnique({ where: { email } });
        if (!admin || !admin.isActive) {
            this.logger.warn({ email, ip }, 'Admin login for unknown email');
            return { challengeId: randomUUID() };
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
            const reason =
                (error as { code?: string; responseCode?: number })?.code ??
                (error instanceof Error ? error.name : 'UNKNOWN');
            throw new HttpException(
                {
                    error: `Не удалось отправить письмо с кодом (${reason}). Попробуйте позже.`,
                },
                HttpStatus.SERVICE_UNAVAILABLE,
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

    private hit(key: string, limit: number, windowMs: number) {
        const now = Date.now();
        const recent = (this.hits.get(key) ?? []).filter(
            (at) => now - at < windowMs,
        );
        if (recent.length >= limit) {
            this.hits.set(key, recent);
            throw new HttpException(
                { error: 'Слишком много запросов кода. Подождите 15 минут.' },
                HttpStatus.TOO_MANY_REQUESTS,
            );
        }
        recent.push(now);
        this.hits.set(key, recent);
        if (this.hits.size > 10_000) {
            for (const [k, list] of this.hits) {
                if (!list.some((at) => now - at < windowMs))
                    this.hits.delete(k);
            }
        }
    }
}
