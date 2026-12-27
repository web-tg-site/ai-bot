import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '@/common/services/prisma';
import { MailService } from './mail.service';
import { UserMailService } from './user-mail.service';

@Module({
    imports: [ConfigModule, PrismaModule],
    providers: [MailService, UserMailService],
    exports: [MailService, UserMailService],
})
export class MailModule {}
