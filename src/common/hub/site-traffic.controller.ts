import { Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { assertSiteSecret } from '@/common/auth/site-secret';
import { SiteTrafficService } from './site-traffic.service';

/** Page views from the Endora site server (never called by browsers). */
@Controller('api/website/visit')
export class SiteTrafficController {
    constructor(
        private readonly config: ConfigService,
        private readonly traffic: SiteTrafficService,
    ) {}

    @Post()
    @HttpCode(204)
    async hit(
        @Headers('authorization') auth: string | undefined,
        @Headers('x-endora-client-ip') ip: string | undefined,
        @Headers('x-endora-client-ua') userAgent: string | undefined,
    ): Promise<void> {
        assertSiteSecret(this.config, auth);
        await this.traffic.hit(
            (ip ?? '').trim(),
            (userAgent ?? '').slice(0, 512),
        );
    }
}
