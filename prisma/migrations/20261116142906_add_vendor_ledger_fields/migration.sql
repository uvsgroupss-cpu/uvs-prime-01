-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'remitted';

-- AlterTable
ALTER TABLE "VendorOrder" ADD COLUMN     "commissionAmount" DECIMAL(10,2),
ADD COLUMN     "gstOnCommission" DECIMAL(10,2),
ADD COLUMN     "netPayoutAmount" DECIMAL(10,2),
ADD COLUMN     "payoutEligibleAt" TIMESTAMP(3);
