import { Injectable } from '@nestjs/common';
import { UserModelService } from '@/common/models/user';
import { PrismaService } from '@/common/services/prisma';
import { PAID_TYPES } from '@/common/tariffs/tariff-config';
import type { Prisma, PromoCode } from '@/generated/prisma/client';
import { PromoKind } from '@/generated/prisma/enums';
import { type AppliedPromo, isDiscount, isPaidType } from './promo-price';
import { PromoError } from './promo-text';

const TRIES = 10;
const TRIES_WINDOW_MS = 10 * 60_000;

export const normalizePromoCode = (code: string) => code.trim().toUpperCase();

@Injectable()
export class PromoService {
    private readonly misses = new Map<
        string,
        { count: number; until: number }
    >();

    constructor(
        private readonly prisma: PrismaService,
        private readonly users: UserModelService,
    ) {}

    /**
     * Finds a code that can be used now, by this user when one is given.
     * `guesser` names whose wrong guesses are counted.
     */
    public async find(
        code: string,
        guesser: string,
        userId?: string,
    ): Promise<PromoCode> {
        this.assertCanGuess(guesser);
        try {
            const promo = await this.prisma.promoCode.findUnique({
                where: { code: normalizePromoCode(code) },
            });
            return await this.assertUsable(this.prisma, promo, userId);
        } catch (error) {
            if (error instanceof PromoError && error.reason === 'NOT_FOUND')
                this.countMiss(guesser);
            throw error;
        }
    }

    /** Gives the tokens or the tariff at once; a discount waits for a payment. */
    public async apply(
        code: string,
        guesser: string,
        userId: string,
    ): Promise<AppliedPromo> {
        const found = await this.find(code, guesser, userId);
        if (isDiscount(found.kind)) {
            await this.prisma.user.update({
                where: { id: userId },
                data: { promoId: found.id },
            });
            return { promo: found };
        }

        return this.prisma.$transaction(async (tx) => {
            // The user first, then the code: payments lock in the same order.
            await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR UPDATE`;
            await tx.$queryRaw`SELECT "id" FROM "promo_codes" WHERE "id" = ${found.id} FOR UPDATE`;
            const promo = await this.assertUsable(
                tx,
                await tx.promoCode.findUnique({ where: { id: found.id } }),
                userId,
            );
            await tx.promoRedemption.create({
                data: { promoId: promo.id, userId },
            });
            if (promo.kind === PromoKind.TOKENS) {
                const user = await tx.user.update({
                    where: { id: userId },
                    data: { tokenLeft: { increment: promo.value! } },
                });
                return { promo, needsPlan: !user.isSubscriptionActive };
            }
            const { subscriptionEndsAt } =
                await this.users.activatePaidSubscriptionInTransaction(
                    tx,
                    userId,
                    promo.subscribeType!,
                    promo.subscribePlan!,
                );
            return { promo, subscriptionEndsAt };
        });
    }

    /** The discount this user entered, while it can still be used. */
    public async activeDiscount(userId: string): Promise<PromoCode | null> {
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { promo: true },
        });
        if (!user?.promo) return null;
        try {
            return await this.assertUsable(this.prisma, user.promo, userId);
        } catch (error) {
            if (error instanceof PromoError) return null;
            throw error;
        }
    }

    public async dropDiscount(userId: string): Promise<void> {
        await this.prisma.user.update({
            where: { id: userId },
            data: { promoId: null },
        });
    }

    private async assertUsable(
        db: Prisma.TransactionClient,
        promo: PromoCode | null,
        userId?: string,
    ): Promise<PromoCode> {
        if (!promo?.isActive) throw new PromoError('NOT_FOUND');
        if (promo.expiresAt && promo.expiresAt <= new Date())
            throw new PromoError('EXPIRED');
        if (userId) {
            const used = await db.promoRedemption.findUnique({
                where: { promoId_userId: { promoId: promo.id, userId } },
            });
            if (used) throw new PromoError('ALREADY_USED');
        }
        if (promo.maxUses !== null) {
            const uses = await db.promoRedemption.count({
                where: { promoId: promo.id },
            });
            if (uses >= promo.maxUses) throw new PromoError('USED_UP');
        }
        if (promo.kind === PromoKind.TARIFF && userId) {
            const user = await db.user.findUniqueOrThrow({
                where: { id: userId },
                select: { subscribeType: true, isSubscriptionActive: true },
            });
            // A paid period has one tariff: a lower one would replace it.
            if (
                user.isSubscriptionActive &&
                isPaidType(user.subscribeType) &&
                isPaidType(promo.subscribeType) &&
                PAID_TYPES.indexOf(promo.subscribeType) <
                    PAID_TYPES.indexOf(user.subscribeType)
            )
                throw new PromoError('LOWER_TARIFF');
        }
        return promo;
    }

    private assertCanGuess(guesser: string) {
        const miss = this.misses.get(guesser);
        if (miss && miss.until > Date.now() && miss.count >= TRIES)
            throw new PromoError('TOO_MANY_TRIES');
    }

    private countMiss(guesser: string) {
        const now = Date.now();
        for (const [key, miss] of this.misses)
            if (miss.until <= now) this.misses.delete(key);
        const miss = this.misses.get(guesser);
        if (miss) miss.count++;
        else
            this.misses.set(guesser, {
                count: 1,
                until: now + TRIES_WINDOW_MS,
            });
    }
}
