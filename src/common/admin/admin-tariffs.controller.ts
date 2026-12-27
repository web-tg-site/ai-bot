import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpException,
    HttpStatus,
    Post,
    UseGuards,
} from '@nestjs/common';
import { IsInt, IsObject, Min } from 'class-validator';
import { AdminRole } from '@/generated/prisma/enums';
import {
    PAID_TYPES,
    PLANS,
    TariffConfig,
    TariffConfigError,
} from '@/common/tariffs/tariff-config';
import {
    TariffsService,
    TariffVersionConflict,
} from '@/common/tariffs/tariffs.service';
import { AdminAuditService } from './admin-audit.service';
import type { AdminSession } from './admin-auth.service';
import { AdminGuard, AdminRoles, CurrentAdmin } from './admin.guard';

class SaveTariffsDto {
    @IsInt()
    @Min(0)
    version!: number;

    @IsObject()
    config!: object;
}

/** Flat list of what changed, for the audit log. */
function changes(before: TariffConfig, after: TariffConfig) {
    const list: Array<{ field: string; from: unknown; to: unknown }> = [];
    const compare = (field: string, from: unknown, to: unknown) => {
        if (from !== to) list.push({ field, from, to });
    };
    for (const plan of PLANS) {
        compare(`months.${plan}`, before.periods[plan], after.periods[plan]);
    }
    for (const type of PAID_TYPES) {
        const [a, b] = [before.tariffs[type], after.tariffs[type]];
        compare(`${type}.ru`, a.description.ru, b.description.ru);
        compare(`${type}.en`, a.description.en, b.description.en);
        for (const plan of PLANS) {
            for (const key of ['rub', 'usdt', 'stars', 'credits'] as const) {
                compare(
                    `${type}.${plan}.${key}`,
                    a.prices[plan][key],
                    b.prices[plan][key],
                );
            }
        }
    }
    return list;
}

@Controller('api/admin/tariffs')
@UseGuards(AdminGuard)
@AdminRoles(AdminRole.OWNER)
export class AdminTariffsController {
    constructor(
        private readonly tariffs: TariffsService,
        private readonly audit: AdminAuditService,
    ) {}

    @Get()
    get() {
        return this.tariffs.snapshot();
    }

    @Post()
    @HttpCode(200)
    async save(
        @CurrentAdmin() admin: AdminSession,
        @Body() body: SaveTariffsDto,
    ) {
        const before = this.tariffs.snapshot().config;
        try {
            const saved = await this.tariffs.save(body.config, body.version);
            await this.audit.record({
                adminId: admin.id,
                action: 'tariffs.update',
                payload: { changes: changes(before, saved.config) },
            });
            return saved;
        } catch (error) {
            if (error instanceof TariffConfigError) {
                throw new HttpException(
                    { error: error.message },
                    HttpStatus.BAD_REQUEST,
                );
            }
            if (error instanceof TariffVersionConflict) {
                throw new HttpException(
                    {
                        error: 'Тарифы уже изменил кто-то другой. Обновите страницу и внесите правки заново.',
                    },
                    HttpStatus.CONFLICT,
                );
            }
            throw error;
        }
    }
}
