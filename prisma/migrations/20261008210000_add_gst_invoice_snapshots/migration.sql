ALTER TABLE "Product"
  ADD COLUMN "gstRate" INTEGER;

ALTER TABLE "OrderItem"
  ADD COLUMN "gstRate" INTEGER,
  ADD COLUMN "taxableValue" DECIMAL(10, 2),
  ADD COLUMN "gstAmount" DECIMAL(10, 2);
