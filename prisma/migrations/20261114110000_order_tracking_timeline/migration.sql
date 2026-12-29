ALTER TABLE "Order"
ADD COLUMN "processingAt" TIMESTAMP(3);

CREATE TABLE "OrderTrackingEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "status" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "location" VARCHAR(160),
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderTrackingEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderTrackingEvent_eventKey_key" ON "OrderTrackingEvent"("eventKey");
CREATE INDEX "OrderTrackingEvent_orderId_occurredAt_idx" ON "OrderTrackingEvent"("orderId", "occurredAt");

ALTER TABLE "OrderTrackingEvent"
ADD CONSTRAINT "OrderTrackingEvent_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
