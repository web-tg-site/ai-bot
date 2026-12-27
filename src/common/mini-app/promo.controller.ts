import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpException,
    HttpStatus,
    Post,
    UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { CurrentUser, TelegramJwtGuard } from '@/common/auth';
import type { CurrentUserPayload } from '@/common/auth';
import { UserModelService } from '@/common/models/user';
import {
    appliedText,
    offerLabel,
    priceTable,
} from '@/common/promo/promo-price';
import { PromoError } from '@/common/promo/promo-text';
import { PromoService } from '@/common/promo/promo.service';
import type { PromoCode } from '@/generated/prisma/client';

class PromoDto {
    @IsString()
    @MaxLength(64)
    code!: string;
}

@Controller('api/promo')
@UseGuards(TelegramJwtGuard)
export class PromoController {
    constructor(
        private readonly promos: PromoService,
        private readonly users: UserModelService,
    ) {}

    @Get()
    async get(@CurrentUser() current: CurrentUserPayload) {
        const lang = await this.langOf(current);
        return {
            active: view(await this.promos.activeDiscount(current.id), lang),
        };
    }

    @Post()
    @HttpCode(200)
    async apply(
        @CurrentUser() current: CurrentUserPayload,
        @Body() body: PromoDto,
    ) {
        const lang = await this.langOf(current);
        try {
            const applied = await this.promos.apply(
                body.code,
                current.id,
                current.id,
            );
            return {
                message: appliedText(applied, lang),
                active: view(
                    await this.promos.activeDiscount(current.id),
                    lang,
                ),
            };
        } catch (error) {
            if (!(error instanceof PromoError)) throw error;
            throw new HttpException(
                { error: error.text(lang) },
                HttpStatus.BAD_REQUEST,
            );
        }
    }

    @Delete()
    async drop(@CurrentUser() current: CurrentUserPayload) {
        await this.promos.dropDiscount(current.id);
        return { active: null };
    }

    private async langOf(current: CurrentUserPayload) {
        const user = await this.users.getUserByTelegramId(current.telegramId);
        return user?.language === 'EN' ? 'en' : 'ru';
    }
}

const view = (promo: PromoCode | null, lang: 'ru' | 'en') =>
    promo && {
        code: promo.code,
        label: offerLabel(promo, lang),
        prices: priceTable(promo),
    };
