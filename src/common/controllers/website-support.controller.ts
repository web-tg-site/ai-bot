import {
    Body,
    Controller,
    Headers,
    HttpCode,
    HttpException,
    HttpStatus,
    Post,
    ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Transform } from 'class-transformer';
import {
    IsEmail,
    IsOptional,
    IsString,
    Length,
    Matches,
} from 'class-validator';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertSiteSecret } from '@/common/auth/site-secret';
import { MailService } from '@/common/mail/mail.service';
import { SupportService } from '@/common/support/support.service';
import { SupportSource } from '@/generated/prisma/enums';
import { BotService } from '@/common/services/bot';
import {
    SUPPORT_EMAIL,
    supportTicketUrl,
    TECH_SUPPORT_CHAT_ID,
} from '@/common/services/bot/utils/format-tech-support';

const HOUR_MS = 60 * 60_000;
const PER_PERSON = 5;
const PER_SITE = 60;

const trim = ({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value;

class SupportRequestDto {
    @Transform(trim)
    @IsEmail()
    @Length(3, 254)
    email!: string;

    @IsOptional()
    @Transform(trim)
    @Matches(/^@?[a-zA-Z0-9_]{1,32}$/)
    username?: string;

    @Transform(trim)
    @IsString()
    @Length(5, 3000)
    message!: string;
}

/** Requests from the support form: to the CRM, the mailbox and the support chat. */
@Controller('api/website/support')
export class WebsiteSupportController {
    private readonly recent: { ip: string; at: number }[] = [];

    constructor(
        private readonly config: ConfigService,
        private readonly mail: MailService,
        private readonly bot: BotService,
        private readonly support: SupportService,
        @InjectPinoLogger(WebsiteSupportController.name)
        private readonly logger: PinoLogger,
    ) {}

    @Post()
    @HttpCode(200)
    async create(
        @Headers('authorization') auth: string | undefined,
        @Headers('x-endora-client-ip') ip: string | undefined,
        @Body() { email, username, message }: SupportRequestDto,
    ): Promise<{ ok: true }> {
        assertSiteSecret(this.config, auth);
        this.limit(ip ?? '');

        const telegram = username && `@${username.replace(/^@/, '')}`;
        const text = [
            'Заявка с сайта',
            `Почта: ${email}`,
            telegram && `Telegram: ${telegram}`,
            '',
            message,
        ]
            .filter((line) => line !== undefined)
            .join('\n');

        const ticketId = await this.support
            .receive({
                source: SupportSource.SITE,
                email,
                username,
                text: message,
            })
            .catch((err: unknown) => {
                this.logger.error(
                    { err: String(err) },
                    'Support request was not saved',
                );
                return null;
            });
        const link = ticketId
            ? `\n\nОтветить: ${supportTicketUrl(ticketId)}`
            : '';

        const sent = await Promise.allSettled([
            this.mail.send({
                // Not the mailbox itself: mail from yourself to yourself gets lost.
                from: `Сайт Endora <site@${SUPPORT_EMAIL.split('@')[1]}>`,
                to: SUPPORT_EMAIL,
                replyTo: email,
                subject: `Заявка с сайта: ${message.replace(/\s+/g, ' ').slice(0, 60)}`,
                text: text + link,
            }),
            this.bot.sendMessage(String(TECH_SUPPORT_CHAT_ID), text + link, {
                link_preview_options: { is_disabled: true },
            }),
        ]);
        for (const result of sent)
            if (result.status === 'rejected')
                this.logger.error(
                    { err: String(result.reason) },
                    'Support request delivery failed',
                );
        if (!ticketId && sent.every(({ status }) => status === 'rejected'))
            throw new ServiceUnavailableException();
        return { ok: true };
    }

    private limit(ip: string) {
        const now = Date.now();
        while (this.recent[0]?.at <= now - HOUR_MS) this.recent.shift();
        if (
            this.recent.length >= PER_SITE ||
            this.recent.filter((r) => r.ip === ip).length >= PER_PERSON
        )
            throw new HttpException({}, HttpStatus.TOO_MANY_REQUESTS);
        this.recent.push({ ip, at: now });
    }
}
