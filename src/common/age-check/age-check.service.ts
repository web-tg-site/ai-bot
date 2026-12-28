import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma';
import { AgeCheckSource } from '@/generated/prisma/enums';
import {
    ADULT_AGE,
    AGE_CONSENT_TERMS_VERSION,
    AgeCheckStatus,
    ageOn,
} from './age';

/** The 18+ check for adult-only models. The first answer is final. */
@Injectable()
export class AgeCheckService {
    constructor(private readonly prisma: PrismaService) {}

    async getStatus(userId: string): Promise<AgeCheckStatus> {
        const consent = await this.prisma.ageConsent.findUnique({
            where: { userId },
            select: { isAdult: true },
        });
        if (!consent) return 'none';
        return consent.isAdult ? 'confirmed' : 'underage';
    }

    /** Stores the answer once; a repeated call returns the stored status. */
    async submit(params: {
        userId: string;
        telegramId: string;
        birthDate: Date;
        source: AgeCheckSource;
    }): Promise<AgeCheckStatus> {
        const existing = await this.getStatus(params.userId);
        if (existing !== 'none') return existing;

        const isAdult = ageOn(params.birthDate) >= ADULT_AGE;
        try {
            await this.prisma.ageConsent.create({
                data: {
                    userId: params.userId,
                    telegramId: params.telegramId,
                    birthDate: params.birthDate,
                    isAdult,
                    termsVersion: AGE_CONSENT_TERMS_VERSION,
                    source: params.source,
                },
            });
        } catch (error) {
            // Two taps at once: the other request already saved the answer.
            if ((error as { code?: string }).code === 'P2002') {
                return this.getStatus(params.userId);
            }
            throw error;
        }
        return isAdult ? 'confirmed' : 'underage';
    }
}
