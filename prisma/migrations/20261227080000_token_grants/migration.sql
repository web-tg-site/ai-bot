-- Tokens of a paid period unlock month by month.
CREATE TABLE "token_grants" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "token_grants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "token_grants_userId_issuedAt_idx" ON "token_grants"("userId", "issuedAt");
CREATE INDEX "token_grants_issuedAt_dueAt_idx" ON "token_grants"("issuedAt", "dueAt");

ALTER TABLE "token_grants" ADD CONSTRAINT "token_grants_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Long subscriptions sold before this change keep the monthly amount they had.
INSERT INTO "token_grants" ("id", "userId", "amount", "dueAt")
SELECT gen_random_uuid()::text,
       u."id",
       CASE u."subscribeType"::text WHEN 'LITE' THEN 3713 WHEN 'PRO' THEN 7443 ELSE 14901 END,
       due
FROM "users" u
CROSS JOIN LATERAL generate_series(
    u."lastTokenIssueAt" + INTERVAL '30 days',
    u."subscriptionEndsAt" - INTERVAL '1 day',
    INTERVAL '30 days'
) AS due
WHERE u."isSubscriptionActive"
  AND u."subscribePlan"::text IN ('THREE_MONTHS', 'SIX_MONTHS', 'YEARLY')
  AND u."subscribeType"::text IN ('LITE', 'PRO', 'BUSINESS')
  AND u."lastTokenIssueAt" IS NOT NULL
  AND u."subscriptionEndsAt" > NOW();
