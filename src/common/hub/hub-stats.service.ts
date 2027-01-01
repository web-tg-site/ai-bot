import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/common/services/prisma';
import { Prisma } from '@/generated/prisma/client';
import type { StatsRange } from '@/common/admin/admin-stats.service';
import { CbrRatesService } from './cbr-rates.service';
import { SiteTrafficService } from './site-traffic.service';

const TZ = 'Europe/Moscow';
const TZ_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
const PAID_TYPES = ['START', 'LITE', 'PRO', 'BUSINESS'] as const;

const num = (value: unknown): number => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type HubDay = {
    day: string;
    /** Rubles in kopecks; null when some payment of the day can't be priced. */
    income: number | null;
    /** Endora keeps no expenses, so profit is unknown. */
    profit: null;
    newClients: number;
    signups: number;
    generations: number;
    payments: number;
    activeUsers: number;
    tokensSpent: number;
    /** Paid amounts as received, before conversion. */
    paidRub: number;
    paidUsdt: number;
    paidStars: number;
    /** endora-ai.com, people only; null before the counter started. */
    visitors: number | null;
    visits: number | null;
    pageViews: number | null;
};

type ActiveSub = {
    type: string;
    endsAt: Date;
    lastPaid: Date | null;
    lastGift: Date | null;
};

/** A subscription is paid when a payment came after the last free grant. */
export function isPaidSub(sub: Pick<ActiveSub, 'lastPaid' | 'lastGift'>) {
    if (!sub.lastPaid) return false;
    return !sub.lastGift || sub.lastPaid >= sub.lastGift;
}

/** Kopecks for one day, or null when a currency has no rate. */
export function dayIncome(
    paid: { rub: number; usdt: number; stars: number },
    usdRub: number | null,
    starsUsd: number | null,
): number | null {
    let rub = paid.rub;
    if (paid.usdt) {
        if (usdRub === null) return null;
        rub += paid.usdt * usdRub;
    }
    if (paid.stars) {
        if (usdRub === null || starsUsd === null) return null;
        rub += paid.stars * starsUsd * usdRub;
    }
    return Math.round(rub * 100);
}

/** Site numbers of a day: null before the first counted visit, else 0+. */
export function siteDay(
    day: string,
    startedOn: string | null,
    row?: { visitors: number; visits: number; pageViews: number },
) {
    if (!startedOn || day < startedOn) {
        return { visitors: null, visits: null, pageViews: null };
    }
    return {
        visitors: row?.visitors ?? 0,
        visits: row?.visits ?? 0,
        pageViews: row?.pageViews ?? 0,
    };
}

/**
 * Business summary for SWAY Hub (crm.sway.ceo): daily totals only, nothing
 * that identifies a user. Failed generations are left out on purpose: the
 * hub shows what users got, errors stay in the Endora CRM. Team accounts
 * listed in HUB_EXCLUDE_TELEGRAM_IDS are left out everywhere.
 */
