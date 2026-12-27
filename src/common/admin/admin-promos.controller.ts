import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpException,
    HttpStatus,
    Param,
    Post,
    UseGuards,
} from '@nestjs/common';
import {
    IsBoolean,
    IsDateString,
    IsEnum,
    IsIn,
    IsInt,
    IsOptional,
    IsString,
    Matches,
    Max,
    Min,
} from 'class-validator';
import { PrismaService } from '@/common/services/prisma';
import { normalizePromoCode } from '@/common/promo/promo.service';
import { PAID_TYPES } from '@/common/tariffs/tariff-config';
import type { PaidType } from '@/common/tariffs/tariff-config';
import { Prisma } from '@/generated/prisma/client';
import {
    AdminRole,
    PaymentStatus,
    PromoKind,
    SubscribePlan,
} from '@/generated/prisma/enums';
import { AdminAuditService } from './admin-audit.service';
import type { AdminSession } from './admin-auth.service';
import { AdminGuard, AdminRoles, CurrentAdmin } from './admin.guard';

const CODE = /^[A-ZА-ЯЁ0-9_-]{3,32}$/;
const MAX_VALUE = 10_000_000;

/** Omitted or null limits mean "no limit". */
class PromoTermsDto {
    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(MAX_VALUE)
    value?: number | null;

    @IsOptional()
    @IsIn(PAID_TYPES)
    subscribeType?: PaidType | null;

    @IsOptional()
    @IsEnum(SubscribePlan)
    subscribePlan?: SubscribePlan | null;

    @IsOptional()
    @IsDateString()
    expiresAt?: string | null;

    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(MAX_VALUE)
    maxUses?: number | null;
}

class CreatePromoDto extends PromoTermsDto {
    @IsString()
    @Matches(/^\s*\S{3,32}\s*$/)
    code!: string;

    @IsEnum(PromoKind)
    kind!: PromoKind;
}

class SetActiveDto {
    @IsBoolean()
    isActive!: boolean;
}

const bad = (error: string, status = HttpStatus.BAD_REQUEST) =>
    new HttpException({ error }, status);

/** Checks the terms and drops what the kind does not use. */
function termsOf(kind: PromoKind, dto: PromoTermsDto) {
    const limits = {
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        maxUses: dto.maxUses ?? null,
    };
    if (kind === PromoKind.TARIFF) {
        if (!dto.subscribeType || !dto.subscribePlan)
            throw bad('Выберите тариф и срок');
        return {
            ...limits,
            value: null,
            subscribeType: dto.subscribeType,
            subscribePlan: dto.subscribePlan,
        };
    }
    if (!dto.value) throw bad('Укажите, сколько даёт промокод');
    if (kind === PromoKind.PERCENT && dto.value > 99)
        throw bad(
            'Скидка до 99%. Чтобы отдать тариф бесплатно, выберите «Готовый тариф».',
        );
    return {
        ...limits,
        value: dto.value,
        subscribeType: null,
        subscribePlan: null,
    };
}

@Controller('api/admin/promos')
@UseGuards(AdminGuard)
@AdminRoles(AdminRole.OWNER)
export class AdminPromosController {
    constructor(
        private readonly prisma: PrismaService,
        private readonly audit: AdminAuditService,
    ) {}

    @Get()
    async list() {
        const promos = await this.prisma.promoCode.findMany({
            orderBy: { createdAt: 'desc' },
            include: {
                _count: {
                    select: {
                        redemptions: true,
                        payments: { where: { status: PaymentStatus.PAID } },
                    },
                },
            },
        });
        return {
            items: promos.map(({ _count, ...promo }) => ({
                ...promo,
                uses: _count.redemptions,
                payments: _count.payments,
            })),
        };
    }

    @Post()
    @HttpCode(200)
    async create(
        @CurrentAdmin() admin: AdminSession,
        @Body() body: CreatePromoDto,
    ) {
        const code = normalizePromoCode(body.code);
        if (!CODE.test(code))
            throw bad('В коде можно использовать буквы, цифры, дефис и «_»');
        const terms = termsOf(body.kind, body);
        if (terms.expiresAt && terms.expiresAt <= new Date())
            throw bad('Срок действия уже прошёл');
        try {
            const promo = await this.prisma.promoCode.create({
                data: { code, kind: body.kind, ...terms },
            });
            await this.record(admin, 'promo.create', promo.id, {
                code,
                kind: body.kind,
                ...terms,
            });
            return { id: promo.id };
        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002'
            )
                throw bad('Такой промокод уже есть', HttpStatus.CONFLICT);
            throw error;
        }
    }

    @Post(':id')
    @HttpCode(200)
    async update(
        @CurrentAdmin() admin: AdminSession,
        @Param('id') id: string,
        @Body() body: PromoTermsDto,
    ) {
        const { kind, code } = await this.get(id);
        const terms = termsOf(kind, body);
        await this.prisma.promoCode.update({ where: { id }, data: terms });
        await this.record(admin, 'promo.update', id, { code, ...terms });
        return { id };
    }

    @Post(':id/active')
    @HttpCode(200)
    async setActive(
        @CurrentAdmin() admin: AdminSession,
        @Param('id') id: string,
        @Body() { isActive }: SetActiveDto,
    ) {
        const { code } = await this.get(id);
        await this.prisma.promoCode.update({
            where: { id },
            data: { isActive },
        });
        await this.record(admin, 'promo.active', id, { code, isActive });
        return { id };
    }

    private async get(id: string) {
        const promo = await this.prisma.promoCode.findUnique({ where: { id } });
        if (!promo) throw bad('Промокод не найден', HttpStatus.NOT_FOUND);
        return promo;
    }

    private record(
        admin: AdminSession,
        action: string,
        targetId: string,
        payload: object,
    ) {
        return this.audit.record({
            adminId: admin.id,
            action,
            targetId,
            payload: JSON.parse(
                JSON.stringify(payload),
            ) as Prisma.InputJsonObject,
        });
    }
}
