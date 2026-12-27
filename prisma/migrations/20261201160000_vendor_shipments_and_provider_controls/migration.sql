ALTER TABLE "Order"
ADD COLUMN "courierMethod" TEXT;

CREATE TABLE "ShippingProviderConfig" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "shiprocketEnabled" BOOLEAN NOT NULL DEFAULT true,
  "manualCourierEnabled" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShippingProviderConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorShipment" (
  "id" TEXT NOT NULL,
  "vendorOrderId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending_dispatch',
  "providerOrderReference" TEXT,
  "shipmentId" TEXT,
  "courierId" TEXT,
  "courierName" TEXT,
  "trackingNumber" TEXT,
  "trackingUrl" TEXT,
  "dispatchDate" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "deliveredAtSource" TEXT,
  "deliveryProviderEventId" TEXT,
  "shipmentError" TEXT,
  "shipmentCreatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VendorShipment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VendorShipmentTrackingEvent" (
  "id" TEXT NOT NULL,
  "shipmentId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "status" VARCHAR(100) NOT NULL,
  "description" TEXT,
  "location" VARCHAR(160),
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorShipmentTrackingEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VendorShipment_vendorOrderId_key" ON "VendorShipment"("vendorOrderId");
CREATE UNIQUE INDEX "VendorShipment_vendorOrderId_orderId_vendorId_key" ON "VendorShipment"("vendorOrderId", "orderId", "vendorId");
CREATE UNIQUE INDEX "VendorShipment_providerOrderReference_key" ON "VendorShipment"("providerOrderReference");
CREATE UNIQUE INDEX "VendorShipment_shipmentId_key" ON "VendorShipment"("shipmentId");
CREATE INDEX "VendorShipment_orderId_status_idx" ON "VendorShipment"("orderId", "status");
CREATE INDEX "VendorShipment_vendorId_status_idx" ON "VendorShipment"("vendorId", "status");
CREATE UNIQUE INDEX "VendorShipmentTrackingEvent_eventKey_key" ON "VendorShipmentTrackingEvent"("eventKey");
CREATE INDEX "VendorShipmentTrackingEvent_shipmentId_occurredAt_idx" ON "VendorShipmentTrackingEvent"("shipmentId", "occurredAt");

ALTER TABLE "VendorShipment"
ADD CONSTRAINT "VendorShipment_vendorOrderId_orderId_vendorId_fkey"
FOREIGN KEY ("vendorOrderId", "orderId", "vendorId")
REFERENCES "VendorOrder"("id", "orderId", "vendorId")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "VendorShipmentTrackingEvent"
ADD CONSTRAINT "VendorShipmentTrackingEvent_shipmentId_fkey"
FOREIGN KEY ("shipmentId") REFERENCES "VendorShipment"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
