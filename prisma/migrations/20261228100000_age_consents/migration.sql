CREATE TYPE "AgeCheckSource" AS ENUM ('MINI_APP', 'BOT');

CREATE TABLE "age_consents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "telegramId" TEXT NOT NULL,
    "birthDate" DATE NOT NULL,
    "isAdult" BOOLEAN NOT NULL,
    "termsVersion" TEXT NOT NULL,
    "source" "AgeCheckSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "age_consents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "age_consents_userId_key" ON "age_consents"("userId");
CREATE INDEX "age_consents_createdAt_idx" ON "age_consents"("createdAt");

ALTER TABLE "age_consents" ADD CONSTRAINT "age_consents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
