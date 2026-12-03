/**
 * Выдаёт базовый тариф (LITE) на один месяц (30 дней).
 *
 * Railway:
 *   railway run npm run give_basic_sub_month
 *
 * Другой пользователь:
 *   railway run npm run give_basic_sub_month -- 123456789
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DEFAULT_TELEGRAM_ID = '1687249502';
const SUBSCRIBE_TYPE = 'LITE';
const SUBSCRIBE_PLAN = 'MONTHLY';
const TOKENS = 3713;
const DURATION_DAYS = 30;

function loadEnv() {
    const envPath = resolve(__dirname, '../.env');

    try {
        const envContent = readFileSync(envPath, 'utf8');
        for (const line of envContent.split(/\r?\n/)) {
            const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
            if (!match) continue;

            const [, key, rawValue] = match;
            let value = rawValue.trim();
            if (
                (value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'"))
            ) {
                value = value.slice(1, -1);
            }

            process.env[key] ??= value;
        }
    } catch {
        // В Railway DATABASE_URL уже находится в переменных окружения.
    }
}

function getTelegramId() {
    const telegramId = process.argv[2] ?? DEFAULT_TELEGRAM_ID;
    if (!/^\d+$/.test(telegramId)) {
        throw new Error('Telegram ID должен состоять только из цифр');
    }
    return telegramId;
}

async function main() {
    loadEnv();

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is not set');

    const telegramId = getTelegramId();
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();

    try {
        await client.query('BEGIN');

        const { rows } = await client.query(
            `
            SELECT
                id,
                "telegramId",
                "telegramUsername",
                "subscribeType",
                "subscriptionStartsAt",
                "subscriptionEndsAt",
                "isSubscriptionActive"
            FROM users
            WHERE "telegramId" = $1
            FOR UPDATE
            `,
            [telegramId],
        );

        const user = rows[0];
        if (!user) {
            throw new Error(
                `Пользователь с Telegram ID ${telegramId} не найден`,
            );
        }

        const now = new Date();
        const hasActiveSubscription =
            user.isSubscriptionActive &&
            user.subscriptionEndsAt &&
            new Date(user.subscriptionEndsAt) > now;

        const subscriptionEndsAt = new Date(
            hasActiveSubscription ? user.subscriptionEndsAt : now,
        );
        subscriptionEndsAt.setDate(
            subscriptionEndsAt.getDate() + DURATION_DAYS,
        );

        const { rows: updatedRows } = await client.query(
            `
            UPDATE users
            SET
                "subscribeType" = $2,
                "subscribePlan" = $3,
                "subscriptionStartsAt" = $4,
                "subscriptionEndsAt" = $5,
                "isSubscriptionActive" = true,
                "lastSubscriptionType" = $6,
                "tokenLeft" = $7,
                "lastTokenIssueAt" = $8,
                "updatedAt" = $8
            WHERE id = $1
            RETURNING
                "telegramId",
                "telegramUsername",
                "subscribeType",
                "subscribePlan",
                "tokenLeft",
                "subscriptionStartsAt",
                "subscriptionEndsAt"
            `,
            [
                user.id,
                SUBSCRIBE_TYPE,
                SUBSCRIBE_PLAN,
                hasActiveSubscription
                    ? (user.subscriptionStartsAt ?? now)
                    : now,
                subscriptionEndsAt,
                user.subscribeType,
                TOKENS,
                now,
            ],
        );

        await client.query('COMMIT');

        const result = updatedRows[0];
        console.log('Готово: базовый тариф на месяц выдан.');
        console.log(
            [
                `user: ${result.telegramUsername ? `@${result.telegramUsername}` : 'без username'}`,
                `telegramId: ${result.telegramId}`,
                `plan: ${result.subscribeType} / ${result.subscribePlan}`,
                `tokens: ${result.tokenLeft}`,
                `startsAt: ${new Date(result.subscriptionStartsAt).toISOString()}`,
                `endsAt: ${new Date(result.subscriptionEndsAt).toISOString()}`,
            ].join('\n'),
        );
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        await client.end();
    }
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Ошибка: ${message}`);
    process.exitCode = 1;
});
