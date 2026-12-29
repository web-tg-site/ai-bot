import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '@/common/services/prisma';
import { CbrRatesService } from './cbr-rates.service';
import { HubController } from './hub.controller';
import { HubGuard } from './hub.guard';
import { HubStatsService } from './hub-stats.service';

@Module({
    imports: [ConfigModule, PrismaModule],
    controllers: [HubController],
    providers: [HubGuard, HubStatsService, CbrRatesService],
})
export class HubModule {}
