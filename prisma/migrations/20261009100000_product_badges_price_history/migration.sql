ALTER TABLE "Product"
ADD COLUMN "badgeEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ProductPriceHistory" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductPriceHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductPriceHistory_productId_recordedAt_idx"
ON "ProductPriceHistory"("productId", "recordedAt");

ALTER TABLE "ProductPriceHistory"
ADD CONSTRAINT "ProductPriceHistory_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ProductPriceHistory" ("id", "productId", "price", "recordedAt")
SELECT 'baseline-' || "id", "id", "price", CURRENT_TIMESTAMP
FROM "Product";
