ALTER TABLE "OrderItem"
  ADD COLUMN "returnPolicySnapshot" JSONB;

CREATE TABLE "OrderCancellationRequest" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "reason" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "decidedByUserId" TEXT,
  "decisionNote" TEXT,
  "shipmentCancellationStatus" TEXT NOT NULL DEFAULT 'not_required',
  "shipmentCancellationReference" TEXT,
  "shipmentCancellationNote" TEXT,
  "shipmentCancellationConfirmedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrderCancellationRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrderCancellationRequest_status_check"
    CHECK ("status" IN ('requested', 'approved', 'rejected', 'shipment_cancellation_pending', 'shipment_cancellation_failed', 'cancelled')),
  CONSTRAINT "OrderCancellationRequest_shipment_status_check"
    CHECK ("shipmentCancellationStatus" IN ('not_required', 'pending', 'confirmed', 'failed'))
);

CREATE UNIQUE INDEX "OrderCancellationRequest_orderId_key" ON "OrderCancellationRequest"("orderId");
CREATE INDEX "OrderCancellationRequest_status_requestedAt_idx" ON "OrderCancellationRequest"("status", "requestedAt");
CREATE INDEX "OrderCancellationRequest_customerId_requestedAt_idx" ON "OrderCancellationRequest"("customerId", "requestedAt");
ALTER TABLE "OrderCancellationRequest"
  ADD CONSTRAINT "OrderCancellationRequest_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OrderCancellationRequest_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OrderCancellationRequest_decidedByUserId_fkey"
    FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ReturnRequest" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'requested',
  "eligibility" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "decidedByUserId" TEXT,
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReturnRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReturnRequest_status_check"
    CHECK ("status" IN ('requested', 'approved', 'rejected')),
  CONSTRAINT "ReturnRequest_eligibility_check"
    CHECK ("eligibility" IN ('eligible', 'review_required'))
);

CREATE UNIQUE INDEX "ReturnRequest_orderId_key" ON "ReturnRequest"("orderId");
CREATE UNIQUE INDEX "ReturnRequest_id_orderId_key" ON "ReturnRequest"("id", "orderId");
CREATE INDEX "ReturnRequest_status_requestedAt_idx" ON "ReturnRequest"("status", "requestedAt");
CREATE INDEX "ReturnRequest_customerId_requestedAt_idx" ON "ReturnRequest"("customerId", "requestedAt");
ALTER TABLE "ReturnRequest"
  ADD CONSTRAINT "ReturnRequest_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ReturnRequest_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ReturnRequest_decidedByUserId_fkey"
    FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ReturnRequestItem" (
  "id" TEXT NOT NULL,
  "returnRequestId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReturnRequestItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReturnRequestItem_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "ReturnRequestItem_returnRequest_order_fkey"
    FOREIGN KEY ("returnRequestId", "orderId") REFERENCES "ReturnRequest"("id", "orderId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReturnRequestItem_orderItem_fkey"
    FOREIGN KEY ("orderId", "orderItemId") REFERENCES "OrderItem"("orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ReturnRequestItem_returnRequestId_orderItemId_key" ON "ReturnRequestItem"("returnRequestId", "orderItemId");
CREATE INDEX "ReturnRequestItem_orderItemId_idx" ON "ReturnRequestItem"("orderItemId");

CREATE TABLE "RefundReview" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "cancellationRequestId" TEXT,
  "returnRequestId" TEXT,
  "paymentAttemptId" TEXT,
  "source" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'manual_review',
  "requestedAmount" DECIMAL(10,2) NOT NULL,
  "verifiedRefundableBalance" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "reason" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedByUserId" TEXT,
  "reviewNote" TEXT,
  "verificationReference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RefundReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RefundReview_status_check"
    CHECK ("status" IN ('manual_review', 'payment_verification_required', 'approved_for_manual_processing', 'rejected')),
  CONSTRAINT "RefundReview_source_check"
    CHECK ("source" IN ('cancellation', 'return', 'manual_cod', 'manual_verification')),
  CONSTRAINT "RefundReview_amount_check"
    CHECK ("requestedAmount" > 0 AND "verifiedRefundableBalance" >= "requestedAmount"),
  CONSTRAINT "RefundReview_single_source_check"
    CHECK (num_nonnulls("cancellationRequestId", "returnRequestId") <= 1),
  CONSTRAINT "RefundReview_source_reference_check"
    CHECK (
      ("source" = 'cancellation' AND "cancellationRequestId" IS NOT NULL AND "returnRequestId" IS NULL)
      OR ("source" = 'return' AND "returnRequestId" IS NOT NULL AND "cancellationRequestId" IS NULL)
      OR ("source" IN ('manual_cod', 'manual_verification') AND "cancellationRequestId" IS NULL AND "returnRequestId" IS NULL)
    )
);

CREATE UNIQUE INDEX "RefundReview_cancellationRequestId_key" ON "RefundReview"("cancellationRequestId");
CREATE UNIQUE INDEX "RefundReview_returnRequestId_key" ON "RefundReview"("returnRequestId");
CREATE INDEX "RefundReview_orderId_status_idx" ON "RefundReview"("orderId", "status");
CREATE INDEX "RefundReview_customerId_requestedAt_idx" ON "RefundReview"("customerId", "requestedAt");
CREATE INDEX "RefundReview_paymentAttemptId_status_idx" ON "RefundReview"("paymentAttemptId", "status");
ALTER TABLE "RefundReview"
  ADD CONSTRAINT "RefundReview_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RefundReview_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RefundReview_cancellationRequestId_fkey"
    FOREIGN KEY ("cancellationRequestId") REFERENCES "OrderCancellationRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RefundReview_returnRequestId_fkey"
    FOREIGN KEY ("returnRequestId") REFERENCES "ReturnRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RefundReview_paymentAttemptId_fkey"
    FOREIGN KEY ("paymentAttemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RefundReview_reviewedByUserId_fkey"
    FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "OrderLifecycleEvent" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderLifecycleEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrderLifecycleEvent_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrderLifecycleEvent_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "OrderLifecycleEvent_orderId_createdAt_idx" ON "OrderLifecycleEvent"("orderId", "createdAt");
CREATE INDEX "OrderLifecycleEvent_actorUserId_createdAt_idx" ON "OrderLifecycleEvent"("actorUserId", "createdAt");
