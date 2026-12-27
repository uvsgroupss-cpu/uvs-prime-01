-- Read-only preflight for the offline-reviewed internal-vendor backfill.
-- Run only against an independently verified isolated database. This file
-- contains SELECT statements only and does not change data.

SELECT
  'products_without_vendor' AS check_name,
  COUNT(*) AS affected_rows
FROM "Product"
WHERE "vendorId" IS NULL;

SELECT
  'order_items_without_vendor_attribution' AS check_name,
  COUNT(*) AS affected_rows
FROM "OrderItem"
WHERE "vendorId" IS NULL
  AND "vendorOrderId" IS NULL;

SELECT
  'partially_attributed_order_items' AS check_name,
  COUNT(*) AS affected_rows
FROM "OrderItem"
WHERE ("vendorId" IS NULL) <> ("vendorOrderId" IS NULL);

SELECT
  'existing_vendor_orders' AS check_name,
  COUNT(*) AS affected_rows
FROM "VendorOrder";

SELECT
  'existing_vendor_order_financial_snapshots' AS check_name,
  COUNT(*) AS affected_rows
FROM "VendorOrder"
WHERE "commissionAmount" IS NOT NULL
   OR "gstOnCommission" IS NOT NULL
   OR "netPayoutAmount" IS NOT NULL;

SELECT
  oi."orderId",
  COUNT(*) AS unattributed_item_count
FROM "OrderItem" oi
WHERE oi."vendorId" IS NULL
  AND oi."vendorOrderId" IS NULL
GROUP BY oi."orderId"
ORDER BY oi."orderId"
LIMIT 100;

SELECT
  "id",
  "kind",
  "status",
  "displayName",
  "publicSlug"
FROM "Vendor"
WHERE "id" = 'uvs-prime-internal'
   OR "publicSlug" = 'uvs-prime-internal';
