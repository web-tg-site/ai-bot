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
/** Counted from the last visit: see `renew`. */
const SESSION_TTL = '21d';
const RENEW_AFTER_MS = 60 * 60 * 1000;
const CODES_WINDOW_MS = 15 * 60 * 1000;
const MAX_CODES_PER_EMAIL = 5;
const MAX_CODES_PER_IP = 20;

const emailTaken = () =>
    new HttpException(
        { error: 'Сотрудник с такой почтой уже есть в списке' },
        HttpStatus.CONFLICT,
    );

/** Turns a unique-email violation into an answer for the person. */
export function rethrowEmailTaken(error: unknown): never {
    if ((error as { code?: string })?.code === 'P2002') throw emailTaken();
    throw error;
}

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

        this.requireMailer();

        const admin = await this.prisma.admin.findUnique({ where: { email } });
        if (!admin || !admin.isActive) {
            this.logger.warn({ email, ip }, 'Admin login for unknown email');
            return { challengeId: randomUUID() };
        }

        return this.sendCode(admin.id, email);
    }

    /** Step 2: code from the email. Returns a session token. */
    async verifyCode(
        challengeId: string,
        code: string,
    ): Promise<{ accessToken: string; admin: AdminSession }> {
        const challenge = await this.useCode(
            challengeId,
            code,
            (row) => !row.newEmail,
            () =>
                new UnauthorizedException({
                    error: 'Код неверный или устарел. Войдите заново.',
                }),
        );

        await this.prisma.admin.update({
            where: { id: challenge.adminId },
            data: { lastLoginAt: new Date() },
        });

        const admin = challenge.admin;
        return {
            accessToken: this.issueToken(admin),
            admin: {
                id: admin.id,
                email: admin.email ?? '',
                name: admin.name,
                role: admin.role,
            },
        };
    }

    /**
     * The owner's own email changes only after a code sent to the new address:
     * a typo would otherwise lock the owner out of the CRM.
     */
    async startEmailChange(
        admin: AdminSession,
        email: string,
    ): Promise<{ challengeId: string }> {
        this.hit(`change|${admin.id}`, MAX_CODES_PER_EMAIL, CODES_WINDOW_MS);
        this.requireMailer();
        const taken = await this.prisma.admin.findUnique({ where: { email } });
        if (taken) throw emailTaken();
        return this.sendCode(admin.id, email, email);
    }

    async confirmEmailChange(
        admin: AdminSession,
        challengeId: string,
        code: string,
    ): Promise<{ email: string }> {
        const { newEmail } = await this.useCode(
            challengeId,
            code,
            (row) => row.adminId === admin.id && !!row.newEmail,
            // Not a 401: that would end the session.
            () =>
                new HttpException(
                    { error: 'Код неверный или устарел' },
                    HttpStatus.BAD_REQUEST,
                ),
        );
        const email = newEmail!;
        await this.prisma.admin
            .update({ where: { id: admin.id }, data: { email } })
            .catch(rethrowEmailTaken);
        return { email };
    }

    /** Resolves a session token to an active admin (role read fresh from DB). */
    /** A new token for someone at work, so that only a long absence signs out. */
    renew(token: string, admin: AdminSession): string | null {
        const { iat = 0 } = jwt.decode(token) as jwt.JwtPayload;
        return Date.now() - iat * 1000 > RENEW_AFTER_MS
            ? this.issueToken(admin)
            : null;
    }

    private issueToken({ id, role }: Pick<AdminSession, 'id' | 'role'>) {
        const payload: AdminJwtPayload = { sub: id, kind: 'admin', role };
        return jwt.sign(payload, this.secret, { expiresIn: SESSION_TTL });
    }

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

    private requireMailer() {
        if (!this.mailer.isConfigured()) {
            throw new HttpException(
                {
                    error: 'Отправка кода не настроена: добавьте ADMIN_SMTP_* в переменные сервера',
                },
                HttpStatus.SERVICE_UNAVAILABLE,
            );
        }
    }

    private async sendCode(
        adminId: string,
        email: string,
        newEmail?: string,
    ): Promise<{ challengeId: string }> {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        const challenge = await this.prisma.adminLoginChallenge.create({
            data: {
                adminId,
                newEmail,
                codeHash: this.hashCode(code),
                expiresAt: new Date(Date.now() + CODE_TTL_MS),
            },
            select: { id: true },
        });

        try {
            await this.mailer.sendLoginCode(
                email,
                code,
                newEmail ? 'email' : 'login',
            );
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

    /** Checks a code and burns it: single use, limited attempts. */
    private async useCode(
        challengeId: string,
        code: string,
        allowed: (row: { adminId: string; newEmail: string | null }) => boolean,
        invalid: () => HttpException,
    ) {
        const challenge = await this.prisma.adminLoginChallenge.findUnique({
            where: { id: challengeId },
            include: { admin: true },
        });
        if (
            !challenge ||
            challenge.usedAt ||
            challenge.expiresAt < new Date() ||
            challenge.attempts >= MAX_CODE_ATTEMPTS ||
            !challenge.admin.isActive ||
            !allowed(challenge)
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
        return challenge;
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
