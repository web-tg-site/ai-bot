import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
    SetMetadata,
    UnauthorizedException,
    createParamDecorator,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { AdminRole } from '@/generated/prisma/enums';
import { AdminAuthService, type AdminSession } from './admin-auth.service';

export const ADMIN_ROLES_KEY = 'adminRoles';
/** Restrict an endpoint to some roles. Without it any active admin passes. */
export const AdminRoles = (...roles: AdminRole[]) =>
    SetMetadata(ADMIN_ROLES_KEY, roles);

export const ADMIN_PUBLIC_KEY = 'adminPublic';
/** Login endpoints: site secret still required, admin session not. */
export const AdminPublic = () => SetMetadata(ADMIN_PUBLIC_KEY, true);

type AdminRequest = Request & { admin?: AdminSession };

export const CurrentAdmin = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext) =>
        ctx.switchToHttp().getRequest<AdminRequest>().admin,
);

function sameSecret(a: string, b: string): boolean {
    const left = createHash('sha256').update(a).digest();
    const right = createHash('sha256').update(b).digest();
    return timingSafeEqual(left, right);
}

/**
 * Admin API is reachable only through the Endora site server: every call must
 * carry the shared site secret, plus an admin session token unless public.
 */
@Injectable()
export class AdminGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
        private readonly configService: ConfigService,
        private readonly auth: AdminAuthService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest<AdminRequest>();

        const siteSecret = this.configService.get<string>(
            'WEBSITE_CHECKOUT_SECRET',
        );
        const provided = request.headers['x-endora-site-secret'];
        if (
            !siteSecret ||
            typeof provided !== 'string' ||
            !sameSecret(provided, siteSecret)
        ) {
            throw new UnauthorizedException({ error: 'Forbidden' });
        }

        const targets = [context.getHandler(), context.getClass()];
        if (
            this.reflector.getAllAndOverride<boolean>(ADMIN_PUBLIC_KEY, targets)
        ) {
            return true;
        }

        const header = request.headers.authorization;
        const token = header?.startsWith('Bearer ')
            ? header.slice('Bearer '.length).trim()
            : '';
        if (!token) {
            throw new UnauthorizedException({ error: 'Нужно войти' });
        }
        request.admin = await this.auth.authenticate(token);
        const renewed = this.auth.renew(token, request.admin);
        if (renewed) {
            context
                .switchToHttp()
                .getResponse<Response>()
                .setHeader('x-endora-session', renewed);
        }

        const roles = this.reflector.getAllAndOverride<AdminRole[]>(
            ADMIN_ROLES_KEY,
            targets,
        );
        if (roles?.length && !roles.includes(request.admin.role)) {
            throw new ForbiddenException({ error: 'Недостаточно прав' });
        }
        return true;
    }
}
