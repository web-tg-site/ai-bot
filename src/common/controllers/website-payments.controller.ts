import {
    Body,
    Controller,
    ForbiddenException,
    Get,
    Headers,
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
    IsString,
    Matches,
    MaxLength,
} from 'class-validator';
import { timingSafeEqual } from 'node:crypto';
import { AntilopayService } from '@/common/services/antilopay';
import { BotService } from '@/common/services/bot';
import { SUB_PLAN_TO_COST } from '@/common/services/bot/records';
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
    subscribeType!: SubscribeType;

    @IsEnum(SubscribePlan)
    subscribePlan!: SubscribePlan;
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
    ) {}

    @Post('antilopay/website')
    async createSbp(
        @Headers('authorization') auth: string | undefined,
        @Body() body: WebsiteSbpCheckoutDto,
    ) {
        this.authorize(auth);
        if (!this.antilopay.isConfigured())
            throw new ServiceUnavailableException();

        const userId = await this.findRecipient(body.username);
        return this.antilopay.createCheckoutSession({
            userId,
            email: body.email,
            subscribeType: body.subscribeType,
            subscribePlan: body.subscribePlan,
            amountRub:
                SUB_PLAN_TO_COST[body.subscribePlan][body.subscribeType].rub,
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
        const userId = await this.findRecipient(body.username);
        return this.shkeeper.createSubscriptionInvoice({
            userId,
            subscribeType: body.subscribeType,
            subscribePlan: body.subscribePlan,
            network: body.network,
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
            select: { id: true, telegramId: true },
        });
        for (const user of candidates) {
            const currentUsername = await this.bot.getPrivateChatUsername(
                user.telegramId,
            );
            if (currentUsername?.toLowerCase() === username) return user.id;
        }
        throw new NotFoundException();
    }
}
