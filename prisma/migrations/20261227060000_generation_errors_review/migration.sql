-- rawError: the provider's own text, shown only in the CRM.
-- errorResolvedAt: a reviewed failure, left out of CRM lists and counters.
ALTER TABLE "ai_generation_jobs" ADD COLUMN "rawError" TEXT,
ADD COLUMN "errorResolvedAt" TIMESTAMP(3);

-- Failures up to this release were reviewed by hand.
UPDATE "ai_generation_jobs" SET "errorResolvedAt" = NOW() WHERE "status" = 'FAILED';
