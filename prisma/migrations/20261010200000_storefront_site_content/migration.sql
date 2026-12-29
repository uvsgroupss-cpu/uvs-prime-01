ALTER TABLE "StoreConfig"
ADD COLUMN "siteContent" JSONB NOT NULL DEFAULT '{}'::jsonb;
