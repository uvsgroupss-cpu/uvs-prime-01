CREATE TYPE "ProductType" AS ENUM ('simple', 'variable');
CREATE TYPE "ProductStatus" AS ENUM ('draft', 'published', 'archived');

ALTER TABLE "Product"
  ADD COLUMN "productType" "ProductType" NOT NULL DEFAULT 'simple',
  ADD COLUMN "status" "ProductStatus" NOT NULL DEFAULT 'published',
  ADD COLUMN "shortDescription" TEXT,
  ADD COLUMN "gallery" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "seoTitle" TEXT,
  ADD COLUMN "seoDescription" TEXT,
  ADD COLUMN "variationAttributes" JSONB NOT NULL DEFAULT '[]';

UPDATE "Product"
SET "status" = CASE WHEN "isActive" THEN 'published'::"ProductStatus" ELSE 'archived'::"ProductStatus" END;

CREATE TABLE "ProductAttribute" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "values" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductAttribute_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductAttribute_name_key" ON "ProductAttribute"("name");
CREATE UNIQUE INDEX "ProductAttribute_slug_key" ON "ProductAttribute"("slug");

CREATE TABLE "ProductVariant" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "sku" TEXT NOT NULL,
  "combinationKey" TEXT NOT NULL,
  "attributes" JSONB NOT NULL,
  "price" DECIMAL(10,2) NOT NULL,
  "originalPrice" DECIMAL(10,2),
  "stock" INTEGER NOT NULL DEFAULT 0,
  "weight" DECIMAL(10,3),
  "length" DECIMAL(10,2),
  "breadth" DECIMAL(10,2),
  "height" DECIMAL(10,2),
  "image" TEXT,
  "gallery" JSONB NOT NULL DEFAULT '[]',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductVariant_price_check" CHECK ("price" >= 0),
  CONSTRAINT "ProductVariant_originalPrice_check" CHECK ("originalPrice" IS NULL OR "originalPrice" >= "price"),
  CONSTRAINT "ProductVariant_stock_check" CHECK ("stock" >= 0),
  CONSTRAINT "ProductVariant_weight_check" CHECK ("weight" IS NULL OR "weight" >= 0),
  CONSTRAINT "ProductVariant_length_check" CHECK ("length" IS NULL OR "length" >= 0),
  CONSTRAINT "ProductVariant_breadth_check" CHECK ("breadth" IS NULL OR "breadth" >= 0),
  CONSTRAINT "ProductVariant_height_check" CHECK ("height" IS NULL OR "height" >= 0)
);
CREATE UNIQUE INDEX "ProductVariant_sku_key" ON "ProductVariant"("sku");
CREATE UNIQUE INDEX "ProductVariant_productId_id_key" ON "ProductVariant"("productId", "id");
CREATE UNIQUE INDEX "ProductVariant_productId_combinationKey_key" ON "ProductVariant"("productId", "combinationKey");
CREATE INDEX "ProductVariant_productId_isActive_stock_idx" ON "ProductVariant"("productId", "isActive", "stock");

DROP INDEX "CartItem_cartId_productId_key";

ALTER TABLE "CartItem"
  ADD COLUMN "variantId" TEXT,
  ADD CONSTRAINT "CartItem_productId_variantId_fkey" FOREIGN KEY ("productId", "variantId") REFERENCES "ProductVariant"("productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "CartItem_cartId_productId_simple_key" ON "CartItem"("cartId", "productId") WHERE "variantId" IS NULL;
CREATE UNIQUE INDEX "CartItem_cartId_variantId_key" ON "CartItem"("cartId", "variantId") WHERE "variantId" IS NOT NULL;
CREATE INDEX "CartItem_variantId_idx" ON "CartItem"("variantId");
CREATE INDEX "CartItem_cartId_productId_idx" ON "CartItem"("cartId", "productId");

ALTER TABLE "OrderItem"
  ADD COLUMN "variantId" TEXT,
  ADD COLUMN "sku" TEXT,
  ADD COLUMN "variantAttributes" JSONB,
  ADD CONSTRAINT "OrderItem_productId_variantId_fkey" FOREIGN KEY ("productId", "variantId") REFERENCES "ProductVariant"("productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "OrderItem_variantId_idx" ON "OrderItem"("variantId");

CREATE INDEX "Product_productType_status_isActive_idx" ON "Product"("productType", "status", "isActive");
