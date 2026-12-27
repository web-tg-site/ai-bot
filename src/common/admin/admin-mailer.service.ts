import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from '@/common/mail/mail.service';
import { renderUserEmail, staffInviteEmail } from '@/common/mail/user-emails';
import { type CodePurpose, renderLoginCodeEmail } from './admin-login-email';

/** Emails to the CRM staff. Sender: ADMIN_MAIL_FROM. */
@Injectable()
export class AdminMailerService {
    private readonly from: string;

    constructor(
        configService: ConfigService,
        private readonly mail: MailService,
    ) {
        this.from =
            configService.get<string>('ADMIN_MAIL_FROM')?.trim() ||
            `Endora CRM <${mail.address}>`;
    }

    isConfigured(): boolean {
        return this.mail.isConfigured();
    }

    async sendLoginCode(
        to: string,
        code: string,
        purpose: CodePurpose = 'login',
    ): Promise<void> {
        await this.mail.send({
            from: this.from,
            to,
            ...renderLoginCodeEmail(code, purpose),
        });
    }

    async sendInvite(
        invite: Parameters<typeof staffInviteEmail>[0],
    ): Promise<void> {
        await this.mail.send({
            from: this.from,
            to: invite.email,
            ...renderUserEmail(staffInviteEmail(invite)),
        });
    }
}
