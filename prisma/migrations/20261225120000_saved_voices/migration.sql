-- CreateTable
CREATE TABLE "saved_voices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'elevenlabs',
    "voiceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_voices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "saved_voices_userId_provider_voiceId_key" ON "saved_voices"("userId", "provider", "voiceId");

-- CreateIndex
CREATE INDEX "saved_voices_userId_createdAt_idx" ON "saved_voices"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "saved_voices" ADD CONSTRAINT "saved_voices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
