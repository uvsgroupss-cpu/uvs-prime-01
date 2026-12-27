ALTER TABLE "User"
ADD COLUMN "paymentReconciliationEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "PaymentAttempt"
ALTER COLUMN "gatewayOrderId" DROP NOT NULL,
ADD COLUMN "provider" TEXT,
ADD COLUMN "providerEnvironment" TEXT,
ADD COLUMN "captureMode" TEXT,
ADD COLUMN "operationKey" TEXT,
ADD COLUMN "creationStartedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "PaymentAttempt_operationKey_key"
ON "PaymentAttempt"("operationKey");

CREATE TABLE "PaymentDataEnvironment" (
    "id" TEXT NOT NULL DEFAULT 'primary',
    "environment" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentDataEnvironment_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "WebhookEvent"
DROP CONSTRAINT IF EXISTS "WebhookEvent_provider_eventId_key";

DROP INDEX IF EXISTS "WebhookEvent_provider_eventId_key";

ALTER TABLE "WebhookEvent"
ADD COLUMN "providerEnvironment" TEXT NOT NULL DEFAULT 'unclassified',
ADD COLUMN "bodyDigest" TEXT,
ADD COLUMN "conflictDigest" TEXT,
ADD COLUMN "processingStatus" TEXT NOT NULL DEFAULT 'processed',
ADD COLUMN "evidence" JSONB,
ADD COLUMN "unmatchedReason" TEXT,
ADD COLUMN "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "processedAt" DROP NOT NULL,
ALTER COLUMN "processedAt" DROP DEFAULT;

UPDATE "WebhookEvent"
SET "providerEnvironment" = 'not_applicable'
WHERE "provider" = 'shiprocket';

CREATE UNIQUE INDEX "WebhookEvent_provider_providerEnvironment_eventId_key"
ON "WebhookEvent"("provider", "providerEnvironment", "eventId");

CREATE INDEX "WebhookEvent_provider_providerEnvironment_processingStatus_receivedAt_idx"
ON "WebhookEvent"("provider", "providerEnvironment", "processingStatus", "receivedAt");

CREATE TABLE "PaymentOutboxEvent" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaymentOutboxEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentOutboxEvent_eventKey_key"
ON "PaymentOutboxEvent"("eventKey");

CREATE INDEX "PaymentOutboxEvent_status_availableAt_idx"
ON "PaymentOutboxEvent"("status", "availableAt");

CREATE INDEX "PaymentOutboxEvent_orderId_createdAt_idx"
ON "PaymentOutboxEvent"("orderId", "createdAt");

ALTER TABLE "PaymentOutboxEvent"
ADD CONSTRAINT "PaymentOutboxEvent_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentOutboxEvent"
ADD CONSTRAINT "PaymentOutboxEvent_attemptId_fkey"
FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
