import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as nodemailer from 'nodemailer';
import { type CodePurpose, renderLoginCodeEmail } from './admin-login-email';

const DEFAULT_FROM = 'Endora CRM <info@endora-ai.com>';
const RESEND_URL = 'https://api.resend.com/emails';

type Message = {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
};
type Sender = (message: Message) => Promise<void>;

/**
 * Sends CRM login codes. Resend (RESEND_API_KEY) is preferred; SMTP
 * (ADMIN_SMTP_* or SMTP_*) is the fallback. Sender: ADMIN_MAIL_FROM.
 */
@Injectable()
export class AdminMailerService {
    private readonly send: Sender | null;
    private readonly from: string;

    constructor(
        configService: ConfigService,
        @InjectPinoLogger(AdminMailerService.name)
        private readonly logger: PinoLogger,
    ) {
        const env = (...keys: string[]) =>
            keys
                .map((key) => configService.get<string>(key)?.trim())
                .find((value) => value);

        const fromAddress = env('MAIL_FROM_ADDRESS');
        this.from =
            env('ADMIN_MAIL_FROM') ||
            (fromAddress ? `Endora CRM <${fromAddress}>` : DEFAULT_FROM);

        const resendKey = env('ADMIN_RESEND_API_KEY', 'RESEND_API_KEY');
        if (resendKey) {
            this.send = (message) => this.sendViaResend(resendKey, message);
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
                'Mail is not configured (RESEND_API_KEY or SMTP_*): admin login codes can not be sent',
            );
            this.send = null;
            return;
        }
        const transport = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: { user, pass },
        });
        this.send = async (message) => {
            await transport.sendMail(message);
        };
    }

    isConfigured(): boolean {
        return this.send !== null;
    }

    async sendLoginCode(
        to: string,
        code: string,
        purpose: CodePurpose = 'login',
    ): Promise<void> {
        if (!this.send) {
            throw new Error('ADMIN_MAIL_NOT_CONFIGURED');
        }
        await this.send({
            from: this.from,
            to,
            ...renderLoginCodeEmail(code, purpose),
        });
    }

    private async sendViaResend(key: string, message: Message) {
        const response = await fetch(RESEND_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${key}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(message),
            signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) {
            const body = (await response.text()).slice(0, 300);
            throw new Error(`Resend ${response.status}: ${body}`);
        }
    }
}
