import { Module } from '@nestjs/common';
import { PrismaModule } from '@/common/services/prisma';
import { AgeCheckService } from './age-check.service';

@Module({
    imports: [PrismaModule],
    providers: [AgeCheckService],
    exports: [AgeCheckService],
})
export class AgeCheckModule {}
