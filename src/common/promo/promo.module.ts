import { Module } from '@nestjs/common';
import { UserModule } from '@/common/models/user';
import { PromoService } from './promo.service';

@Module({
    imports: [UserModule],
    providers: [PromoService],
    exports: [PromoService],
})
export class PromoModule {}
