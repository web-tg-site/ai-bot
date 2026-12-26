import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma';
import { Prisma } from '@/generated/prisma/client';

@Injectable()
export class AdminAuditService {
    constructor(private readonly prisma: PrismaService) {}

    async record(params: {
        adminId: string;
        action: string;
        targetType?: string;
        targetId?: string;
        payload?: Record<string, unknown>;
    }) {
        await this.prisma.adminAuditLog.create({
            data: {
                adminId: params.adminId,
                action: params.action,
                targetType: params.targetType ?? null,
                targetId: params.targetId ?? null,
                payload: (params.payload ?? undefined) as
                    | Prisma.InputJsonValue
                    | undefined,
            },
        });
    }

    async list(params: { page: number; pageSize: number; targetId?: string }) {
        const where = params.targetId ? { targetId: params.targetId } : {};
        const [items, total] = await Promise.all([
            this.prisma.adminAuditLog.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip: (params.page - 1) * params.pageSize,
                take: params.pageSize,
                include: { admin: { select: { email: true, name: true } } },
            }),
            this.prisma.adminAuditLog.count({ where }),
        ]);
        return { items, total, page: params.page, pageSize: params.pageSize };
    }
}
