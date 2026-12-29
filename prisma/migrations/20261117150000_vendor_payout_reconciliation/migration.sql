CREATE TYPE "VendorPayoutReconciliationOutcome" AS ENUM ('MATCHED', 'DISCREPANCY');

CREATE TABLE "VendorPayoutReconciliation" (
  "id" TEXT NOT NULL,
  "payoutId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "referenceNumber" TEXT NOT NULL,
  "expectedAmount" DECIMAL(10,2) NOT NULL,
  "observedAmount" DECIMAL(10,2) NOT NULL,
  "expectedOrderCount" INTEGER NOT NULL,
  "observedOrderCount" INTEGER NOT NULL,
  "outcome" "VendorPayoutReconciliationOutcome" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "VendorPayoutReconciliation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VendorPayoutReconciliation_expectedOrderCount_check" CHECK ("expectedOrderCount" >= 0),
  CONSTRAINT "VendorPayoutReconciliation_observedOrderCount_check" CHECK ("observedOrderCount" >= 0),
  CONSTRAINT "VendorPayoutReconciliation_payoutId_fkey"
    FOREIGN KEY ("payoutId") REFERENCES "VendorPayout"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VendorPayoutReconciliation_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "VendorPayoutReconciliation_payoutId_createdAt_idx"
  ON "VendorPayoutReconciliation"("payoutId", "createdAt");

CREATE INDEX "VendorPayoutReconciliation_actorUserId_createdAt_idx"
  ON "VendorPayoutReconciliation"("actorUserId", "createdAt");
