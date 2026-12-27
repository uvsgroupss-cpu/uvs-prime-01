CREATE TYPE "StockMovementReason" AS ENUM (
  'opening_balance',
  'initial_stock',
  'order_reservation',
  'reservation_release',
  'manual_adjustment'
);

ALTER TABLE "Order"
  ADD COLUMN "stockReservationId" TEXT;
UPDATE "Order"
SET "stockReservationId" = 'legacy:' || md5("id" || clock_timestamp()::text || random()::text)
WHERE "stockReserved" = true;
CREATE UNIQUE INDEX "Order_stockReservationId_key" ON "Order"("stockReservationId");

ALTER TABLE "PaymentAttempt"
  ADD COLUMN "stockReservationId" TEXT;
WITH active_attempts AS (
  SELECT
    "id",
    "orderId",
    ROW_NUMBER() OVER (PARTITION BY "orderId" ORDER BY "createdAt" DESC, "id" DESC) AS attempt_rank
  FROM "PaymentAttempt"
  WHERE "status" IN ('created', 'processing')
)
UPDATE "PaymentAttempt" AS attempt
SET "stockReservationId" = "Order"."stockReservationId"
FROM active_attempts
JOIN "Order" ON "Order"."id" = active_attempts."orderId"
WHERE attempt."id" = active_attempts."id"
  AND active_attempts.attempt_rank = 1
  AND "Order"."stockReserved" = true;
CREATE INDEX "PaymentAttempt_stockReservationId_idx" ON "PaymentAttempt"("stockReservationId");

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_stock_nonnegative_check" CHECK ("stock" >= 0) NOT VALID;

CREATE UNIQUE INDEX "OrderItem_orderId_id_key" ON "OrderItem"("orderId", "id");

CREATE TABLE "StockMovement" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "orderId" TEXT,
  "orderItemId" TEXT,
  "actorId" TEXT,
  "quantityBefore" INTEGER NOT NULL,
  "quantityDelta" INTEGER NOT NULL,
  "quantityAfter" INTEGER NOT NULL,
  "reason" "StockMovementReason" NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockMovement_quantity_after_check"
    CHECK ("quantityAfter"::BIGINT = "quantityBefore"::BIGINT + "quantityDelta"::BIGINT),
  CONSTRAINT "StockMovement_nonnegative_stock_check"
    CHECK ("quantityBefore" >= 0 AND "quantityAfter" >= 0),
  CONSTRAINT "StockMovement_baseline_check"
    CHECK ("reason" <> 'opening_balance' OR "quantityBefore" = 0),
  CONSTRAINT "StockMovement_initial_stock_check"
    CHECK ("reason" <> 'initial_stock' OR "quantityBefore" = 0),
  CONSTRAINT "StockMovement_delta_check"
    CHECK ("reason" = 'opening_balance' OR "quantityDelta" <> 0),
  CONSTRAINT "StockMovement_reason_delta_check"
    CHECK (
      ("reason" = 'opening_balance' AND "quantityDelta" >= 0)
      OR ("reason" = 'initial_stock' AND "quantityDelta" > 0)
      OR ("reason" = 'order_reservation' AND "quantityDelta" < 0)
      OR ("reason" = 'reservation_release' AND "quantityDelta" > 0)
      OR ("reason" = 'manual_adjustment' AND "quantityDelta" <> 0)
    ),
  CONSTRAINT "StockMovement_order_reference_check"
    CHECK (
      ("orderId" IS NULL AND "orderItemId" IS NULL)
      OR ("orderId" IS NOT NULL AND "orderItemId" IS NOT NULL)
    ),
  CONSTRAINT "StockMovement_order_reason_check"
    CHECK (
      ("reason" IN ('order_reservation', 'reservation_release') AND "orderId" IS NOT NULL)
      OR ("reason" IN ('opening_balance', 'initial_stock', 'manual_adjustment'))
    ),
  CONSTRAINT "StockMovement_manual_actor_check"
    CHECK ("reason" <> 'manual_adjustment' OR "actorId" IS NOT NULL),
  CONSTRAINT "StockMovement_product_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_variant_fkey"
    FOREIGN KEY ("productId", "variantId") REFERENCES "ProductVariant"("productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_order_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_order_item_fkey"
    FOREIGN KEY ("orderId", "orderItemId") REFERENCES "OrderItem"("orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_actor_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "StockMovement_idempotencyKey_key" ON "StockMovement"("idempotencyKey");
CREATE INDEX "StockMovement_productId_createdAt_idx" ON "StockMovement"("productId", "createdAt");
CREATE INDEX "StockMovement_variantId_createdAt_idx" ON "StockMovement"("variantId", "createdAt");
CREATE INDEX "StockMovement_orderId_createdAt_idx" ON "StockMovement"("orderId", "createdAt");
CREATE INDEX "StockMovement_orderItemId_createdAt_idx" ON "StockMovement"("orderItemId", "createdAt");
CREATE INDEX "StockMovement_actorId_createdAt_idx" ON "StockMovement"("actorId", "createdAt");

CREATE FUNCTION reject_stock_movement_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'StockMovement records are append-only';
END;
$$;

CREATE TRIGGER "StockMovement_no_update_delete"
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION reject_stock_movement_mutation();

CREATE TRIGGER "StockMovement_no_truncate"
  BEFORE TRUNCATE ON "StockMovement"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_stock_movement_mutation();
