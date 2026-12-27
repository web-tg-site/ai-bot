import { Module } from '@nestjs/common';
import { PrismaModule } from '@/common/services/prisma';
import { SupportService } from './support.service';

@Module({
    imports: [PrismaModule],
    providers: [SupportService],
    exports: [SupportService],
})
export class SupportModule {}
