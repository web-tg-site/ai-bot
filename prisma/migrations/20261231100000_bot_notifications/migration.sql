-- AlterTable
ALTER TABLE "users" ADD COLUMN "remindersOff" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "lastSpentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "bot_notifications" (
    "id" TEXT NOT NULL,
    "telegramId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bot_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bot_notifications_dedupeKey_key" ON "bot_notifications"("dedupeKey");

-- CreateIndex
CREATE INDEX "bot_notifications_telegramId_createdAt_idx" ON "bot_notifications"("telegramId", "createdAt");
