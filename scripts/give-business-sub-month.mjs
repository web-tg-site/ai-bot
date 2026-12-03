import pg from 'pg';

const usernames = ['ydsmirnyagin', 'evantekb'];
const tokens = 14901;
const durationDays = 30;

async function main() {
    const args = process.argv.slice(2);
    const apply = args.length === 1 && args[0] === '--apply';
    if (args.length && !apply) {
        throw new Error('Допустимый аргумент: --apply');
    }

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL не задан');

    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();

    try {
        await client.query('BEGIN');
        const { rows } = await client.query(
            `
            SELECT id, "telegramId", "telegramUsername", "subscribeType",
                   "isSubscriptionActive", "subscriptionStartsAt", "subscriptionEndsAt"
            FROM users
            WHERE lower("telegramUsername") = ANY($1::text[])
            ORDER BY id
            FOR UPDATE
            `,
            [usernames],
        );

        const now = new Date();
        const grants = usernames.map((username) => {
            const matches = rows.filter(
                (user) => user.telegramUsername.toLowerCase() === username,
            );
            if (matches.length !== 1) {
                throw new Error(
                    `Для @${username} найдено записей: ${matches.length}. Ожидалась одна.`,
                );
            }

            const [user] = matches;
            const active =
                user.isSubscriptionActive && user.subscriptionEndsAt > now;
            const startsAt = active ? (user.subscriptionStartsAt ?? now) : now;
            const endsAt = new Date(active ? user.subscriptionEndsAt : now);
            endsAt.setUTCDate(endsAt.getUTCDate() + durationDays);
            return { user, startsAt, endsAt };
        });

        if (apply) {
            for (const { user, startsAt, endsAt } of grants) {
                await client.query(
                    `
                    UPDATE users
                    SET "lastSubscriptionType" = "subscribeType",
                        "subscribeType" = 'BUSINESS',
                        "subscribePlan" = 'MONTHLY',
                        "subscriptionStartsAt" = $2,
                        "subscriptionEndsAt" = $3,
                        "isSubscriptionActive" = true,
                        "tokenLeft" = $4,
                        "lastTokenIssueAt" = $5,
                        "updatedAt" = $5
                    WHERE id = $1
                    `,
                    [user.id, startsAt, endsAt, tokens, now],
                );
            }
        }

        await client.query('COMMIT');
        console.log(
            apply
                ? 'Тариф выдан обоим пользователям.'
                : 'Предпросмотр. База не изменена.',
        );
        for (const { user, endsAt } of grants) {
            console.log(
                `@${user.telegramUsername} (${user.telegramId}): ${user.subscribeType} → BUSINESS / MONTHLY, ${tokens} токенов, до ${endsAt.toISOString()}`,
            );
        }
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        await client.end();
    }
}

main().catch((error) => {
    console.error(`Ошибка: ${error.message}`);
    process.exitCode = 1;
});
