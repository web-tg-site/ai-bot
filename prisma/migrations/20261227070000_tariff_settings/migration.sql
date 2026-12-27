-- One row with the whole tariff config. No row means the defaults from code.
CREATE TABLE "tariff_settings" (
    "id" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tariff_settings_pkey" PRIMARY KEY ("id")
);
