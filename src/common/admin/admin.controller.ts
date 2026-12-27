import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpException,
    HttpStatus,
    Param,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import {
    IsEmail,
    IsIn,
    IsInt,
    IsString,
    Length,
    Matches,
    Max,
    MaxLength,
    Min,
    MinLength,
} from 'class-validator';
import type { Request } from 'express';
import { PrismaService } from '@/common/services/prisma';
import { AI_TOOLS_REGISTRY } from '@/common/config/ai-tools.registry';
import { currentTariffs } from '@/common/tariffs/tariff-config';
import { UserModelService } from '@/common/models/user';
import { Prisma } from '@/generated/prisma/client';
import {
    AdminRole,
    JobStatus,
    PaymentProvider,
    PaymentStatus,
    SubscribePlan,
    SubscribeType,
} from '@/generated/prisma/enums';
import { AdminAuthService, type AdminSession } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';
import {
    AdminGuard,
    AdminPublic,
    AdminRoles,
    CurrentAdmin,
} from './admin.guard';
import {
    AdminStatsService,
    statsRange,
    toolLabel,
    VISIBLE_PAYMENTS,
} from './admin-stats.service';

class LoginDto {
    @IsEmail()
    @MaxLength(200)
    email!: string;
}

class VerifyDto {
    @IsString()
    @Length(36, 36)
    challengeId!: string;

    @Matches(/^\d{6}$/)
    code!: string;
}

class TokensDto {
    @IsInt()
    @Min(-1_000_000)
    @Max(1_000_000)
    delta!: number;

    @IsString()
    @MinLength(3)
    @MaxLength(500)
    comment!: string;
}

const PAID_TYPES = [
    SubscribeType.LITE,
    SubscribeType.PRO,
    SubscribeType.BUSINESS,
] as const;

class SubscriptionDto {
    @IsIn(PAID_TYPES)
    type!: (typeof PAID_TYPES)[number];

    @IsIn(Object.values(SubscribePlan))
    plan!: SubscribePlan;

    @IsString()
    @MinLength(3)
    @MaxLength(500)
    comment!: string;
}

function pageOf(page?: string, pageSize?: string) {
    const p = Math.max(
        1,
        Math.min(10_000, Number.parseInt(page ?? '1', 10) || 1),
    );
    const s = Math.max(
        5,
        Math.min(100, Number.parseInt(pageSize ?? '25', 10) || 25),
    );
    return { page: p, pageSize: s, skip: (p - 1) * s };
}

/** Real client IP: forwarded by the site server (the guard already checked its secret). */
function clientIp(request: Request): string {
    const forwarded = request.headers['x-endora-client-ip'];
    const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    return (value?.split(',')[0]?.trim() || request.ip || 'unknown').slice(
        0,
        64,
    );
}

@Controller('api/admin')
@UseGuards(AdminGuard)
export class AdminController {
    constructor(
        private readonly prisma: PrismaService,
        private readonly auth: AdminAuthService,
        private readonly audit: AdminAuditService,
        private readonly stats: AdminStatsService,
        private readonly users: UserModelService,
    ) {}

    // ── auth ──────────────────────────────────────────────────────────

    @AdminPublic()
    @Post('auth/login')
    @HttpCode(200)
    login(@Body() body: LoginDto, @Req() request: Request) {
        return this.auth.startLogin(body.email, clientIp(request));
    }

    @AdminPublic()
    @Post('auth/verify')
    @HttpCode(200)
    async verify(@Body() body: VerifyDto) {
        const result = await this.auth.verifyCode(body.challengeId, body.code);
        await this.audit.record({
            adminId: result.admin.id,
            action: 'auth.login',
        });
        return result;
    }

    @Get('me')
    async me(@CurrentAdmin() admin: AdminSession) {
        const row = await this.prisma.admin.findUnique({
            where: { id: admin.id },
            select: { avatar: true },
        });
        return {
            ...admin,
            avatar: row?.avatar ?? null,
            /** Period lengths in months: the CRM names tariff periods by them. */
            periods: currentTariffs().periods,
        };
    }

    // ── dashboard ─────────────────────────────────────────────────────

    @Get('dashboard')
    dashboard(@Query('from') from?: string, @Query('to') to?: string) {
        return this.stats.dashboard(statsRange(from, to));
    }

    // ── users ─────────────────────────────────────────────────────────

