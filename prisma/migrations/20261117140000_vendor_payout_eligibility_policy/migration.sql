CREATE TABLE "VendorPayoutPolicy" (
  "id" TEXT NOT NULL,
  "policyKey" TEXT NOT NULL DEFAULT 'GLOBAL',
  "version" INTEGER NOT NULL,
  "waitingPeriodHours" INTEGER NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "VendorPayoutPolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VendorPayoutPolicy_policyKey_version_key" UNIQUE ("policyKey", "version"),
  CONSTRAINT "VendorPayoutPolicy_version_check" CHECK ("version" > 0),
  CONSTRAINT "VendorPayoutPolicy_waitingPeriodHours_check" CHECK ("waitingPeriodHours" >= 0),
  CONSTRAINT "VendorPayoutPolicy_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "VendorPayoutPolicy_policyKey_effectiveAt_idx"
  ON "VendorPayoutPolicy"("policyKey", "effectiveAt");

INSERT INTO "VendorPayoutPolicy" (
  "id",
  "policyKey",
  "version",
  "waitingPeriodHours",
  "effectiveAt",
  "createdAt"
) VALUES (
  'global-payout-policy-v1',
  'GLOBAL',
  1,
  96,
  TIMESTAMP '1970-01-01 00:00:00',
  CURRENT_TIMESTAMP
);

INSERT INTO "MarketplaceAuditLog" (
  "id",
  "actorUserIdSnapshot",
  "action",
  "targetType",
  "targetId",
  "outcome",
  "safeChangeEvidence"
) VALUES (
  'migration:vendor-payout-policy-v1',
  'system:migration',
  'vendor_payout_policy.seeded',
  'VendorPayoutPolicy',
  'global-payout-policy-v1',
  'success',
  '{"version":1,"waitingPeriodHours":96,"effectiveAt":"1970-01-01T00:00:00.000Z"}'::jsonb
);

ALTER TABLE "VendorOrder"
  ADD COLUMN "payoutPolicyId" TEXT;

CREATE INDEX "VendorOrder_payoutPolicyId_idx"
  ON "VendorOrder"("payoutPolicyId");

UPDATE "VendorOrder"
SET "payoutPolicyId" = 'global-payout-policy-v1'
WHERE "status" = 'DELIVERED'
  AND "payoutPolicyId" IS NULL;

ALTER TABLE "VendorOrder"
  ADD CONSTRAINT "VendorOrder_payoutPolicyId_fkey"
  FOREIGN KEY ("payoutPolicyId") REFERENCES "VendorPayoutPolicy"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION prevent_vendor_payout_policy_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Vendor payout policy records are immutable.'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "VendorPayoutPolicy_immutable"
BEFORE UPDATE OR DELETE ON "VendorPayoutPolicy"
FOR EACH ROW
EXECUTE FUNCTION prevent_vendor_payout_policy_mutation();
