ALTER TABLE "Category"
ADD COLUMN "displayType" TEXT NOT NULL DEFAULT 'default';

ALTER TABLE "ProductTaxonomy"
ADD COLUMN "image" TEXT;
