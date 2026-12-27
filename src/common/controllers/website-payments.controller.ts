import {
    Body,
    Controller,
    ForbiddenException,
    Get,
    Headers,
    HttpCode,
    HttpException,
    HttpStatus,
    NotFoundException,
    Param,
    Post,
    ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
    IsEmail,
    IsEnum,
    IsIn,
    IsOptional,
    IsString,
    Matches,
    MaxLength,
} from 'class-validator';
import { timingSafeEqual } from 'node:crypto';
import { AntilopayService } from '@/common/services/antilopay';
import { BotService } from '@/common/services/bot';
import {
    appliedText,
    isDiscount,
    offerLabel,
    priceTable,
    quote,
} from '@/common/promo/promo-price';
import { PromoError } from '@/common/promo/promo-text';
import { PromoService } from '@/common/promo/promo.service';
import type { PaidType } from '@/common/tariffs/tariff-config';
import { PrismaService } from '@/common/services/prisma';
import {
    ShkeeperService,
    type ShkeeperNetwork,
} from '@/common/services/shkeeper';
import {
    PaymentProvider,
    PaymentStatus,
    SubscribePlan,
    SubscribeType,
} from '@/generated/prisma/enums';

class WebsiteCheckoutDto {
    @IsString()
    @Matches(/^@?[a-zA-Z0-9_]{1,32}$/)
    username!: string;

    @IsIn([SubscribeType.LITE, SubscribeType.PRO, SubscribeType.BUSINESS])
    subscribeType!: PaidType;

    @IsEnum(SubscribePlan)
    subscribePlan!: SubscribePlan;

    @IsOptional()
    @IsString()
    @MaxLength(64)
    promoCode?: string;
}

class WebsitePromoDto {
    @IsString()
    @MaxLength(64)
    code!: string;
}

class WebsitePromoGiftDto extends WebsitePromoDto {
    @IsString()
    @Matches(/^@?[a-zA-Z0-9_]{1,32}$/)
    username!: string;
}

class WebsiteSbpCheckoutDto extends WebsiteCheckoutDto {
    @IsEmail()
    @MaxLength(254)
    email!: string;
}

class WebsiteUsdtCheckoutDto extends WebsiteCheckoutDto {
    @IsIn(['ton', 'trc20', 'bep20'])
    network!: ShkeeperNetwork;
}

@Controller('api/payments')
export class WebsitePaymentsController {
    constructor(
        private readonly config: ConfigService,
        private readonly bot: BotService,
        private readonly prisma: PrismaService,
        private readonly antilopay: AntilopayService,
        private readonly shkeeper: ShkeeperService,
        private readonly promos: PromoService,
    ) {}

    @Post('antilopay/website')
    async createSbp(
        @Headers('authorization') auth: string | undefined,
        @Body() body: WebsiteSbpCheckoutDto,
    ) {
        this.authorize(auth);
        if (!this.antilopay.isConfigured())
            throw new ServiceUnavailableException();

        const { id: userId } = await this.findRecipient(body.username);
        const { rub, promoId } = await this.priceFor(userId, body);
        return this.antilopay.createCheckoutSession({
            userId,
            email: body.email,
            subscribeType: body.subscribeType,
            subscribePlan: body.subscribePlan,
            amountRub: rub,
            promoId,
        });
    }

    @Get('website/shkeeper/networks')
    getNetworks(@Headers('authorization') auth: string | undefined) {
        this.authorize(auth);
        return this.shkeeper.getNetworks();
    }

    @Post('website/shkeeper')
    async createUsdt(
        @Headers('authorization') auth: string | undefined,
        @Body() body: WebsiteUsdtCheckoutDto,
    ) {
        this.authorize(auth);
        const { id: userId } = await this.findRecipient(body.username);
        const { usdt, promoId } = await this.priceFor(userId, body);
        return this.shkeeper.createSubscriptionInvoice({
            userId,
            subscribeType: body.subscribeType,
            subscribePlan: body.subscribePlan,
            network: body.network,
            promo: promoId ? { id: promoId, usdt } : undefined,
        });
    }

