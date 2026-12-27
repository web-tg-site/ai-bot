import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '@/common/services/prisma';
import {
    applyTariffs,
    currentTariffs,
    parseTariffConfig,
    TariffConfig,
} from './tariff-config';

const ROW_ID = 'main';
/** Picks up a save made by another running copy of the bot. */
const REFRESH_MS = 30_000;

export class TariffVersionConflict extends Error {}

@Injectable()
export class TariffsService implements OnModuleInit, OnModuleDestroy {
    private version = 0;
    private timer?: NodeJS.Timeout;

    constructor(
        private readonly prisma: PrismaService,
        @InjectPinoLogger(TariffsService.name)
        private readonly logger: PinoLogger,
    ) {}

    async onModuleInit() {
        // Must not start on default prices when the saved ones can't be read.
        await this.refresh();
        this.timer = setInterval(() => {
            this.refresh().catch((error: unknown) =>
                this.logger.warn({ err: error }, 'Tariff refresh failed'),
            );
        }, REFRESH_MS);
        this.timer.unref();
    }

    onModuleDestroy() {
        clearInterval(this.timer);
    }

    snapshot() {
        return { version: this.version, config: currentTariffs() };
    }

    async refresh() {
        const row = await this.prisma.tariffSettings.findUnique({
            where: { id: ROW_ID },
        });
        if (row && row.version !== this.version) {
            this.use(parseTariffConfig(row.config), row.version);
        }
    }

    /** `version` is the one the editor was opened with: no silent overwrites. */
    async save(input: unknown, version: number) {
        const config = parseTariffConfig(input);
        const saved = await this.prisma.$transaction(async (tx) => {
            if (version === 0) {
                const { count } = await tx.tariffSettings.createMany({
                    data: [{ id: ROW_ID, config, version: 1 }],
                    skipDuplicates: true,
                });
                return count;
            }
            const { count } = await tx.tariffSettings.updateMany({
                where: { id: ROW_ID, version },
                data: { config, version: version + 1 },
            });
            return count;
        });
        if (!saved) {
            await this.refresh();
            throw new TariffVersionConflict();
        }
        this.use(config, version + 1);
        return this.snapshot();
    }

    private use(config: TariffConfig, version: number) {
        applyTariffs(config);
        this.version = version;
        this.logger.info({ version }, 'Tariffs applied');
    }
}
