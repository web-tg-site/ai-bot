import type { Prisma } from '@/generated/prisma/client';

type PromoPayment = { userId: string; promoId: string | null };

/** Counts the discount as used. Call it after the user row is locked. */
export async function settlePromo(
    tx: Prisma.TransactionClient,
    { userId, promoId }: PromoPayment,
): Promise<void> {
    if (!promoId) return;
    // Money for an invoice issued earlier is accepted even over the limit.
    await tx.promoRedemption.createMany({
        data: [{ promoId, userId }],
        skipDuplicates: true,
    });
    await tx.user.updateMany({
        where: { id: userId, promoId },
        data: { promoId: null },
    });
}

/** False when the discount was spent on another invoice in the meantime. */
export async function promoStillPayable(
    db: Pick<Prisma.TransactionClient, 'promoCode'>,
    { userId, promoId }: PromoPayment,
): Promise<boolean> {
    if (!promoId) return true;
    const promo = await db.promoCode.findUnique({
        where: { id: promoId },
        select: {
            maxUses: true,
            _count: { select: { redemptions: true } },
            redemptions: { where: { userId }, select: { id: true } },
        },
    });
    if (!promo || promo.redemptions.length) return false;
    return promo.maxUses === null || promo._count.redemptions < promo.maxUses;
}
