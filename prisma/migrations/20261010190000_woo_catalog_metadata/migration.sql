ALTER TABLE "Category"
ADD COLUMN "description" TEXT;

ALTER TABLE "Product"
ADD COLUMN "commerceMetadata" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "ProductVariant"
ADD COLUMN "commerceMetadata" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "ProductAttribute"
ADD COLUMN "type" TEXT NOT NULL DEFAULT 'select',
ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "ProductTaxonomy" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductTaxonomy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductTaxonomy_kind_slug_key"
ON "ProductTaxonomy"("kind", "slug");

CREATE INDEX "ProductTaxonomy_kind_name_idx"
ON "ProductTaxonomy"("kind", "name");
