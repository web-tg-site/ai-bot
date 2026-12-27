import {
    ForbiddenException,
    ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';

/** Lets in only the Endora site, which signs its calls with a shared secret. */
export function assertSiteSecret(
    config: ConfigService,
    authorization: string | undefined,
): void {
    const secret = config.get<string>('WEBSITE_CHECKOUT_SECRET');
    if (!secret) throw new ServiceUnavailableException();
    const expected = Buffer.from('Bearer ' + secret);
    const actual = Buffer.from(authorization ?? '');
    if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
    ) {
        throw new ForbiddenException();
    }
}
