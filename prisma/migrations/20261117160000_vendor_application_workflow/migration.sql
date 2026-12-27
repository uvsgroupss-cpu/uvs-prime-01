DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "VendorApplication"
        WHERE "applicantUserId" IS NOT NULL
          AND "status" IN ('PENDING', 'NEEDS_INFO')
        GROUP BY "applicantUserId"
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Resolve duplicate active vendor applications before applying the active-application constraint.';
    END IF;
END $$;

CREATE UNIQUE INDEX "VendorApplication_one_active_per_applicant_idx"
ON "VendorApplication"("applicantUserId")
WHERE "applicantUserId" IS NOT NULL
  AND "status" IN ('PENDING', 'NEEDS_INFO');
