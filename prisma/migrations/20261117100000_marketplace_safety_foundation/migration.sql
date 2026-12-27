-- Offline-reviewed, additive marketplace safety migration.
-- Do not apply until the read-only backfill preflight has been reviewed on an
-- independently verified isolated database.

ALTER TABLE "Order"
  ADD COLUMN "deliveredAtSource" TEXT,
  ADD COLUMN "deliveryProviderEventId" TEXT;

ALTER TABLE "ShippingConfig"
  ALTER COLUMN "freeThreshold" DROP NOT NULL,
  ALTER COLUMN "freeThreshold" DROP DEFAULT;

CREATE TYPE "ShippingPolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUPERSEDED', 'REJECTED');

CREATE TABLE "ShippingPolicy" (
  "id" TEXT NOT NULL,
  "policyKey" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "ShippingPolicyStatus" NOT NULL DEFAULT 'DRAFT',
  "vendorId" TEXT,
  "createdByUserId" TEXT,
  "approvedByUserId" TEXT,
  "effectiveAt" TIMESTAMP(3),
  "source" TEXT NOT NULL DEFAULT 'ADMIN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShippingPolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ShippingPolicy_distinct_actors_check"
    CHECK (
      "createdByUserId" IS NULL
      OR "approvedByUserId" IS NULL
      OR "createdByUserId" <> "approvedByUserId"
    )
);

CREATE TABLE "ShippingPolicyRule" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "regionCode" TEXT NOT NULL,
  "freeShippingThreshold" DECIMAL(10,2),
  "standardFee" DECIMAL(10,2),
  "expressFee" DECIMAL(10,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShippingPolicyRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShippingPolicy_policyKey_version_key"
  ON "ShippingPolicy"("policyKey", "version");
CREATE UNIQUE INDEX "ShippingPolicy_active_scope_key"
  ON "ShippingPolicy" (
    (CASE WHEN "vendorId" IS NULL THEN 'GLOBAL' ELSE 'VENDOR:' || "vendorId" END)
  )
  WHERE "status" = 'ACTIVE';
CREATE INDEX "ShippingPolicy_vendorId_status_effectiveAt_idx"
  ON "ShippingPolicy"("vendorId", "status", "effectiveAt");
CREATE UNIQUE INDEX "ShippingPolicyRule_policyId_regionCode_key"
  ON "ShippingPolicyRule"("policyId", "regionCode");
CREATE INDEX "ShippingPolicyRule_regionCode_idx"
  ON "ShippingPolicyRule"("regionCode");

ALTER TABLE "ShippingPolicy"
  ADD CONSTRAINT "ShippingPolicy_vendorId_fkey"
  FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShippingPolicy"
  ADD CONSTRAINT "ShippingPolicy_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShippingPolicy"
  ADD CONSTRAINT "ShippingPolicy_approvedByUserId_fkey"
  FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShippingPolicyRule"
  ADD CONSTRAINT "ShippingPolicyRule_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "ShippingPolicy"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "OrderItem"
    WHERE ("vendorId" IS NULL) <> ("vendorOrderId" IS NULL)
  ) THEN
    RAISE EXCEPTION 'Partially attributed OrderItems require manual review before marketplace backfill.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM "VendorOrder" vo
    LEFT JOIN "Order" o ON o."id" = vo."orderId"
    WHERE o."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'Orphan VendorOrders require manual review before marketplace backfill.';
  END IF;
END $$;

