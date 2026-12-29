-- Enforce mutual exclusion across active global marketplace governance grants
-- (MARKETPLACE_ADMIN_REVIEW, MARKETPLACE_FINANCE_ADMIN,
--  MARKETPLACE_PAYOUT_POLICY_ADMIN, MARKETPLACE_PAYOUT_RECONCILER).
-- Uses a transaction-scoped advisory lock per subjectUserId so concurrent
-- inserts/updates under READ COMMITTED cannot create conflicting grants.
CREATE OR REPLACE FUNCTION public.enforce_marketplace_global_grant_sod()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  protected_permissions CONSTANT text[] := ARRAY[
    'MARKETPLACE_ADMIN_REVIEW',
    'MARKETPLACE_FINANCE_ADMIN',
    'MARKETPLACE_PAYOUT_POLICY_ADMIN',
    'MARKETPLACE_PAYOUT_RECONCILER'
  ];
BEGIN
  IF NEW."scopeVendorId" IS NOT NULL
     OR NEW."revokedAt" IS NOT NULL
     OR NOT (NEW."permission" = ANY(protected_permissions)) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('marketplace_grant_sod:' || NEW."subjectUserId"));

  IF EXISTS (
    SELECT 1
    FROM public."MarketplacePermissionGrant" existing
    WHERE existing."subjectUserId" = NEW."subjectUserId"
      AND existing."scopeVendorId" IS NULL
      AND existing."revokedAt" IS NULL
      AND existing."permission" = ANY(protected_permissions)
      AND existing."permission" <> NEW."permission"
      AND existing."id" <> NEW."id"
  ) THEN
    RAISE EXCEPTION 'Marketplace governance permissions must be assigned to different users.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_marketplace_global_grant_sod ON public."MarketplacePermissionGrant";

CREATE TRIGGER trg_enforce_marketplace_global_grant_sod
BEFORE INSERT OR UPDATE OF "subjectUserId", "permission", "scopeVendorId", "revokedAt"
ON public."MarketplacePermissionGrant"
FOR EACH ROW
EXECUTE FUNCTION public.enforce_marketplace_global_grant_sod();
