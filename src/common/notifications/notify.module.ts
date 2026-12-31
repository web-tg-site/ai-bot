import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '@/common/services/prisma';
import { UserBotNotifyService } from './user-bot-notify.service';
import { USER_BOT_NOTIFY } from './token';

@Global()
@Module({
    imports: [PrismaModule],
    providers: [
        UserBotNotifyService,
        { provide: USER_BOT_NOTIFY, useExisting: UserBotNotifyService },
    ],
    exports: [UserBotNotifyService, USER_BOT_NOTIFY],
})
export class NotifyModule {}
