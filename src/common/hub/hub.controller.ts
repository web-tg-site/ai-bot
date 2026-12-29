import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { statsRange } from '@/common/admin/admin-stats.service';
import { HubGuard } from './hub.guard';
import { HubStatsService } from './hub-stats.service';

/** Read-only daily totals for SWAY Hub (crm.sway.ceo). */
@Controller('api/hub/v1')
@UseGuards(HubGuard)
export class HubController {
    constructor(private readonly stats: HubStatsService) {}

    /** ?from=YYYY-MM-DD&to=YYYY-MM-DD, Moscow days, both included. */
    @Get('stats')
    @Header('Cache-Control', 'no-store')
    get(@Query('from') from?: string, @Query('to') to?: string) {
        return this.stats.stats(statsRange(from, to));
    }
}
