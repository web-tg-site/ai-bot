import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

const sha256 = (value: string) => createHash('sha256').update(value).digest();

/**
 * SWAY Hub key: `Authorization: Bearer <key>`. Only the SHA-256 of the key is
 * stored (HUB_API_KEY_SHA256, hex), so the key itself never sits on our side.
 */
@Injectable()
export class HubGuard implements CanActivate {
    constructor(private readonly config: ConfigService) {}

    canActivate(context: ExecutionContext): boolean {
        const stored = (this.config.get<string>('HUB_API_KEY_SHA256') ?? '')
            .trim()
            .toLowerCase();
        const header = context.switchToHttp().getRequest<Request>()
            .headers.authorization;
        const key = header?.startsWith('Bearer ')
            ? header.slice('Bearer '.length).trim()
            : '';
        if (!/^[0-9a-f]{64}$/.test(stored) || !key) {
            throw new UnauthorizedException({ error: 'Unauthorized' });
        }
        if (!timingSafeEqual(sha256(key), Buffer.from(stored, 'hex'))) {
            throw new UnauthorizedException({ error: 'Unauthorized' });
        }
        return true;
    }
}