INSERT INTO "Vendor" (
  "id", "kind", "status", "displayName", "publicSlug", "createdAt", "updatedAt"
)
VALUES (
  'uvs-prime-internal', 'INTERNAL', 'ACTIVE', 'UVS Prime Internal Vendor',
  'uvs-prime-internal', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Vendor"
    WHERE "id" = 'uvs-prime-internal'
      AND "kind" = 'INTERNAL'
      AND "displayName" = 'UVS Prime Internal Vendor'
      AND "status" = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'The reserved internal vendor id is already used by a different vendor.';
  END IF;
END $$;

UPDATE "Product"
SET "vendorId" = 'uvs-prime-internal'
WHERE "vendorId" IS NULL;

INSERT INTO "ShippingPolicy" (
  "id", "policyKey", "version", "status", "vendorId", "createdByUserId",
  "approvedByUserId", "effectiveAt", "source", "createdAt", "updatedAt"
)
VALUES (
  'uvs-global-shipping-policy-v1', 'GLOBAL', 1, 'ACTIVE', NULL, NULL, NULL,
  CURRENT_TIMESTAMP, 'SYSTEM_MIGRATION', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
);

INSERT INTO "ShippingPolicyRule" (
  "id", "policyId", "regionCode", "freeShippingThreshold", "standardFee", "expressFee"
)
VALUES (
  'uvs-global-shipping-rule-tn-v1', 'uvs-global-shipping-policy-v1', 'TN',
  899.00, NULL, NULL
);

INSERT INTO "ShippingPolicyRule" (
  "id", "policyId", "regionCode", "freeShippingThreshold", "standardFee", "expressFee"
)
VALUES (
  'uvs-global-shipping-rule-in-v1', 'uvs-global-shipping-policy-v1', 'IN:*',
  1499.00, NULL, NULL
);

INSERT INTO "VendorOrder" (
  "id", "orderId", "vendorId", "status", "commissionAmount", "gstOnCommission",
  "netPayoutAmount", "payoutEligibleAt", "createdAt", "updatedAt"
)
SELECT
  'uvs-platform-backfill:' || o."id",
  o."id",
  'uvs-prime-internal',
  CASE
    WHEN o."status" = 'cancelled' THEN 'CANCELLED'
    WHEN o."status" = 'delivered' THEN 'DELIVERED'
    ELSE 'PENDING'
  END,
  NULL,
  NULL,
  NULL,
  NULL,
  o."createdAt",
  o."updatedAt"
FROM "Order" o
WHERE EXISTS (
  SELECT 1 FROM "OrderItem" oi
  WHERE oi."orderId" = o."id"
    AND oi."vendorId" IS NULL
    AND oi."vendorOrderId" IS NULL
)
ON CONFLICT ("orderId", "vendorId") DO NOTHING;

UPDATE "OrderItem" oi
SET
  "vendorId" = 'uvs-prime-internal',
  "vendorOrderId" = vo."id",
  "sellerNameSnapshot" = 'UVS Prime Internal Vendor',
  "sellerSlugSnapshot" = 'uvs-prime-internal'
FROM "VendorOrder" vo
WHERE oi."orderId" = vo."orderId"
  AND vo."vendorId" = 'uvs-prime-internal'
  AND oi."vendorId" IS NULL
  AND oi."vendorOrderId" IS NULL;

UPDATE "VendorOrder"
SET "payoutEligibleAt" = NULL
WHERE "payoutEligibleAt" IS NOT NULL;

CREATE FUNCTION "protect_vendor_order_financial_snapshot"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'VendorOrder financial history cannot be deleted.';
  END IF;

  IF OLD."orderId" IS DISTINCT FROM NEW."orderId"
    OR OLD."vendorId" IS DISTINCT FROM NEW."vendorId"
    OR OLD."commissionAmount" IS DISTINCT FROM NEW."commissionAmount"
    OR OLD."gstOnCommission" IS DISTINCT FROM NEW."gstOnCommission"
    OR OLD."netPayoutAmount" IS DISTINCT FROM NEW."netPayoutAmount"
    OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt"
    OR (OLD."payoutId" IS NOT NULL AND OLD."payoutId" IS DISTINCT FROM NEW."payoutId") THEN
    RAISE EXCEPTION 'VendorOrder ownership and financial snapshots are immutable.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "VendorOrder_financial_snapshot_immutable"
BEFORE UPDATE OR DELETE ON "VendorOrder"
FOR EACH ROW EXECUTE FUNCTION "protect_vendor_order_financial_snapshot"();
