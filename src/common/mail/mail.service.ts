import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as nodemailer from 'nodemailer';

const DEFAULT_ADDRESS = 'info@endora-ai.com';
const RESEND_URL = 'https://api.resend.com/emails';

export type MailMessage = {
    from: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
    replyTo?: string;
};
type Sender = (message: MailMessage) => Promise<void>;

/**
 * Sends every email. Resend (RESEND_API_KEY) is preferred; SMTP
 * (ADMIN_SMTP_* or SMTP_*) is the fallback.
 */
@Injectable()
export class MailService {
    /** The address people write to and answer. */
    readonly address: string;
    private readonly sender: Sender | null;

    constructor(
        configService: ConfigService,
        @InjectPinoLogger(MailService.name)
        private readonly logger: PinoLogger,
    ) {
        const env = (...keys: string[]) =>
            keys
                .map((key) => configService.get<string>(key)?.trim())
                .find((value) => value);

        const fromAddress = env('MAIL_FROM_ADDRESS');
        this.address = fromAddress ?? DEFAULT_ADDRESS;

        const resendKey = env('ADMIN_RESEND_API_KEY', 'RESEND_API_KEY');
        if (resendKey) {
            this.sender = (message) => this.sendViaResend(resendKey, message);
            return;
        }

        const host = env('ADMIN_SMTP_HOST', 'SMTP_HOST');
        const user = env('ADMIN_SMTP_USER', 'SMTP_USER') ?? fromAddress;
        const pass = env('ADMIN_SMTP_PASS', 'SMTP_PASSWORD', 'SMTP_PASS');
        const port = Number(env('ADMIN_SMTP_PORT', 'SMTP_PORT') ?? 465);
        const secureFlag = env('ADMIN_SMTP_SECURE', 'SMTP_SECURE');
        const secure =
            secureFlag === undefined ? port === 465 : secureFlag === 'true';

        if (!host || !user || !pass) {
            this.logger.warn(
                'Mail is not configured (RESEND_API_KEY or SMTP_*): emails can not be sent',
            );
            this.sender = null;
            return;
        }
        const transport = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: { user, pass },
        });
        this.sender = async (message) => {
            await transport.sendMail(message);
        };
    }

    isConfigured(): boolean {
        return this.sender !== null;
    }

    async send(message: MailMessage): Promise<void> {
        if (!this.sender) throw new Error('MAIL_NOT_CONFIGURED');
        await this.sender(message);
    }

    private async sendViaResend(
        key: string,
        { replyTo, ...message }: MailMessage,
    ) {
        const response = await fetch(RESEND_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${key}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ ...message, reply_to: replyTo }),
            signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
            const body = (await response.text()).slice(0, 300);
            throw new Error(`Resend ${response.status}: ${body}`);
        }
    }
}
