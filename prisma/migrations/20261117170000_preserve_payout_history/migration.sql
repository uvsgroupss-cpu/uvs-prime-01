CREATE OR REPLACE FUNCTION "protect_vendor_order_financial_snapshot"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'VendorOrder financial history cannot be deleted.';
  END IF;

  IF OLD."orderId" IS DISTINCT FROM NEW."orderId"
    OR OLD."vendorId" IS DISTINCT FROM NEW."vendorId"
    OR OLD."commissionAmount" IS DISTINCT FROM NEW."commissionAmount"
    OR OLD."gstOnCommission" IS DISTINCT FROM NEW."gstOnCommission"
    OR OLD."netPayoutAmount" IS DISTINCT FROM NEW."netPayoutAmount"
    OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt"
    OR (OLD."payoutPolicyId" IS NOT NULL AND OLD."payoutPolicyId" IS DISTINCT FROM NEW."payoutPolicyId")
    OR (OLD."payoutId" IS NOT NULL AND OLD."payoutId" IS DISTINCT FROM NEW."payoutId") THEN
    RAISE EXCEPTION 'VendorOrder ownership and financial snapshots are immutable.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION "protect_vendor_payout_reconciliation_history"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Vendor payout reconciliation history cannot be changed or deleted.';
  RETURN NULL;
END;
$$;

CREATE TRIGGER "VendorPayoutReconciliation_history_immutable"
BEFORE UPDATE OR DELETE ON "VendorPayoutReconciliation"
FOR EACH ROW EXECUTE FUNCTION "protect_vendor_payout_reconciliation_history"();
