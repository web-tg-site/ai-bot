-- CreateTable
CREATE TABLE "site_traffic_days" (
    "day" TEXT NOT NULL,
    "visitors" INTEGER NOT NULL DEFAULT 0,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "pageViews" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_traffic_days_pkey" PRIMARY KEY ("day")
);

-- CreateTable
CREATE TABLE "site_visitors" (
    "day" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "pageViews" INTEGER NOT NULL DEFAULT 1,
    "newVisit" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "site_visitors_pkey" PRIMARY KEY ("day","hash")
);

-- CreateTable
CREATE TABLE "site_salts" (
    "day" TEXT NOT NULL,
    "salt" TEXT NOT NULL,

    CONSTRAINT "site_salts_pkey" PRIMARY KEY ("day")
);