    @Get('users')
    async listUsers(
        @Query('q') q?: string,
        @Query('subscription') subscription?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        const { page: p, pageSize: s, skip } = pageOf(page, pageSize);
        const term = q?.trim().replace(/^@/, '');
        const where: Prisma.UserWhereInput = {
            ...(term
                ? {
                      OR: [
                          { telegramId: term },
                          {
                              telegramUsername: {
                                  contains: term,
                                  mode: 'insensitive',
                              },
                          },
                          { email: { contains: term, mode: 'insensitive' } },
                      ],
                  }
                : {}),
            ...(subscription === 'active'
                ? {
                      isSubscriptionActive: true,
                      subscriptionEndsAt: { gt: new Date() },
                  }
                : subscription === 'none'
                  ? { isSubscriptionActive: false }
                  : subscription &&
                      (Object.values(SubscribeType) as string[]).includes(
                          subscription,
                      )
                    ? { subscribeType: subscription as SubscribeType }
                    : {}),
        };
        const [items, total] = await Promise.all([
            this.prisma.user.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip,
                take: s,
                select: {
                    id: true,
                    telegramId: true,
                    telegramUsername: true,
                    email: true,
                    language: true,
                    subscribeType: true,
                    subscribePlan: true,
                    isSubscriptionActive: true,
                    subscriptionEndsAt: true,
                    tokenLeft: true,
                    lastActivityAt: true,
                    createdAt: true,
                },
            }),
            this.prisma.user.count({ where }),
        ]);
        return { items, total, page: p, pageSize: s };
    }

    @Get('users/:id')
    async getUser(@Param('id') id: string) {
        const user = await this.prisma.user.findUnique({
            where: { id },
            select: {
                id: true,
                telegramId: true,
                telegramUsername: true,
                email: true,
                language: true,
                hasCompletedOnboarding: true,
                autoModelFailover: true,
                subscribeType: true,
                subscribePlan: true,
                lastSubscriptionType: true,
                isSubscriptionActive: true,
                subscriptionStartsAt: true,
                subscriptionEndsAt: true,
                lastTokenIssueAt: true,
                useFreeSub: true,
                tokenLeft: true,
                lastActivityAt: true,
                createdAt: true,
            },
        });
        if (!user) {
            throw new HttpException(
                { error: 'Пользователь не найден' },
                HttpStatus.NOT_FOUND,
            );
        }
        const [payments, jobs, jobStats, auditLog, lockedTokens] =
            await Promise.all([
                this.prisma.payment.findMany({
                    where: { userId: id, ...VISIBLE_PAYMENTS },
                    orderBy: { createdAt: 'desc' },
                    take: 50,
                    select: {
                        id: true,
                        orderId: true,
                        provider: true,
                        status: true,
                        subscribeType: true,
                        subscribePlan: true,
                        amountRub: true,
                        amountUsd: true,
                        amountStars: true,
                        createdAt: true,
                        paidAt: true,
                    },
                }),
                this.prisma.aiGenerationJob.findMany({
                    where: { userId: id },
                    orderBy: { createdAt: 'desc' },
                    take: 30,
                    select: {
                        id: true,
                        toolId: true,
                        status: true,
                        tokenCost: true,
                        prompt: true,
                        errorMessage: true,
                        failoverFromToolId: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                }),
                this.prisma.aiGenerationJob.groupBy({
                    by: ['status'],
                    where: { userId: id },
                    _count: { _all: true },
                    _sum: { tokenCost: true },
                }),
                this.audit.list({ page: 1, pageSize: 20, targetId: id }),
                this.users.getLockedTokens(id),
            ]);
        return {
            user,
            lockedTokens,
            payments,
            jobs: jobs.map((job) => ({
                ...job,
                toolLabel: toolLabel(job.toolId),
                prompt: job.prompt ? job.prompt.slice(0, 300) : null,
            })),
            jobStats: jobStats.map((row) => ({
                status: row.status,
                count: row._count._all,
                tokens: row._sum.tokenCost ?? 0,
            })),
            audit: auditLog.items,
        };
    }

    @AdminRoles(AdminRole.OWNER, AdminRole.MANAGER)
    @Post('users/:id/tokens')
    @HttpCode(200)
    async adjustTokens(
        @CurrentAdmin() admin: AdminSession,
        @Param('id') id: string,
        @Body() body: TokensDto,
    ) {
        if (body.delta === 0) {
            throw new HttpException(
                { error: 'Укажите количество токенов' },
                HttpStatus.BAD_REQUEST,
            );
        }
        // One statement: never below zero, no read-modify-write race.
        const rows = await this.prisma.$queryRaw<
            Array<{ before: number; after: number }>
        >`
            UPDATE users u
            SET "tokenLeft" = GREATEST(0, u."tokenLeft" + ${body.delta}), "updatedAt" = NOW()
            FROM (SELECT id, "tokenLeft" AS before FROM users WHERE id = ${id} FOR UPDATE) prev
            WHERE u.id = prev.id
            RETURNING prev.before AS before, u."tokenLeft" AS after
        `;
        if (!rows.length) {
            throw new HttpException(
                { error: 'Пользователь не найден' },
                HttpStatus.NOT_FOUND,
            );
        }
        const { before, after } = rows[0];
        await this.audit.record({
            adminId: admin.id,
            action: 'user.tokens',
            targetType: 'user',
            targetId: id,
            payload: {
                delta: body.delta,
                before,
                after,
                comment: body.comment,
            },
        });
        return { tokenLeft: after };
    }

    @AdminRoles(AdminRole.OWNER, AdminRole.MANAGER)
    @Post('users/:id/subscription')
    @HttpCode(200)
    async grantSubscription(
        @CurrentAdmin() admin: AdminSession,
        @Param('id') id: string,
        @Body() body: SubscriptionDto,
    ) {
        const exists = await this.prisma.user.findUnique({
            where: { id },
            select: { id: true, subscribeType: true, subscriptionEndsAt: true },
        });
        if (!exists) {
            throw new HttpException(
                { error: 'Пользователь не найден' },
                HttpStatus.NOT_FOUND,
            );
        }
        const result = await this.users.activatePaidSubscription(
            id,
            body.type,
            body.plan,
        );
        await this.audit.record({
            adminId: admin.id,
            action: 'user.subscription',
            targetType: 'user',
            targetId: id,
            payload: {
                type: body.type,
                plan: body.plan,
                previousType: exists.subscribeType,
                previousEndsAt: exists.subscriptionEndsAt,
                endsAt: result.subscriptionEndsAt,
                comment: body.comment,
            },
        });
        return result;
    }

    // ── payments / generations / audit ───────────────────────────────

    @Get('payments')
    async listPayments(
        @Query('status') status?: string,
        @Query('provider') provider?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        const { page: p, pageSize: s, skip } = pageOf(page, pageSize);
        const where: Prisma.PaymentWhereInput = {
            ...VISIBLE_PAYMENTS,
            ...((Object.values(PaymentStatus) as string[]).includes(
                status ?? '',
            )
                ? { status: status as PaymentStatus }
                : {}),
            ...((Object.values(PaymentProvider) as string[]).includes(
                provider ?? '',
            )
                ? { provider: provider as PaymentProvider }
                : {}),
        };
        const [items, total] = await Promise.all([
            this.prisma.payment.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip,
                take: s,
                select: {
                    id: true,
                    orderId: true,
                    provider: true,
                    status: true,
                    subscribeType: true,
                    subscribePlan: true,
                    amountRub: true,
                    amountUsd: true,
                    amountStars: true,
                    promo: { select: { code: true } },
                    shkeeperNetwork: true,
                    createdAt: true,
                    paidAt: true,
                    user: {
                        select: {
                            id: true,
                            telegramId: true,
                            telegramUsername: true,
                        },
                    },
                },
            }),
            this.prisma.payment.count({ where }),
        ]);
        return { items, total, page: p, pageSize: s };
    }

    @Get('tools')
    tools() {
        return AI_TOOLS_REGISTRY.map((tool) => ({
            id: tool.id,
            label: tool.label,
        }));
    }

    @Get('generations')
    async listGenerations(
        @Query('status') status?: string,
        @Query('toolId') toolId?: string,
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        const { page: p, pageSize: s, skip } = pageOf(page, pageSize);
        const where: Prisma.AiGenerationJobWhereInput = {
            ...((Object.values(JobStatus) as string[]).includes(status ?? '')
                ? { status: status as JobStatus }
                : {}),
            ...(toolId && /^[a-z0-9_]{1,64}$/i.test(toolId) ? { toolId } : {}),
            errorResolvedAt: null,
        };
        const [items, total] = await Promise.all([
            this.prisma.aiGenerationJob.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip,
                take: s,
                select: {
                    id: true,
                    toolId: true,
                    status: true,
                    tokenCost: true,
                    prompt: true,
                    errorMessage: true,
                    rawError: true,
                    failoverFromToolId: true,
                    createdAt: true,
                    updatedAt: true,
                    user: {
                        select: {
                            id: true,
                            telegramId: true,
                            telegramUsername: true,
                        },
                    },
                },
            }),
            this.prisma.aiGenerationJob.count({ where }),
        ]);
        return {
            items: items.map((job) => ({
                ...job,
                toolLabel: toolLabel(job.toolId),
                prompt: job.prompt ? job.prompt.slice(0, 200) : null,
            })),
            total,
            page: p,
            pageSize: s,
        };
    }

    /** Hides reviewed failures from the list and the counters; rows stay. */
    @AdminRoles(AdminRole.OWNER, AdminRole.MANAGER)
    @Post('generations/resolve-errors')
    @HttpCode(200)
    async resolveErrors(@CurrentAdmin() admin: AdminSession) {
        // Raw SQL keeps "updatedAt", which is the generation's end time.
        const count = await this.prisma.$executeRaw`
            UPDATE ai_generation_jobs SET "errorResolvedAt" = NOW()
            WHERE status = 'FAILED' AND "errorResolvedAt" IS NULL
        `;
        await this.audit.record({
            adminId: admin.id,
            action: 'generations.resolve',
            payload: { count },
        });
        return { count };
    }

    @AdminRoles(AdminRole.OWNER)
    @Get('audit')
    auditLog(
        @Query('page') page?: string,
        @Query('pageSize') pageSize?: string,
    ) {
        const { page: p, pageSize: s } = pageOf(page, pageSize);
        return this.audit.list({ page: p, pageSize: s });
    }
}
