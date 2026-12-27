import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '@/common/services/prisma';
import { UserModule } from '@/common/models/user';
import { AdminAuthService } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminController } from './admin.controller';
import { AdminPromosController } from './admin-promos.controller';
import { AdminSupportController } from './admin-support.controller';
import { AdminTariffsController } from './admin-tariffs.controller';
import { AdminTeamController } from './admin-team.controller';
import { SupportModule } from '@/common/support/support.module';
import { MailModule } from '@/common/mail/mail.module';
import { TariffsModule } from '@/common/tariffs/tariffs.module';
import { AdminGuard } from './admin.guard';
import { AdminMailerService } from './admin-mailer.service';
import { AdminStatsService } from './admin-stats.service';

@Module({
    imports: [
        ConfigModule,
        PrismaModule,
        UserModule,
        TariffsModule,
        MailModule,
        SupportModule,
    ],
    controllers: [
        AdminController,
        AdminTeamController,
        AdminTariffsController,
        AdminPromosController,
        AdminSupportController,
    ],
    providers: [
        AdminAuthService,
        AdminAuditService,
        AdminGuard,
        AdminMailerService,
        AdminStatsService,
    ],
})
export class AdminModule {}
