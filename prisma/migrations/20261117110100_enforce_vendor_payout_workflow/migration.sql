ALTER TABLE "VendorPayout"
  ADD COLUMN "preparedByUserId" TEXT,
  ADD COLUMN "preparedAt" TIMESTAMP(3),
  ADD COLUMN "approvedByUserId" TEXT,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "paidByUserId" TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "VendorOrder" vo
    JOIN "VendorPayout" vp ON vp."id" = vo."payoutId"
    WHERE vo."vendorId" <> vp."vendorId"
  ) THEN
    RAISE EXCEPTION 'Vendor payout assignments with mismatched ownership require manual review.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "VendorPayout"
    WHERE "referenceNumber" IS NOT NULL
    GROUP BY "referenceNumber"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate vendor payout references require manual review.';
  END IF;
END $$;

ALTER TABLE "VendorPayout"
  ADD CONSTRAINT "VendorPayout_preparedByUserId_fkey"
    FOREIGN KEY ("preparedByUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "VendorPayout_approvedByUserId_fkey"
    FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "VendorPayout_paidByUserId_fkey"
    FOREIGN KEY ("paidByUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "VendorPayout_actor_separation_check"
    CHECK (
      ("preparedByUserId" IS NULL OR "approvedByUserId" IS NULL OR "preparedByUserId" <> "approvedByUserId")
      AND ("approvedByUserId" IS NULL OR "paidByUserId" IS NULL OR "approvedByUserId" <> "paidByUserId")
    ) NOT VALID,
  ADD CONSTRAINT "VendorPayout_status_fields_check"
    CHECK (
      (
        "status" = 'PENDING'
        AND "preparedByUserId" IS NOT NULL
        AND "preparedAt" IS NOT NULL
        AND "approvedByUserId" IS NULL
        AND "approvedAt" IS NULL
        AND "paidByUserId" IS NULL
        AND "referenceNumber" IS NULL
        AND "paidAt" IS NULL
      )
      OR (
        "status" = 'APPROVED'
        AND "preparedByUserId" IS NOT NULL
        AND "preparedAt" IS NOT NULL
        AND "approvedByUserId" IS NOT NULL
        AND "approvedAt" IS NOT NULL
        AND "paidByUserId" IS NULL
        AND "referenceNumber" IS NULL
        AND "paidAt" IS NULL
      )
      OR (
        "status" = 'PAID'
        AND "preparedByUserId" IS NOT NULL
        AND "preparedAt" IS NOT NULL
        AND "approvedByUserId" IS NOT NULL
        AND "approvedAt" IS NOT NULL
        AND "paidByUserId" IS NOT NULL
        AND "referenceNumber" IS NOT NULL
        AND LENGTH(BTRIM("referenceNumber")) > 0
        AND "paidAt" IS NOT NULL
      )
    ) NOT VALID,
  ADD CONSTRAINT "VendorPayout_amount_positive_check"
    CHECK ("amount" > 0) NOT VALID;

ALTER TABLE "VendorPayout"
  ADD CONSTRAINT "VendorPayout_id_vendorId_key" UNIQUE ("id", "vendorId");

ALTER TABLE "VendorOrder"
  DROP CONSTRAINT "VendorOrder_payoutId_fkey",
  ADD CONSTRAINT "VendorOrder_payoutId_vendorId_fkey"
    FOREIGN KEY ("payoutId", "vendorId")
    REFERENCES "VendorPayout"("id", "vendorId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "VendorPayout_referenceNumber_key"
  ON "VendorPayout"("referenceNumber");

CREATE INDEX "VendorPayout_status_createdAt_idx"
  ON "VendorPayout"("status", "createdAt");

CREATE FUNCTION "protect_vendor_payout_workflow"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  linked_order_count BIGINT;
  linked_snapshot_count BIGINT;
  linked_order_total NUMERIC(10, 2);
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Vendor payout history cannot be deleted.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING'
      OR NEW."preparedByUserId" IS NULL
      OR NEW."preparedAt" IS NULL
      OR NEW."approvedByUserId" IS NOT NULL
      OR NEW."approvedAt" IS NOT NULL
      OR NEW."paidByUserId" IS NOT NULL
      OR NEW."referenceNumber" IS NOT NULL
      OR NEW."paidAt" IS NOT NULL
      OR NEW."amount" <= 0 THEN
      RAISE EXCEPTION 'New payouts must begin as valid prepared requests.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD."id" IS DISTINCT FROM NEW."id"
    OR OLD."vendorId" IS DISTINCT FROM NEW."vendorId"
    OR OLD."amount" IS DISTINCT FROM NEW."amount"
    OR OLD."preparedByUserId" IS DISTINCT FROM NEW."preparedByUserId"
    OR OLD."preparedAt" IS DISTINCT FROM NEW."preparedAt"
    OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt" THEN
    RAISE EXCEPTION 'Payout ownership, amount, and preparation evidence are immutable.';
  END IF;

  IF OLD."status" = 'PENDING' AND NEW."status" = 'APPROVED' THEN
    IF OLD."approvedByUserId" IS NOT NULL
      OR OLD."approvedAt" IS NOT NULL
      OR OLD."paidByUserId" IS NOT NULL
      OR OLD."referenceNumber" IS NOT NULL
      OR OLD."paidAt" IS NOT NULL
      OR NEW."approvedByUserId" IS NULL
      OR NEW."approvedAt" IS NULL
      OR NEW."approvedByUserId" = NEW."preparedByUserId"
      OR NEW."paidByUserId" IS NOT NULL
      OR NEW."referenceNumber" IS NOT NULL
      OR NEW."paidAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Payout approval requires a distinct reviewer and cannot record payment.';
    END IF;

    SELECT COUNT(*), COUNT("netPayoutAmount"), COALESCE(SUM("netPayoutAmount"), 0)
    INTO linked_order_count, linked_snapshot_count, linked_order_total
    FROM "VendorOrder"
    WHERE "payoutId" = NEW."id"
      AND "vendorId" = NEW."vendorId";

    IF linked_order_count = 0
      OR linked_snapshot_count <> linked_order_count
      OR linked_order_total <> NEW."amount" THEN
      RAISE EXCEPTION 'Payout amount must equal its immutable vendor-order snapshots.';
    END IF;

    RETURN NEW;
  END IF;

  IF OLD."status" = 'APPROVED' AND NEW."status" = 'PAID' THEN
    IF NEW."approvedByUserId" IS DISTINCT FROM OLD."approvedByUserId"
      OR NEW."approvedAt" IS DISTINCT FROM OLD."approvedAt"
      OR OLD."paidByUserId" IS NOT NULL
      OR OLD."referenceNumber" IS NOT NULL
      OR OLD."paidAt" IS NOT NULL
      OR NEW."approvedByUserId" = NEW."paidByUserId"
      OR NEW."paidByUserId" IS DISTINCT FROM NEW."preparedByUserId"
      OR NEW."referenceNumber" IS NULL
      OR LENGTH(BTRIM(NEW."referenceNumber")) = 0
      OR NEW."paidAt" IS NULL
      OR NEW."paidAt" < NEW."approvedAt" THEN
      RAISE EXCEPTION 'Manual payout recording requires the preparing executor and a distinct approver.';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid payout state transition.';
END;
$$;

CREATE TRIGGER "VendorPayout_workflow_immutable"
BEFORE INSERT OR UPDATE OR DELETE ON "VendorPayout"
FOR EACH ROW EXECUTE FUNCTION "protect_vendor_payout_workflow"();
