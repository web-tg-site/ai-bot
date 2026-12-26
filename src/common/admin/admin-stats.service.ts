import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma';
import { Prisma } from '@/generated/prisma/client';
import { JobStatus, PaymentStatus } from '@/generated/prisma/enums';
import { AI_TOOLS_REGISTRY } from '@/common/config/ai-tools.registry';

const TOOL_LABELS = new Map<string, string>(
    AI_TOOLS_REGISTRY.map((tool) => [tool.id, tool.label]),
);
export const toolLabel = (id: string) => TOOL_LABELS.get(id) ?? id;

export type StatsPeriod = '7d' | '30d' | '90d' | 'all';

const PERIOD_DAYS: Record<Exclude<StatsPeriod, 'all'>, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
};

/** Day buckets follow Moscow time: the RU market is the main audience. */
const TZ = 'Europe/Moscow';

const num = (value: unknown): number => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};

@Injectable()
export class AdminStatsService {
    constructor(private readonly prisma: PrismaService) {}

    periodStart(period: StatsPeriod): Date | null {
        if (period === 'all') return null;
        return new Date(Date.now() - PERIOD_DAYS[period] * 86_400_000);
    }

    async dashboard(period: StatsPeriod) {
        const from = this.periodStart(period);
        const since = from ?? new Date(0);
        const seriesFrom = from ?? new Date(Date.now() - 90 * 86_400_000); // charts: max 90 days
        const in7Days = new Date(Date.now() + 7 * 86_400_000);
        const now = new Date();

        const [
            usersTotal,
            usersNew,
            usersActive,
            payingUsers,
            subsByType,
            expiringSoon,
            revenueByProvider,
            invoices,
            jobsByStatus,
            jobsByTool,
            avgDuration,
            failovers,
            newUsersSeries,
            revenueSeries,
            jobsSeries,
            languages,
        ] = await Promise.all([
            this.prisma.user.count(),
            this.prisma.user.count({ where: { createdAt: { gte: since } } }),
            this.prisma.user.count({
                where: { lastActivityAt: { gte: since } },
            }),
            this.prisma.payment
                .findMany({
                    where: { status: PaymentStatus.PAID },
                    distinct: ['userId'],
                    select: { userId: true },
                })
                .then((rows) => rows.length),
            this.prisma.user.groupBy({
                by: ['subscribeType'],
                where: {
                    isSubscriptionActive: true,
                    subscriptionEndsAt: { gt: now },
                },
                _count: { _all: true },
            }),
            this.prisma.user.count({
                where: {
                    isSubscriptionActive: true,
                    subscriptionEndsAt: { gt: now, lte: in7Days },
                },
            }),
            this.prisma.$queryRaw<
                Array<{
                    provider: string;
                    count: bigint;
                    rub: unknown;
                    usd: unknown;
                    stars: unknown;
                }>
            >`
                SELECT provider::text AS provider,
                       COUNT(*) AS count,
                       COALESCE(SUM(NULLIF("amountRub", '')::numeric), 0) AS rub,
                       COALESCE(SUM(NULLIF("amountUsd", '')::numeric), 0) AS usd,
                       COALESCE(SUM("amountStars"), 0) AS stars
                FROM payments
                WHERE status = 'PAID' AND "paidAt" >= ${since}
                GROUP BY provider
            `,
            this.prisma.payment.groupBy({
                by: ['status'],
                where: { createdAt: { gte: since } },
                _count: { _all: true },
            }),
            this.prisma.aiGenerationJob.groupBy({
                by: ['status'],
                where: { createdAt: { gte: since } },
                _count: { _all: true },
            }),
            this.prisma.aiGenerationJob.groupBy({
                by: ['toolId', 'status'],
                where: { createdAt: { gte: since } },
                _count: { _all: true },
                _sum: { tokenCost: true },
            }),
            this.prisma.$queryRaw<Array<{ tool: string; seconds: unknown }>>`
                SELECT "toolId" AS tool,
                       AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt"))) AS seconds
                FROM ai_generation_jobs
                WHERE status = 'COMPLETED' AND "createdAt" >= ${since}
                  AND "providerJobId" IS NOT NULL
                GROUP BY "toolId"
            `,
            this.prisma.aiGenerationJob.count({
                where: {
                    createdAt: { gte: since },
                    failoverFromToolId: { not: null },
                },
            }),
            this.series(
                Prisma.sql`SELECT "createdAt" AS at, 1 AS value FROM users WHERE "createdAt" >= ${seriesFrom}`,
            ),
            this.series(
                Prisma.sql`SELECT "paidAt" AS at, COALESCE(NULLIF("amountRub", '')::numeric, 0) AS value FROM payments WHERE status = 'PAID' AND "paidAt" >= ${seriesFrom}`,
            ),
            this.series(
                Prisma.sql`SELECT "createdAt" AS at, 1 AS value FROM ai_generation_jobs WHERE "createdAt" >= ${seriesFrom}`,
            ),
            this.prisma.user.groupBy({
                by: ['language'],
                _count: { _all: true },
            }),
        ]);

        const statusCount = (status: JobStatus) =>
            jobsByStatus.find((row) => row.status === status)?._count._all ?? 0;
        const jobsTotal = jobsByStatus.reduce((s, r) => s + r._count._all, 0);
        const jobsFailed = statusCount(JobStatus.FAILED);

        const toolMap = new Map<
            string,
            { toolId: string; total: number; failed: number; tokens: number }
        >();
        for (const row of jobsByTool) {
            const entry = toolMap.get(row.toolId) ?? {
                toolId: row.toolId,
                total: 0,
                failed: 0,
                tokens: 0,
            };
            entry.total += row._count._all;
            if (row.status === JobStatus.FAILED)
                entry.failed += row._count._all;
            if (row.status === JobStatus.COMPLETED)
                entry.tokens += row._sum.tokenCost ?? 0;
            toolMap.set(row.toolId, entry);
        }
        const durations = new Map(
            avgDuration.map((row) => [row.tool, Math.round(num(row.seconds))]),
        );
        const tools = [...toolMap.values()]
            .map((tool) => ({
                ...tool,
                label: toolLabel(tool.toolId),
                avgSeconds: durations.get(tool.toolId) ?? null,
            }))
            .sort((a, b) => b.total - a.total);

        const revenue = revenueByProvider.map((row) => ({
            provider: row.provider,
            count: Number(row.count),
            rub: num(row.rub),
            usd: num(row.usd),
            stars: num(row.stars),
        }));
        const paidCount = revenue.reduce((s, r) => s + r.count, 0);
        const invoiceTotal = invoices.reduce((s, r) => s + r._count._all, 0);
        const invoicePaid =
            invoices.find((r) => r.status === PaymentStatus.PAID)?._count
                ._all ?? 0;

        return {
            period,
            users: {
                total: usersTotal,
                new: usersNew,
                active: usersActive,
                paying: payingUsers,
                payingShare: usersTotal ? payingUsers / usersTotal : 0,
                languages: languages.map((row) => ({
                    language: row.language,
                    count: row._count._all,
                })),
            },
            subscriptions: {
                active: subsByType.map((row) => ({
                    type: row.subscribeType,
                    count: row._count._all,
                })),
                expiringIn7Days: expiringSoon,
            },
            revenue: {
                byProvider: revenue,
                totalRub: revenue.reduce((s, r) => s + r.rub, 0),
                totalUsd: revenue.reduce((s, r) => s + r.usd, 0),
                totalStars: revenue.reduce((s, r) => s + r.stars, 0),
                payments: paidCount,
                invoices: invoiceTotal,
                invoiceConversion: invoiceTotal
                    ? invoicePaid / invoiceTotal
                    : 0,
            },
            generations: {
                total: jobsTotal,
                completed: statusCount(JobStatus.COMPLETED),
                failed: jobsFailed,
                inProgress:
                    statusCount(JobStatus.PENDING) +
                    statusCount(JobStatus.PROCESSING),
                failedShare: jobsTotal ? jobsFailed / jobsTotal : 0,
                failovers,
                tokensSpent: tools.reduce((s, t) => s + t.tokens, 0),
                tools,
            },
            series: {
                newUsers: newUsersSeries,
                revenueRub: revenueSeries,
                generations: jobsSeries,
            },
        };
    }

    /** Daily sums of `value` over rows with timestamp `at`, Moscow days. */
    private async series(source: Prisma.Sql) {
        const rows = await this.prisma.$queryRaw<
            Array<{ day: Date; value: unknown }>
        >`
            SELECT date_trunc('day', at AT TIME ZONE 'UTC' AT TIME ZONE ${TZ}) AS day,
                   SUM(value) AS value
            FROM (${source}) AS src
            GROUP BY 1
            ORDER BY 1
        `;
        return rows.map((row) => ({
            day: row.day.toISOString().slice(0, 10),
            value: num(row.value),
        }));
    }
}