    @Get('website/shkeeper/:orderId')
    async getUsdt(
        @Headers('authorization') auth: string | undefined,
        @Param('orderId') orderId: string,
    ) {
        this.authorize(auth);
        const payment = await this.prisma.payment.findFirst({
            where: { orderId, provider: PaymentProvider.SHKEEPER },
        });
        if (!payment) throw new NotFoundException();
        if (
            payment.status === PaymentStatus.PAID ||
            payment.status === PaymentStatus.EXPIRED
        ) {
            return { orderId, status: payment.status };
        }
        return this.shkeeper.toCryptoInvoice(payment);
    }

    /** Shows what a code gives before the buyer names an account. */
    @Post('website/promo')
    @HttpCode(200)
    async checkPromo(
        @Headers('authorization') auth: string | undefined,
        @Headers('x-endora-client-ip') ip: string | undefined,
        @Body() body: WebsitePromoDto,
    ) {
        this.authorize(auth);
        const promo = await this.promoErrors(() =>
            this.promos.find(body.code, `ip:${ip ?? ''}`),
        );
        return {
            code: promo.code,
            label: offerLabel(promo, 'ru'),
            // Without prices the code is a gift and is activated at once.
            prices: isDiscount(promo.kind) ? priceTable(promo) : null,
        };
    }

    @Post('website/promo/activate')
    @HttpCode(200)
    async activatePromo(
        @Headers('authorization') auth: string | undefined,
        @Headers('x-endora-client-ip') ip: string | undefined,
        @Body() body: WebsitePromoGiftDto,
    ) {
        this.authorize(auth);
        const user = await this.findRecipient(body.username);
        const applied = await this.promoErrors(() =>
            this.promos.apply(body.code, `ip:${ip ?? ''}`, user.id),
        );
        const lang = user.language === 'EN' ? 'en' : 'ru';
        // The code is already used: a failed message must not look like an error.
        await this.bot
            .sendMessage(user.telegramId, `🎁 ${appliedText(applied, lang)}`)
            .catch(() => undefined);
        return { message: appliedText(applied, 'ru') };
    }

    private async priceFor(userId: string, body: WebsiteCheckoutDto) {
        const { promoCode, subscribeType, subscribePlan } = body;
        if (!promoCode) return quote(null, subscribeType, subscribePlan);
        return this.promoErrors(async () => {
            const promo = await this.promos.find(
                promoCode,
                `user:${userId}`,
                userId,
            );
            const price = quote(promo, subscribeType, subscribePlan);
            if (!price.promoId) throw new PromoError('NOT_FOR_TARIFF');
            return price;
        });
    }

    private async promoErrors<T>(action: () => Promise<T>): Promise<T> {
        try {
            return await action();
        } catch (error) {
            if (!(error instanceof PromoError)) throw error;
            throw new HttpException(
                { error: error.text('ru') },
                HttpStatus.UNPROCESSABLE_ENTITY,
            );
        }
    }

    private authorize(auth: string | undefined) {
        const secret = this.config.get<string>('WEBSITE_CHECKOUT_SECRET');
        if (!secret) throw new ServiceUnavailableException();
        const expected = Buffer.from('Bearer ' + secret);
        const actual = Buffer.from(auth ?? '');
        if (
            actual.length !== expected.length ||
            !timingSafeEqual(actual, expected)
        ) {
            throw new ForbiddenException();
        }
    }

    private async findRecipient(value: string) {
        const username = value.replace(/^@/, '').toLowerCase();
        const candidates = await this.prisma.user.findMany({
            where: {
                telegramUsername: { equals: username, mode: 'insensitive' },
            },
            select: { id: true, telegramId: true, language: true },
        });
        for (const user of candidates) {
            const currentUsername = await this.bot.getPrivateChatUsername(
                user.telegramId,
            );
            if (currentUsername?.toLowerCase() === username) return user;
        }
        throw new NotFoundException();
    }
}
