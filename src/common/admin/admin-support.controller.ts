import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpException,
    HttpStatus,
    Param,
    ParseEnumPipe,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, Length } from 'class-validator';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Markup } from 'telegraf';
import { MailService } from '@/common/mail/mail.service';
import { renderUserEmail, supportReplyEmail } from '@/common/mail/user-emails';
import { BotService } from '@/common/services/bot';
import { getI18nForUser } from '@/common/services/bot/i18n';
import { SUPPORT_REPLY_ACTION } from '@/common/services/bot/utils/format-tech-support';
import { PrismaService } from '@/common/services/prisma';
import { SupportService } from '@/common/support/support.service';
import { SupportStatus } from '@/generated/prisma/enums';
import { AdminAuditService } from './admin-audit.service';
import type { AdminSession } from './admin-auth.service';
import { AdminGuard, CurrentAdmin } from './admin.guard';

const PAGE = 50;
/** Telegram takes 4096 characters together with the heading. */
const MAX_ANSWER = 3500;

class AnswerDto {
    @Transform(({ value }: { value: unknown }) =>
        typeof value === 'string' ? value.trim() : value,
    )
    @IsString()
    @Length(1, MAX_ANSWER)
    text!: string;
}

class SetClosedDto {
    @IsBoolean()
    closed!: boolean;
}

const bad = (error: string, status = HttpStatus.BAD_REQUEST) =>
    new HttpException({ error }, status);

/** Open to every role: answering people is what SUPPORT is for. */
@Controller('api/admin/support')
@UseGuards(AdminGuard)
export class AdminSupportController {
    constructor(
        private readonly prisma: PrismaService,
        private readonly support: SupportService,
        private readonly mail: MailService,
        private readonly audit: AdminAuditService,
        private readonly moduleRef: ModuleRef,
        @InjectPinoLogger(AdminSupportController.name)
        private readonly logger: PinoLogger,
    ) {}

    @Get()
    async list(
        @Query('status', new ParseEnumPipe(SupportStatus))
        status: SupportStatus,
        @Query('page') page?: string,
    ) {
        const where = { status };
        const [tickets, total] = await Promise.all([
            this.prisma.supportTicket.findMany({
                where,
                // Who waits longer goes first; the rest is history.
                orderBy: {
                    updatedAt:
                        status === SupportStatus.WAITING ? 'asc' : 'desc',
                },
                skip: (Math.max(1, Number(page) || 1) - 1) * PAGE,
                take: PAGE,
                include: {
                    messages: {
                        orderBy: { createdAt: 'desc' },
                        take: 1,
                        select: { text: true, adminId: true },
                    },
                },
            }),
            this.prisma.supportTicket.count({ where }),
        ]);
        return {
            total,
            pageSize: PAGE,
            items: tickets.map(({ messages: [last], ...ticket }) => ({
                ...ticket,
                last: last?.text.slice(0, 200) ?? '',
                lastByStaff: Boolean(last?.adminId),
            })),
        };
    }

    @Get('waiting')
    async waiting() {
        return {
            count: await this.prisma.supportTicket.count({
                where: { status: SupportStatus.WAITING },
            }),
        };
    }

    @Get(':id')
    async get(@Param('id') id: string) {
        const ticket = await this.prisma.supportTicket.findUnique({
            where: { id },
            include: {
                messages: {
                    orderBy: { createdAt: 'asc' },
                    include: { admin: { select: { name: true } } },
                },
            },
        });
        if (!ticket) throw bad('Обращение не найдено', HttpStatus.NOT_FOUND);
        const user = ticket.telegramId
            ? await this.prisma.user.findUnique({
                  where: { telegramId: ticket.telegramId },
                  select: {
                      id: true,
                      subscribeType: true,
                      tokenLeft: true,
                  },
              })
            : null;
        return {
            ...ticket,
            user,
            messages: ticket.messages.map(
                ({ id, text, createdAt, adminId, admin }) => ({
                    id,
                    text,
                    createdAt,
                    byStaff: Boolean(adminId),
                    author: admin?.name ?? null,
                }),
            ),
        };
    }

    @Post(':id/answer')
    @HttpCode(200)
    async answer(
        @CurrentAdmin() admin: AdminSession,
        @Param('id') id: string,
        @Body() { text }: AnswerDto,
    ) {
        const ticket = await this.prisma.supportTicket.findUnique({
            where: { id },
            include: {
                messages: {
                    where: { adminId: null },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                },
            },
        });
        if (!ticket) throw bad('Обращение не найдено', HttpStatus.NOT_FOUND);

        // Sent first: an answer nobody got must not look answered.
        if (ticket.telegramId) await this.toTelegram(ticket.telegramId, text);
        else if (ticket.email)
            await this.toEmail(ticket.email, text, ticket.messages[0]?.text);
        else throw bad('Некуда ответить: нет ни Telegram, ни почты');

        await this.support.answer(id, admin.id, text);
        await this.audit.record({
            adminId: admin.id,
            action: 'support.answer',
            targetType: 'support',
            targetId: id,
        });
        return { ok: true };
    }

    @Post(':id/closed')
    @HttpCode(200)
    async setClosed(@Param('id') id: string, @Body() { closed }: SetClosedDto) {
        const last = await this.prisma.supportMessage.findFirst({
            where: { ticketId: id },
            orderBy: { createdAt: 'desc' },
        });
        if (!last) throw bad('Обращение не найдено', HttpStatus.NOT_FOUND);
        await this.prisma.supportTicket.update({
            where: { id },
            data: {
                status: closed
                    ? SupportStatus.CLOSED
                    : last.adminId
                      ? SupportStatus.ANSWERED
                      : SupportStatus.WAITING,
            },
        });
        return { ok: true };
    }

    private async toTelegram(telegramId: string, text: string) {
        const user = await this.prisma.user.findUnique({
            where: { telegramId },
        });
        const { support } = getI18nForUser(user);
        const bot: BotService = this.moduleRef.get(BotService, {
            strict: false,
        });
        try {
            await bot.sendMessage(telegramId, support.answer(text), {
                ...Markup.inlineKeyboard([
                    Markup.button.callback(
                        support.answerButton,
                        SUPPORT_REPLY_ACTION,
                    ),
                ]),
                link_preview_options: { is_disabled: true },
            });
        } catch (error) {
            const reason = String(error);
            this.logger.error({ err: reason }, 'Support answer failed');
            throw bad(
                reason.includes('403')
                    ? 'Человек заблокировал бота, ответ не доставлен'
                    : 'Telegram не принял ответ. Попробуйте ещё раз.',
                HttpStatus.BAD_GATEWAY,
            );
        }
    }

    private async toEmail(to: string, answer: string, question = '') {
        try {
            await this.mail.send({
                from: `Поддержка Endora <${this.mail.address}>`,
                to,
                ...renderUserEmail(supportReplyEmail({ answer, question })),
            });
        } catch (error) {
            this.logger.error({ err: String(error) }, 'Support answer failed');
            throw bad(
                'Письмо не ушло. Попробуйте ещё раз.',
                HttpStatus.BAD_GATEWAY,
            );
        }
    }
}
