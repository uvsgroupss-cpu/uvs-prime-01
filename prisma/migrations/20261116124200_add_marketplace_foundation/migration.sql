-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "vendorId" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "sellerNameSnapshot" TEXT,
ADD COLUMN     "sellerSlugSnapshot" TEXT,
ADD COLUMN     "vendorId" TEXT,
ADD COLUMN     "vendorOrderId" TEXT;

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "publicSlug" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorApplication" (
    "id" TEXT NOT NULL,
    "applicantUserId" TEXT,
    "vendorId" TEXT,
    "status" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "reviewerUserId" TEXT,
    "reviewerUserIdSnapshot" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorMembership" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantedByUserId" TEXT,
    "grantedByUserIdSnapshot" TEXT,
    "grantReason" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revokedByUserIdSnapshot" TEXT,
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorOrder" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplacePermissionGrant" (
    "id" TEXT NOT NULL,
    "subjectUserId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "scopeVendorId" TEXT,
    "grantedByUserId" TEXT,
    "grantedByUserIdSnapshot" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantReason" TEXT,
    "revokedByUserId" TEXT,
    "revokedByUserIdSnapshot" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplacePermissionGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceAuditLog" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorUserId" TEXT,
    "actorUserIdSnapshot" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "vendorId" TEXT,
    "reason" TEXT,
    "requestId" TEXT,
    "outcome" TEXT,
    "safeChangeEvidence" JSONB,

    CONSTRAINT "MarketplaceAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_publicSlug_key" ON "Vendor"("publicSlug");

-- CreateIndex
CREATE INDEX "Vendor_status_createdAt_idx" ON "Vendor"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorApplication_applicantUserId_status_createdAt_idx" ON "VendorApplication"("applicantUserId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorApplication_status_createdAt_idx" ON "VendorApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "VendorApplication_vendorId_idx" ON "VendorApplication"("vendorId");

-- CreateIndex
CREATE INDEX "VendorMembership_userId_status_idx" ON "VendorMembership"("userId", "status");

-- CreateIndex
CREATE INDEX "VendorMembership_vendorId_status_idx" ON "VendorMembership"("vendorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VendorMembership_vendorId_userId_key" ON "VendorMembership"("vendorId", "userId");

-- CreateIndex
CREATE INDEX "VendorOrder_vendorId_status_createdAt_idx" ON "VendorOrder"("vendorId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrder_orderId_vendorId_key" ON "VendorOrder"("orderId", "vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorOrder_id_orderId_vendorId_key" ON "VendorOrder"("id", "orderId", "vendorId");

-- CreateIndex
CREATE INDEX "MarketplacePermissionGrant_subjectUserId_permission_scopeVe_idx" ON "MarketplacePermissionGrant"("subjectUserId", "permission", "scopeVendorId", "revokedAt");

-- CreateIndex
CREATE INDEX "MarketplacePermissionGrant_scopeVendorId_permission_revoked_idx" ON "MarketplacePermissionGrant"("scopeVendorId", "permission", "revokedAt");

-- CreateIndex
CREATE INDEX "MarketplacePermissionGrant_grantedByUserId_grantedAt_idx" ON "MarketplacePermissionGrant"("grantedByUserId", "grantedAt");

-- CreateIndex
CREATE INDEX "MarketplaceAuditLog_targetType_targetId_occurredAt_idx" ON "MarketplaceAuditLog"("targetType", "targetId", "occurredAt");

-- CreateIndex
CREATE INDEX "MarketplaceAuditLog_actorUserId_occurredAt_idx" ON "MarketplaceAuditLog"("actorUserId", "occurredAt");

-- CreateIndex
CREATE INDEX "MarketplaceAuditLog_vendorId_occurredAt_idx" ON "MarketplaceAuditLog"("vendorId", "occurredAt");

-- CreateIndex
CREATE INDEX "Product_vendorId_status_isActive_createdAt_idx" ON "Product"("vendorId", "status", "isActive", "createdAt");

-- CreateIndex
CREATE INDEX "OrderItem_vendorOrderId_createdAt_idx" ON "OrderItem"("vendorOrderId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderItem_vendorId_createdAt_idx" ON "OrderItem"("vendorId", "createdAt");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_vendorOrderId_orderId_vendorId_fkey" FOREIGN KEY ("vendorOrderId", "orderId", "vendorId") REFERENCES "VendorOrder"("id", "orderId", "vendorId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorApplication" ADD CONSTRAINT "VendorApplication_applicantUserId_fkey" FOREIGN KEY ("applicantUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorApplication" ADD CONSTRAINT "VendorApplication_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorApplication" ADD CONSTRAINT "VendorApplication_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorMembership" ADD CONSTRAINT "VendorMembership_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorMembership" ADD CONSTRAINT "VendorMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorMembership" ADD CONSTRAINT "VendorMembership_grantedByUserId_fkey" FOREIGN KEY ("grantedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorMembership" ADD CONSTRAINT "VendorMembership_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorOrder" ADD CONSTRAINT "VendorOrder_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplacePermissionGrant" ADD CONSTRAINT "MarketplacePermissionGrant_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplacePermissionGrant" ADD CONSTRAINT "MarketplacePermissionGrant_scopeVendorId_fkey" FOREIGN KEY ("scopeVendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplacePermissionGrant" ADD CONSTRAINT "MarketplacePermissionGrant_grantedByUserId_fkey" FOREIGN KEY ("grantedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplacePermissionGrant" ADD CONSTRAINT "MarketplacePermissionGrant_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceAuditLog" ADD CONSTRAINT "MarketplaceAuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceAuditLog" ADD CONSTRAINT "MarketplaceAuditLog_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

