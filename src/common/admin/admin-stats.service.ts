import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma';
import { Prisma } from '@/generated/prisma/client';
import { JobStatus, PaymentStatus } from '@/generated/prisma/enums';
import { AI_TOOLS_REGISTRY } from '@/common/config/ai-tools.registry';

const TOOL_LABELS = new Map<string, string>(
    AI_TOOLS_REGISTRY.map((tool) => [tool.id, tool.label]),
);
export const toolLabel = (id: string) => TOOL_LABELS.get(id) ?? id;

/** Day buckets follow Moscow time (UTC+3, no DST): the RU market is the main audience. */
const TZ = 'Europe/Moscow';
const TZ_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
const MAX_DAYS = 3 * 366;

/** Payments shown in the CRM: a cleared invoice returns if it gets paid. */
export const VISIBLE_PAYMENTS = {
    OR: [{ status: PaymentStatus.PAID }, { hiddenAt: null }],
} satisfies Prisma.PaymentWhereInput;

export type StatsRange = { from: string; to: string; start: Date; end: Date };

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const parseDay = (value?: string) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const ms = Date.parse(`${value}T00:00:00Z`);
    return Number.isNaN(ms) || dayKey(ms) !== value ? null : ms;
};

/** Both days are included. Anything unusable falls back to the last 30 days. */
export function statsRange(
    from?: string,
    to?: string,
    now = Date.now(),
): StatsRange {
    const today = parseDay(dayKey(now + TZ_OFFSET_MS))!;
    const last = Math.min(parseDay(to) ?? today, today);
    const asked = parseDay(from) ?? last - 29 * DAY_MS;
    const first = Math.max(
        asked > last ? last : asked,
        last - (MAX_DAYS - 1) * DAY_MS,
    );
    return {
        from: dayKey(first),
        to: dayKey(last),
        start: new Date(first - TZ_OFFSET_MS),
        end: new Date(last + DAY_MS - TZ_OFFSET_MS),
    };
}

const num = (value: unknown): number => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};

@Injectable()
export class AdminStatsService {
    constructor(private readonly prisma: PrismaService) {}

    async dashboard(range: StatsRange) {
        const { start, end } = range;
        const within = { gte: start, lt: end };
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
            this.prisma.user.count({ where: { createdAt: within } }),
            // Only the last visit is stored, so past periods also count
            // everyone who generated something back then.
            this.prisma.$queryRaw<Array<{ count: bigint }>>`
                SELECT COUNT(*) AS count FROM (
                    SELECT id FROM users
                    WHERE "lastActivityAt" >= ${start} AND "lastActivityAt" < ${end}
                    UNION
                    SELECT "userId" FROM ai_generation_jobs
                    WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
                ) AS active
            `.then((rows) => Number(rows[0]?.count ?? 0)),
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
                WHERE status = 'PAID' AND "paidAt" >= ${start} AND "paidAt" < ${end}
                GROUP BY provider
            `,
            this.prisma.payment.groupBy({
                by: ['status'],
                where: { createdAt: within, ...VISIBLE_PAYMENTS },
                _count: { _all: true },
            }),
            this.prisma.aiGenerationJob.groupBy({
                by: ['status'],
                where: { createdAt: within, errorResolvedAt: null },
                _count: { _all: true },
            }),
            this.prisma.aiGenerationJob.groupBy({
                by: ['toolId', 'status'],
                where: { createdAt: within, errorResolvedAt: null },
                _count: { _all: true },
                _sum: { tokenCost: true },
            }),
            this.prisma.$queryRaw<Array<{ tool: string; seconds: unknown }>>`
                SELECT "toolId" AS tool,
                       AVG(EXTRACT(EPOCH FROM ("updatedAt" - "createdAt"))) AS seconds
                FROM ai_generation_jobs
                WHERE status = 'COMPLETED' AND "createdAt" >= ${start} AND "createdAt" < ${end}
                  AND "providerJobId" IS NOT NULL
                GROUP BY "toolId"
            `,
            this.prisma.aiGenerationJob.count({
                where: {
                    createdAt: within,
                    failoverFromToolId: { not: null },
                },
            }),
            this.series(
                Prisma.sql`SELECT "createdAt" AS at, 1 AS value FROM users WHERE "createdAt" >= ${start} AND "createdAt" < ${end}`,
            ),
            this.series(
                Prisma.sql`SELECT "paidAt" AS at, COALESCE(NULLIF("amountRub", '')::numeric, 0) AS value FROM payments WHERE status = 'PAID' AND "paidAt" >= ${start} AND "paidAt" < ${end}`,
            ),
            this.series(
                Prisma.sql`SELECT "createdAt" AS at, 1 AS value FROM ai_generation_jobs WHERE "createdAt" >= ${start} AND "createdAt" < ${end}`,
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
            range: { from: range.from, to: range.to },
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
