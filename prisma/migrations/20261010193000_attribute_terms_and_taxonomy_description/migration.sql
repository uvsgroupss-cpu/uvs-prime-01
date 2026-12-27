ALTER TABLE "ProductAttribute"
ADD COLUMN "orderBy" TEXT NOT NULL DEFAULT 'Custom ordering',
ADD COLUMN "enableArchives" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "shapeStyle" TEXT NOT NULL DEFAULT 'Global';

ALTER TABLE "ProductTaxonomy"
ADD COLUMN "description" TEXT,
ADD COLUMN "displayType" TEXT NOT NULL DEFAULT 'default';
