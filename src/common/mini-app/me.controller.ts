import {
    Body,
    Controller,
    Get,
    HttpException,
    HttpStatus,
    Patch,
    Post,
    UseGuards,
} from '@nestjs/common';
import {
    Equals,
    IsBoolean,
    IsEmail,
    IsIn,
    IsOptional,
    IsString,
} from 'class-validator';
import { CurrentUser, TelegramJwtGuard } from '@/common/auth';
import type { CurrentUserPayload } from '@/common/auth';
import { UserModelService } from '@/common/models/user';
import { AgeCheckSource, UserLanguage } from '@/generated/prisma/enums';
import { AgeCheckService, parseBirthDate } from '@/common/age-check';

class UpdateMeDto {
    @IsOptional()
    @IsEmail()
    email?: string;

    @IsOptional()
    @IsIn(['RU', 'EN'])
    language?: 'RU' | 'EN';

    @IsOptional()
    @IsBoolean()
    autoModelFailover?: boolean;
}

class AgeCheckDto {
    /** YYYY-MM-DD */
    @IsString()
    birthDate!: string;

    /** The consent checkbox; the request is refused without it. */
    @Equals(true)
    accepted!: boolean;
}

@Controller('api/me')
@UseGuards(TelegramJwtGuard)
export class MeController {
    constructor(
        private readonly userModelService: UserModelService,
        private readonly ageCheckService: AgeCheckService,
    ) {}

    @Get()
    async getMe(@CurrentUser() current: CurrentUserPayload) {
        const user = await this.userModelService.getUserByTelegramId(
            current.telegramId,
        );

        if (!user) {
            throw new HttpException(
                { error: 'Пользователь не найден' },
                HttpStatus.NOT_FOUND,
            );
        }

        return {
            id: user.id,
            telegramId: user.telegramId,
            username: user.telegramUsername,
            subscribeType: user.subscribeType,
            subscribePlan: user.subscribePlan,
            isSubscriptionActive: user.isSubscriptionActive,
            subscriptionEndsAt: user.subscriptionEndsAt,
            tokenLeft: user.tokenLeft,
            lockedTokens: await this.userModelService.getLockedTokens(user.id),
            useFreeSub: user.useFreeSub,
            canActivateTrial: !user.useFreeSub && !user.isSubscriptionActive,
            email: user.email,
            language: user.language,
            hasCompletedOnboarding: user.hasCompletedOnboarding,
            autoModelFailover: user.autoModelFailover,
            ageCheck: await this.ageCheckService.getStatus(user.id),
        };
    }

    /** 18+ check for adult-only models: the first answer is final. */
    @Post('age-check')
    async submitAgeCheck(
        @CurrentUser() current: CurrentUserPayload,
        @Body() body: AgeCheckDto,
    ) {
        const birthDate = parseBirthDate(body.birthDate);
        if (!birthDate) {
            throw new HttpException(
                { error: 'INVALID_BIRTH_DATE', message: 'Неверная дата' },
                HttpStatus.BAD_REQUEST,
            );
        }
        const ageCheck = await this.ageCheckService.submit({
            userId: current.id,
            telegramId: current.telegramId,
            birthDate,
            source: AgeCheckSource.MINI_APP,
        });
        return { ageCheck };
    }

    @Patch()
    async updateMe(
        @CurrentUser() current: CurrentUserPayload,
        @Body() body: UpdateMeDto,
    ) {
        if (body.email) {
            await this.userModelService.updateUserByTelegramId(
                current.telegramId,
                { email: body.email },
            );
        }

        if (body.language === 'RU' || body.language === 'EN') {
            await this.userModelService.updateUserLanguage(
                current.telegramId,
                body.language === 'EN' ? UserLanguage.EN : UserLanguage.RU,
            );
        }

        if (typeof body.autoModelFailover === 'boolean') {
            await this.userModelService.updateUserByTelegramId(
                current.telegramId,
                { autoModelFailover: body.autoModelFailover },
            );
        }

        const user = await this.userModelService.getUserByTelegramId(
            current.telegramId,
        );

        return {
            email: user?.email,
            language: user?.language,
            autoModelFailover: user?.autoModelFailover,
        };
    }

    @Post('onboarding/complete')
    async completeOnboarding(@CurrentUser() current: CurrentUserPayload) {
        await this.userModelService.updateUserByTelegramId(current.telegramId, {
            hasCompletedOnboarding: true,
        });

        return { hasCompletedOnboarding: true };
    }
}
