CREATE TABLE "StoreConfig" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "storeName" TEXT NOT NULL DEFAULT 'UVS Prime',
  "tagline" TEXT NOT NULL DEFAULT 'Thoughtful finds for everyday living',
  "logoUrl" TEXT,
  "faviconUrl" TEXT,
  "supportEmail" TEXT DEFAULT 'support@uvsprime.com',
  "supportPhone" TEXT DEFAULT '+91 98765 43210',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StoreConfig_pkey" PRIMARY KEY ("id")
);

INSERT INTO "StoreConfig" ("id", "storeName", "tagline", "updatedAt")
VALUES ('default', 'UVS Prime', 'Thoughtful finds for everyday living', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

