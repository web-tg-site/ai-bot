import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '@/common/services/prisma';
import { CbrRatesService } from './cbr-rates.service';
import { HubController } from './hub.controller';
import { HubGuard } from './hub.guard';
import { HubStatsService } from './hub-stats.service';
import { SiteTrafficController } from './site-traffic.controller';
import { SiteTrafficService } from './site-traffic.service';

@Module({
    imports: [ConfigModule, PrismaModule],
    controllers: [HubController, SiteTrafficController],
    providers: [HubGuard, HubStatsService, CbrRatesService, SiteTrafficService],
})
export class HubModule {}