@Injectable()
export class HubStatsService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly config: ConfigService,
        private readonly rates: CbrRatesService,
        private readonly traffic: SiteTrafficService,
    ) {}

    private async excludedUserIds(): Promise<string[]> {
        const telegramIds = (
            this.config.get<string>('HUB_EXCLUDE_TELEGRAM_IDS') ?? ''
        )
            .split(/[\s,]+/)
            .map((id) => id.trim().replace(/^@/, ''))
            .filter(Boolean);
        if (!telegramIds.length) return [];
        const users = await this.prisma.user.findMany({
            where: {
                OR: [
                    { telegramId: { in: telegramIds } },
                    {
                        telegramUsername: {
                            in: telegramIds,
                            mode: 'insensitive',
                        },
                    },
                ],
            },
            select: { id: true },
        });
        return users.map((u) => u.id);
    }

    private starsUsd(): number | null {
        const rate = Number(this.config.get<string>('HUB_STARS_USD_RATE'));
        return Number.isFinite(rate) && rate > 0 ? rate : null;
    }

    async stats(range: StatsRange) {
        const excluded = await this.excludedUserIds();
        const [subs, days] = await Promise.all([
            this.activeSubs(excluded),
            this.days(range, excluded),
        ]);
        const now = Date.now();
        const paid = subs.filter(isPaidSub);
        const byTariff = Object.fromEntries(
            PAID_TYPES.map((t) => [t, paid.filter((s) => s.type === t).length]),
        );
        return {
            version: 1,
            project: 'endora',
            generatedAt: new Date(now).toISOString(),
            timezone: TZ,
            currency: 'RUB_KOPECKS',
            range: { from: range.from, to: range.to },
            now: {
                activeSubs: paid.length,
                activeSubsByTariff: byTariff,
                activeSubsFree: subs.length - paid.length,
                expiring: paid.filter(
                    (s) => s.endsAt.getTime() <= now + 7 * DAY_MS,
                ).length,
            },
            days,
        };
    }

    /** START/LITE/PRO/BUSINESS running now, with the last payment and gift dates. */
    private activeSubs(excluded: string[]) {
        return this.prisma.$queryRaw<ActiveSub[]>`
            SELECT u."subscribeType"::text AS type,
                   u."subscriptionEndsAt" AS "endsAt",
                   (SELECT MAX(p."paidAt") FROM payments p
                     WHERE p."userId" = u.id AND p.status = 'PAID') AS "lastPaid",
                   GREATEST(
                     (SELECT MAX(a."createdAt") FROM admin_audit_logs a
                       WHERE a."targetType" = 'user' AND a."targetId" = u.id
                         AND a.action = 'user.subscription'),
                     (SELECT MAX(r."createdAt") FROM promo_redemptions r
                       JOIN promo_codes c ON c.id = r."promoId"
                       WHERE r."userId" = u.id AND c.kind = 'TARIFF')
                   ) AS "lastGift"
            FROM users u
            WHERE u."isSubscriptionActive" = true
              AND u."subscriptionEndsAt" > now()
              AND u."subscribeType"::text IN ('START', 'LITE', 'PRO', 'BUSINESS')
              AND NOT (u.id = ANY(${excluded}::text[]))
        `;
    }

    /** One row per Moscow day of the range, empty days included. */
    private async days(
        range: StatsRange,
        excluded: string[],
    ): Promise<HubDay[]> {
        const { start, end } = range;
        const day = (column: string) =>
            Prisma.raw(
                `to_char("${column}" AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}', 'YYYY-MM-DD')`,
            );
        const notTeam = Prisma.sql`NOT ("userId" = ANY(${excluded}::text[]))`;
        const [users, active, payments, firsts, jobs, site] = await Promise.all(
            [
                this.prisma.$queryRaw<Array<{ day: string; n: bigint }>>`
                SELECT ${day('createdAt')} AS day, COUNT(*) AS n FROM users
                WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
                  AND NOT (id = ANY(${excluded}::text[]))
                GROUP BY 1`,
                this.prisma.$queryRaw<Array<{ day: string; n: bigint }>>`
                SELECT ${day('createdAt')} AS day, COUNT(DISTINCT "userId") AS n
                FROM ai_generation_jobs
                WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND ${notTeam}
                GROUP BY 1`,
                this.prisma.$queryRaw<
                    Array<{
                        day: string;
                        n: bigint;
                        rub: unknown;
                        usd: unknown;
                        stars: unknown;
                    }>
                >`
                SELECT ${day('paidAt')} AS day, COUNT(*) AS n,
                       COALESCE(SUM(NULLIF("amountRub", '')::numeric) FILTER (WHERE provider = 'ANTILOPAY'), 0) AS rub,
                       COALESCE(SUM(NULLIF("amountUsd", '')::numeric) FILTER (WHERE provider IN ('SHKEEPER', 'CRYPTO_PAY')), 0) AS usd,
                       COALESCE(SUM("amountStars") FILTER (WHERE provider = 'TELEGRAM_STARS'), 0) AS stars
                FROM payments
                WHERE status = 'PAID' AND "paidAt" >= ${start} AND "paidAt" < ${end} AND ${notTeam}
                GROUP BY 1`,
                this.prisma.$queryRaw<Array<{ day: string; n: bigint }>>`
                SELECT ${day('paidAt')} AS day, COUNT(*) AS n FROM (
                    SELECT MIN("paidAt") AS "paidAt" FROM payments
                    WHERE status = 'PAID' AND ${notTeam} GROUP BY "userId"
                ) AS first
                WHERE "paidAt" >= ${start} AND "paidAt" < ${end}
                GROUP BY 1`,
                this.prisma.$queryRaw<
                    Array<{ day: string; n: bigint; tokens: unknown }>
                >`
                SELECT ${day('createdAt')} AS day, COUNT(*) AS n,
                       COALESCE(SUM("tokenCost"), 0) AS tokens
                FROM ai_generation_jobs
                WHERE status = 'COMPLETED' AND "createdAt" >= ${start} AND "createdAt" < ${end}
                  AND ${notTeam}
                GROUP BY 1`,
                this.traffic.daily(range.from, range.to),
            ],
        );
        const visits = new Map(site.rows.map((r) => [r.day, r]));

        const byDay = <T extends { day: string }>(rows: T[]) =>
            new Map(rows.map((r) => [r.day, r]));
        const u = byDay(users);
        const a = byDay(active);
        const p = byDay(payments);
        const f = byDay(firsts);
        const j = byDay(jobs);
        const today = dayKey(Date.now() + TZ_OFFSET_MS);
        const starsUsd = this.starsUsd();

        // Rates only for days that had USDT or Stars payments.
        const needRate = [...p.values()]
            .filter((r) => num(r.usd) || num(r.stars))
            .map((r) => r.day);
        const rates = new Map<string, number | null>();
        // A few at a time: the first 400-day request may need many rates.
        for (let i = 0; i < needRate.length; i += 5) {
            const batch = needRate.slice(i, i + 5);
            const got = await Promise.all(
                batch.map((d) => this.rates.usdRub(d, today)),
            );
            batch.forEach((d, k) => rates.set(d, got[k]));
        }

        const days: HubDay[] = [];
        const last = Date.parse(`${range.to}T00:00:00Z`);
        for (
            let ms = Date.parse(`${range.from}T00:00:00Z`);
            ms <= last;
            ms += DAY_MS
        ) {
            const key = dayKey(ms);
            const pay = p.get(key);
            const job = j.get(key);
            const paid = {
                rub: num(pay?.rub),
                usdt: num(pay?.usd),
                stars: num(pay?.stars),
            };
            days.push({
                day: key,
                income: dayIncome(paid, rates.get(key) ?? null, starsUsd),
                profit: null,
                newClients: Number(f.get(key)?.n ?? 0),
                signups: Number(u.get(key)?.n ?? 0),
                generations: Number(job?.n ?? 0),
                payments: Number(pay?.n ?? 0),
                activeUsers: Number(a.get(key)?.n ?? 0),
                tokensSpent: num(job?.tokens),
                paidRub: paid.rub,
                paidUsdt: paid.usdt,
                paidStars: paid.stars,
                ...siteDay(key, site.startedOn, visits.get(key)),
            });
        }
        return days;
    }
}
