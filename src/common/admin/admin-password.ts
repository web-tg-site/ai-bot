import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (
    password: string,
    salt: Buffer,
    keylen: number,
    options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const N = 16384;
const R = 8;
const P = 1;
const KEY_LEN = 32;
const MAXMEM = 64 * 1024 * 1024;

/** Format: scrypt$N$r$p$salt$hash, salt and hash in base64url. */
export async function hashAdminPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const hash = await scrypt(password, salt, KEY_LEN, {
        N,
        r: R,
        p: P,
        maxmem: MAXMEM,
    });
    return [
        'scrypt',
        N,
        R,
        P,
        salt.toString('base64url'),
        hash.toString('base64url'),
    ].join('$');
}

export async function verifyAdminPassword(
    password: string,
    stored: string,
): Promise<boolean> {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, n, r, p, saltB64, hashB64] = parts;
    const expected = Buffer.from(hashB64, 'base64url');
    if (expected.length !== KEY_LEN) return false;
    const actual = await scrypt(
        password,
        Buffer.from(saltB64, 'base64url'),
        KEY_LEN,
        {
            N: Number(n),
            r: Number(r),
            p: Number(p),
            maxmem: MAXMEM,
        },
    );
    return timingSafeEqual(actual, expected);
}
