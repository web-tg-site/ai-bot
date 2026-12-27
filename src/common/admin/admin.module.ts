import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '@/common/services/prisma';
import { UserModule } from '@/common/models/user';
import { AdminAuthService } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminController } from './admin.controller';
import { AdminTeamController } from './admin-team.controller';
import { AdminGuard } from './admin.guard';
import { AdminMailerService } from './admin-mailer.service';
import { AdminStatsService } from './admin-stats.service';

@Module({
    imports: [ConfigModule, PrismaModule, UserModule],
    controllers: [AdminController, AdminTeamController],
    providers: [
        AdminAuthService,
        AdminAuditService,
        AdminGuard,
        AdminMailerService,
        AdminStatsService,
    ],
})
export class AdminModule {}
