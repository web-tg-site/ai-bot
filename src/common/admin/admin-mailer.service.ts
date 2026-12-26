import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as nodemailer from 'nodemailer';

const DEFAULT_FROM = 'Endora CRM <info@pupupu.me>';

/** Sends admin login codes over SMTP (ADMIN_SMTP_* env). */
@Injectable()
export class AdminMailerService {
    private readonly transport: nodemailer.Transporter | null;
    private readonly from: string;

    constructor(
        configService: ConfigService,
        @InjectPinoLogger(AdminMailerService.name)
        private readonly logger: PinoLogger,
    ) {
        // ADMIN_* names win; otherwise the same names as the AI-school backend,
        // so its SMTP block can be pasted into Railway as is.
        const env = (...keys: string[]) =>
            keys
                .map((key) => configService.get<string>(key)?.trim())
                .find((value) => value);
        const host = env('ADMIN_SMTP_HOST', 'SMTP_HOST');
        const fromAddress = env('MAIL_FROM_ADDRESS');
        const user = env('ADMIN_SMTP_USER', 'SMTP_USER') ?? fromAddress;
        const pass = env('ADMIN_SMTP_PASS', 'SMTP_PASSWORD', 'SMTP_PASS');
        const port = Number(env('ADMIN_SMTP_PORT', 'SMTP_PORT') ?? 465);
        const secureFlag = env('ADMIN_SMTP_SECURE', 'SMTP_SECURE');
        const secure =
            secureFlag === undefined ? port === 465 : secureFlag === 'true';
        this.from =
            env('ADMIN_MAIL_FROM') ||
            (fromAddress ? `Endora CRM <${fromAddress}>` : DEFAULT_FROM);

        if (!host || !user || !pass) {
            this.logger.warn(
                'SMTP is not configured (SMTP_HOST, SMTP_PASSWORD, MAIL_FROM_ADDRESS or ADMIN_SMTP_*): admin login codes can not be sent',
            );
            this.transport = null;
            return;
        }

        this.transport = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: { user, pass },
        });
    }

    isConfigured(): boolean {
        return this.transport !== null;
    }

    async sendLoginCode(to: string, code: string): Promise<void> {
        if (!this.transport) {
            throw new Error('ADMIN_MAIL_NOT_CONFIGURED');
        }
        const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
        await this.transport.sendMail({
            from: this.from,
            to,
            subject: `Код входа в Endora CRM: ${spaced}`,
            text: `Ваш код для входа в Endora CRM: ${code}\n\nКод действует 10 минут. Если вы не входили в CRM, просто проигнорируйте это письмо и смените пароль.`,
            html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0b0b0c">
<p>Ваш код для входа в <b>Endora CRM</b>:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:16px 0">${spaced}</p>
<p style="color:#6c6c74">Код действует 10 минут. Если вы не входили в CRM, проигнорируйте письмо и смените пароль.</p>
</div>`,
        });
    }
}
