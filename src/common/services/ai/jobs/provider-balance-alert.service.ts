import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getToolById } from '@/common/config/ai-tools.registry';
import { BotService } from '@/common/services/bot';
import { PrismaService } from '@/common/services/prisma';
import {
    isClientContentRejectionError,
    isUnexplainedProviderError,
    isUserInputValidationError,
} from '@/common/services/bot/errors/bot-error.mapper';
import { stripAttachmentMentionManifest } from '@/common/services/bot/utils/image-references';
import { mimeTypeToExtension } from '@/common/utils/parse-data-url';
import { AiGenerationInput, AiToolId } from '../types';
import { reviveGenerationInput } from '../failover/model-failover.helpers';
import { isProviderBalanceError } from './provider-balance-error';

const DEBOUNCE_MS = 10 * 60 * 1000;
const MOSCOW_TIME = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
});
const MAX_MESSAGE_LENGTH = 4096;

@Injectable()
export class ProviderBalanceAlertService {
    private readonly lastAlertAtByTool = new Map<string, number>();

    constructor(
        @InjectPinoLogger(ProviderBalanceAlertService.name)
        private readonly logger: PinoLogger,
        private readonly configService: ConfigService,
        private readonly moduleRef: ModuleRef,
        private readonly prismaService: PrismaService,
    ) {}

    notifyGenerationFailure(params: {
        toolId: AiToolId;
        telegramId: string;
        error: unknown;
        input: unknown;
    }): void {
        const message =
            params.error instanceof Error
                ? params.error.message
                : String(params.error);
        if (isProviderBalanceError(message)) {
            this.notifyIfNeeded(params.toolId, message);
            return;
        }
        if (
            /\b(?:INSUFFICIENT_TOKENS|NO_SUBSCRIPTION|CANCELLED_BY_USER|USER_CANCELLED)\b/i.test(
                message,
            ) ||
            (!isUnexplainedProviderError(message) &&
                (isUserInputValidationError(message) ||
                    isClientContentRejectionError(message)))
        ) {
            return;
        }

        // Generation errors go to their own chat (CHAT_GENERATION_ERRORS);
        // CHAT_MODEL_DENAY is the balance chat and only a fallback here.
        const chatId = (
            this.configService.get<string>('CHAT_GENERATION_ERRORS') ||
            this.configService.get<string>('CHAT_MODEL_DENAY')
        )?.trim();
        if (!chatId) return;

        void this.sendGenerationAlert(
            chatId,
            params,
            message,
            new Date(),
        ).catch((error: unknown) => {
            this.logger.warn(
                { toolId: params.toolId, chatId, err: error },
                'Failed to send generation error alert',
            );
        });
    }

    private async sendGenerationAlert(
        chatId: string,
        params: { toolId: AiToolId; telegramId: string; input: unknown },
        errorMessage: string,
        failedAt: Date,
    ): Promise<void> {
        const user = await this.prismaService.user
            .findUnique({
                where: { telegramId: params.telegramId },
                select: { telegramUsername: true },
            })
            .catch((error: unknown) => {
                this.logger.warn(
                    { err: error },
                    'Could not look up alert username',
                );
                return null;
            });
        const username = user?.telegramUsername?.replace(/^@/, '');
        const tool = getToolById(params.toolId);
        const { prompt, files, ...settings } = reviveGenerationInput(
            params.input,
        ) as AiGenerationInput & {
            fileCount?: number;
            fileMimeTypes?: string[];
        };
        delete settings.chatHistory;
        delete settings.fileCount;
        delete settings.fileMimeTypes;
        const header = [
            `Ошибка при генерации: "${errorMessage}"`,
            '',
            `пользователь: ${username ? `@${username}` : `Telegram ID ${params.telegramId}`}`,
            `время: ${MOSCOW_TIME.format(failedAt)} МСК`,
            `модель: ${tool?.label ?? params.toolId}`,
            `провайдер: ${tool?.provider ?? 'неизвестен'}`,
        ];
        const report = [
            ...header,
            '',
            'промт:',
            stripAttachmentMentionManifest(prompt ?? '') || '—',
            '',
            'настройки:',
            JSON.stringify(settings, null, 2),
        ].join('\n');
        const bot = this.moduleRef.get(BotService, { strict: false });
        const oversized = report.length > MAX_MESSAGE_LENGTH;
        const summary = [
            `Ошибка при генерации: "${errorMessage.slice(0, 1200)}${errorMessage.length > 1200 ? '…' : ''}"`,
            ...header.slice(1),
            '',
            'Полный текст ошибки, промт и настройки в приложенном отчёте.',
        ].join('\n');
        const sent = await bot.sendMessage(
            chatId,
            oversized ? summary : report,
            {
                link_preview_options: { is_disabled: true },
            },
        );

        const documents = (files ?? []).map((file, index) => ({
            buffer: file.buffer,
            filename:
                file.fileName ||
                `reference-${index + 1}.${mimeTypeToExtension(file.mimeType, 'bin')}`,
        }));
        if (oversized) {
            documents.unshift({
                buffer: Buffer.from(report, 'utf8'),
                filename: 'generation-error.txt',
            });
        }
        for (const { buffer, filename } of documents) {
            if (!buffer.length) continue;
            try {
                await bot.sendDocumentBuffer(
                    chatId,
                    buffer,
                    filename,
                    sent.message_id,
                );
            } catch (error: unknown) {
                this.logger.warn(
                    { chatId, filename, err: error },
                    'Failed to attach generation alert document',
                );
            }
        }
    }

    notifyIfNeeded(toolId: AiToolId, errorMessage: string): void {
        if (!isProviderBalanceError(errorMessage)) {
            return;
        }

        const chatId = this.configService
            .get<string>('CHAT_MODEL_DENAY')
            ?.trim();
        if (!chatId) {
            this.logger.warn(
                { toolId, err: errorMessage.slice(0, 200) },
                'Provider balance error detected but CHAT_MODEL_DENAY is not set',
            );
            return;
        }

        const now = Date.now();
        const lastAt = this.lastAlertAtByTool.get(toolId) ?? 0;
        if (now - lastAt < DEBOUNCE_MS) {
            return;
        }
        this.lastAlertAtByTool.set(toolId, now);

        void this.sendAlert(chatId, toolId, now).catch((error: unknown) => {
            this.logger.warn(
                {
                    toolId,
                    chatId,
                    err: error instanceof Error ? error.message : String(error),
                },
                'Failed to send provider balance alert',
            );
        });
    }

    private async sendAlert(
        chatId: string,
        toolId: AiToolId,
        atMs: number,
    ): Promise<void> {
        const tool = getToolById(toolId);
        const modelLabel = tool?.model
            ? `${tool.label} (${tool.model})`
            : (tool?.label ?? toolId);
        const provider = tool?.provider ?? 'unknown';
        const timeUtc = new Date(atMs)
            .toISOString()
            .replace('T', ' ')
            .replace(/\.\d{3}Z$/, ' UTC');

        const message = [
            '⚠️ <b>Закончился баланс у провайдера</b>',
            '',
            `Модель: <code>${escapeHtml(modelLabel)}</code>`,
            `Подключение: <code>${escapeHtml(String(provider))}</code>`,
            `Время: <code>${timeUtc}</code>`,
        ].join('\n');

        const botService = this.moduleRef.get(BotService, { strict: false });
        await botService.sendMessage(chatId, message, { parse_mode: 'HTML' });

        this.logger.warn(
            { toolId, provider, chatId, timeUtc },
            'Provider balance alert sent',
        );
    }
}

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
