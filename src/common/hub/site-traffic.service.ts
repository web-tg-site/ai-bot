import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '@/common/services/prisma';

const TZ_OFFSET_MS = 3 * 3_600_000;
/** A new visit starts after 30 minutes without page views (as in Metrika). */
const VISIT_GAP_MS = 30 * 60_000;
/** Page views above this from one visitor a day are not counted. */
const MAX_VIEWS_PER_VISITOR = 300;

export const moscowDay = (ms = Date.now()) =>
    new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 10);

const BOT_UA =
    /bot|crawl|spider|slurp|scrape|fetch|preview|monitor|headless|phantom|selenium|puppeteer|playwright|lighthouse|pagespeed|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|httpclient|facebookexternalhit|vkshare|whatsapp|telegram/i;

/** Browsers only: crawlers, link previews and scripts are left out. */
export function isHuman(userAgent: string | undefined): boolean {
    const ua = (userAgent ?? '').trim();
    return ua.length >= 20 && /mozilla|opera/i.test(ua) && !BOT_UA.test(ua);
}

/**
 * Cookie-free traffic counter for endora-ai.com. A visitor is recognised
 * within one Moscow day by sha256(salt of the day + IP + browser); the salt
 * is random and deleted the next day, the IP is never stored.
 */
@Injectable()
export class SiteTrafficService {
    private readonly logger = new Logger(SiteTrafficService.name);
    private salt: { day: string; value: string } | null = null;

    constructor(private readonly prisma: PrismaService) {}

    async hit(ip: string, userAgent: string, now = Date.now()) {
        if (!ip || !isHuman(userAgent)) return;
        const day = moscowDay(now);
        const salt = await this.saltOf(day);
        const hash = createHash('sha256')
            .update(`${salt}\n${ip}\n${userAgent}`)
            .digest('hex');
        const at = new Date(now);

        // One atomic statement, so parallel page loads can't count twice.
        const [row] = await this.prisma.$queryRaw<
            Array<{ inserted: boolean; newVisit: boolean }>
        >`
            INSERT INTO site_visitors (day, hash, "lastSeenAt", "pageViews", "newVisit")
            VALUES (${day}, ${hash}, ${at}, 1, true)
            ON CONFLICT (day, hash) DO UPDATE SET
                "newVisit" = EXCLUDED."lastSeenAt" - site_visitors."lastSeenAt" > ${`${VISIT_GAP_MS / 1000} seconds`}::interval,
                "lastSeenAt" = GREATEST(site_visitors."lastSeenAt", EXCLUDED."lastSeenAt"),
                "pageViews" = site_visitors."pageViews" + 1
            WHERE site_visitors."pageViews" < ${MAX_VIEWS_PER_VISITOR}
            RETURNING (xmax = 0) AS inserted, "newVisit"
        `;
        if (!row) return; // over the per-visitor limit
        const visitors = row.inserted ? 1 : 0;
        const visits = row.inserted || row.newVisit ? 1 : 0;
        await this.prisma.$executeRaw`
            INSERT INTO site_traffic_days (day, visitors, visits, "pageViews", "updatedAt")
            VALUES (${day}, ${visitors}, ${visits}, 1, now())
            ON CONFLICT (day) DO UPDATE SET
                visitors = site_traffic_days.visitors + ${visitors},
                visits = site_traffic_days.visits + ${visits},
                "pageViews" = site_traffic_days."pageViews" + 1,
                "updatedAt" = now()
        `;
    }

    private async saltOf(day: string): Promise<string> {
        if (this.salt?.day === day) return this.salt.value;
        // Several instances must share one salt: the first one wins.
        await this.prisma.siteSalt.createMany({
            data: [{ day, salt: randomBytes(32).toString('hex') }],
            skipDuplicates: true,
        });
        const row = await this.prisma.siteSalt.findUniqueOrThrow({
            where: { day },
        });
        this.salt = { day, value: row.salt };
        return row.salt;
    }

    /** Totals by day; days before the counter started are null. */
    async daily(from: string, to: string) {
        const [first, rows] = await Promise.all([
            this.prisma.siteTrafficDay.findFirst({
                orderBy: { day: 'asc' },
                select: { day: true },
            }),
            this.prisma.siteTrafficDay.findMany({
                where: { day: { gte: from, lte: to } },
            }),
        ]);
        return { startedOn: first?.day ?? null, rows };
    }

    /** Old salts and visitor keys go: from then on nobody can be matched. */
    @Cron('5 0 * * *', {
        name: 'site-traffic-cleanup',
        timeZone: 'Europe/Moscow',
    })
    async cleanup() {
        const today = moscowDay();
        const [salts, visitors] = await Promise.all([
            this.prisma.siteSalt.deleteMany({ where: { day: { lt: today } } }),
            this.prisma.siteVisitor.deleteMany({
                where: { day: { lt: today } },
            }),
        ]);
        this.logger.log(
            `Site traffic cleanup: ${salts.count} salts, ${visitors.count} visitor keys`,
        );
    }
}
