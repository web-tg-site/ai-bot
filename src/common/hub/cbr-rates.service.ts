import { Injectable, Logger } from '@nestjs/common';

const CBR_URL = 'https://www.cbr.ru/scripts/XML_daily.asp';
/** Public mirror of the same CBR file, for when cbr.ru refuses foreign IPs. */
const MIRROR_URL = 'https://www.cbr-xml-daily.ru/archive';
const TODAY_TTL_MS = 3_600_000;
const FAILURE_TTL_MS = 10 * 60_000;

/**
 * Official Bank of Russia USD rate for a day (rubles per 1 USD). USDT is
 * counted as USD. Past days never change, so they are kept for good.
 */
@Injectable()
export class CbrRatesService {
    private readonly logger = new Logger(CbrRatesService.name);
    private readonly cache = new Map<
        string,
        { rate: number | null; at: number }
    >();

    /** day = YYYY-MM-DD (Moscow). null when the rate can't be fetched. */
    async usdRub(day: string, today: string): Promise<number | null> {
        const hit = this.cache.get(day);
        if (hit) {
            const ttl =
                hit.rate === null
                    ? FAILURE_TTL_MS
                    : day < today
                      ? Infinity
                      : TODAY_TTL_MS;
            if (Date.now() - hit.at < ttl) return hit.rate;
        }
        const rate = (await this.fromCbr(day)) ?? (await this.fromMirror(day));
        if (rate === null) this.logger.warn(`No CBR USD rate for ${day}`);
        this.cache.set(day, { rate, at: Date.now() });
        return rate;
    }

    private async fromCbr(day: string): Promise<number | null> {
        const [y, m, d] = day.split('-');
        try {
            const res = await fetch(`${CBR_URL}?date_req=${d}/${m}/${y}`, {
                signal: AbortSignal.timeout(4_000),
            });
            if (!res.ok) return null;
            // windows-1251, but the part we need is plain ASCII.
            return parseUsdRate(
                Buffer.from(await res.arrayBuffer()).toString('latin1'),
            );
        } catch {
            return null;
        }
    }

    /** The mirror has files only for days the CBR set a rate: step back. */
    private async fromMirror(day: string): Promise<number | null> {
        for (let back = 0; back < 10; back++) {
            const date = new Date(
                Date.parse(`${day}T00:00:00Z`) - back * 86_400_000,
            )
                .toISOString()
                .slice(0, 10)
                .replace(/-/g, '/');
            try {
                const res = await fetch(`${MIRROR_URL}/${date}/daily_json.js`, {
                    signal: AbortSignal.timeout(4_000),
                });
                if (res.status === 404) continue;
                if (!res.ok) return null;
                const body = (await res.json()) as {
                    Valute?: { USD?: { Value?: number; Nominal?: number } };
                };
                const usd = body.Valute?.USD;
                const rate = Number(usd?.Value) / Number(usd?.Nominal ?? 1);
                return Number.isFinite(rate) && rate > 0 ? rate : null;
            } catch {
                return null;
            }
        }
        return null;
    }
}

export function parseUsdRate(xml: string): number | null {
    const block = xml.match(
        /<Valute[^>]*>(?:(?!<\/Valute>)[\s\S])*?<CharCode>USD<\/CharCode>[\s\S]*?<\/Valute>/,
    )?.[0];
    if (!block) return null;
    const value = Number(
        block.match(/<Value>([\d,.]+)<\/Value>/)?.[1]?.replace(',', '.'),
    );
    const nominal = Number(block.match(/<Nominal>(\d+)<\/Nominal>/)?.[1] ?? 1);
    return Number.isFinite(value) && value > 0 && nominal > 0
        ? value / nominal
        : null;
}
