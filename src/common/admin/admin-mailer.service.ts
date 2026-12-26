import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as nodemailer from 'nodemailer';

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

    async sendLoginCode(to: string, code: string): Promise<void> {
        if (!this.send) {
            throw new Error('ADMIN_MAIL_NOT_CONFIGURED');
        }
        const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
        await this.send({
            from: this.from,
            to,
            subject: `Код входа в Endora CRM: ${spaced}`,
            text: `Ваш код для входа в Endora CRM: ${code}\n\nКод действует 10 минут. Если вы не входили в CRM, просто проигнорируйте это письмо.`,
            html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0b0b0c">
<p>Ваш код для входа в <b>Endora CRM</b>:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:16px 0">${spaced}</p>
<p style="color:#6c6c74">Код действует 10 минут. Если вы не входили в CRM, просто проигнорируйте письмо.</p>
</div>`,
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
